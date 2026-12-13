/**
 * IBXpress – Checkout : paiement global, commandes par vendeur (spec §17, §19).
 *
 * POST /api/checkout
 *   { items, addressId, deliveries: [{ sellerId, mode }], paymentMethod?, note?,
 *     promoCode?, currency? }
 *   → UN groupe de paiement + UNE commande par vendeur, chacune avec sa propre
 *     livraison. Le total global est la somme des commandes (moins la remise du
 *     code promo, répartie au prorata).
 *
 * Le serveur recalcule TOUT : prix des articles (base), frais de livraison
 * (tarifs du vendeur + distance), remise (code validé en base). Aucun montant
 * envoyé par le navigateur n'est repris tel quel.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../lib/http";
import { createServiceClient, requireUser } from "../../lib/supabaseServer";
import { createCheckout } from "../../lib/orders/checkoutService";
import {
  claimOperation,
  completeOperation,
  failOperation,
  fingerprint,
} from "../../lib/orders/checkoutIdempotency";
import { validateDeliverySelections } from "../../lib/orders/orderDeliveryValidation";
import {
  ORDER_PAYMENT_METHODS,
  validateOrderCreateInput,
  type OrderPaymentMethod,
} from "../../lib/orders/orderValidation";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = await readJsonBody(request);

    const validation = validateOrderCreateInput(payload);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Commande invalide.", validation.errors);
    }

    const selections = validateDeliverySelections(payload.deliveries);
    if (!selections.ok) {
      return jsonError(400, "Choix de livraison invalide.", selections.errors);
    }

    const rawPayment = typeof payload.paymentMethod === "string" ? payload.paymentMethod : "";
    const paymentMethod = (ORDER_PAYMENT_METHODS as readonly string[]).includes(rawPayment)
      ? (rawPayment as OrderPaymentMethod)
      : null;

    const supabase = createServiceClient();

    /*
     * VARIANTES : la validation ne conserve que (productId, quantity). On
     * réattache `variantId` depuis le corps brut (jamais le prix) pour que le
     * serveur enregistre l'instantané de la combinaison achetée.
     */
    const rawItems = Array.isArray(payload.items) ? (payload.items as unknown[]) : [];
    const items = validation.value.items.map((item, index) => {
      const raw = rawItems[index];
      const variantId =
        raw && typeof raw === "object"
          ? String((raw as { variantId?: unknown }).variantId ?? "").trim()
          : "";
      /* Image choisie (produit à plusieurs images) : relue du corps brut, jamais
         le prix. Absente = comportement inchangé. */
      const selectedImage =
        raw && typeof raw === "object"
          ? String((raw as { selectedImage?: unknown }).selectedImage ?? "").trim()
          : "";
      return {
        ...item,
        ...(variantId ? { variantId } : {}),
        ...(selectedImage ? { selectedImage } : {}),
      };
    });

    /*
     * IDEMPOTENCE : le client envoie une clé stable pour CETTE opération d'achat.
     * La base (unicité compte + clé) garantit qu'une même opération ne crée
     * qu'une seule commande, même en cas de double clic ou de requêtes
     * simultanées sur plusieurs instances serveur.
     */
    /*
     * Clé EXPLICITE obligatoire : Web et Mobile envoient une clé stable pour
     * toute la durée de l'opération d'achat. Aucun repli automatique par
     * empreinte (un client peut légitimement acheter deux fois le même panier).
     */
    const headerKey = request.headers.get("idempotency-key") ?? "";
    const idempotencyKey = String(payload.idempotencyKey ?? headerKey ?? "").trim();

    if (idempotencyKey.length < 8 || idempotencyKey.length > 200) {
      return jsonError(
        400,
        "Clé d'idempotence manquante : rechargez l'application puis relancez le paiement.",
        { code: "idempotency_key_required" },
      );
    }

    /* Empreinte du contenu RÉELLEMENT validé (jamais du corps brut). */
    const payloadHash = fingerprint({
      items,
      addressId: validation.value.addressId,
      deliveries: selections.value,
      paymentMethod,
      promoCode: validation.value.promoCode,
      note: validation.value.note,
      currency: validation.value.currency,
    });

    const claim = await claimOperation(supabase, user.id, idempotencyKey, payloadHash);

    if (claim.state === "conflict") {
      return jsonError(409, "Cette opération de paiement a déjà été utilisée avec un autre contenu.", {
        code: "idempotency_conflict",
      });
    }
    if (claim.state === "in_progress") {
      /*
       * RÉCUPÉRATION : le serveur a peut-être créé la commande puis s'est
       * arrêté avant d'enregistrer le résultat. On retrouve le groupe de
       * paiement par (compte + clé) et on renvoie un résultat de reprise —
       * sans recréer de commande ni redécrémenter le stock.
       */
      const { data: group } = await supabase
        .from("checkout_groups")
        .select("id, status, total_amount, currency, created_at")
        .eq("buyer_id", user.id)
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();

      if (group) {
        const recovered = {
          replayed: true,
          recovered: true,
          groupId: String((group as { id: string }).id),
          groups: [group],
        };
        await completeOperation(supabase, user.id, idempotencyKey, recovered);
        return jsonOk(recovered, 200);
      }

      return jsonError(409, "Ce paiement est déjà en cours de traitement.", {
        code: "idempotency_in_progress",
      });
    }
    if (claim.state === "replay") {
      /* Deuxième envoi identique : on renvoie la commande DÉJÀ créée. */
      return jsonOk({ ...(claim.result as Record<string, unknown>), replayed: true }, 200);
    }

    let result;
    try {
      result = await createCheckout(supabase, {
        userId: user.id,
        items,
        addressId: validation.value.addressId,
        selections: selections.value,
        paymentMethod,
        note: validation.value.note,
        promoCode: validation.value.promoCode,
        currency: validation.value.currency,
        /* Permet la récupération après interruption (migration 131). */
        idempotencyKey,
      });
    } catch (error) {
      /* Échec réel : la clé peut être réutilisée pour une reprise sûre. */
      await failOperation(supabase, user.id, idempotencyKey);
      throw error;
    }

    await completeOperation(supabase, user.id, idempotencyKey, result);
    // Attribution facultative après succès. Une panne analytique ne doit jamais relancer le paiement.
    const receipts = rawItems
      .map(row => (row as { presentationReceipt?: string })?.presentationReceipt)
      .filter(id => typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id));
    if (receipts.length) {
      try {
        const { error } = await supabase.rpc("presentation_checkout", {
          uid: user.id,
          order_ids: result.orders.map(order => order.id),
          receipts: [...new Set(receipts)],
        });
        if (error) console.warn("presentation_checkout", error.code);
      } catch {
        console.warn("presentation_checkout unavailable");
      }
    }

    return jsonOk(result, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
