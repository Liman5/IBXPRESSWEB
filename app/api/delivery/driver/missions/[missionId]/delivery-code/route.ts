/**
 * IBXpress – Livraison : saisie du code de livraison par le livreur (§18).
 *
 * POST { code } — le livreur, arrivé chez le client, saisit le code donné par
 * l'acheteur. En cas de code correct : `delivery_verification` → `delivered`
 * (atomique). Un code erroné est refusé et la tentative est persistée ; au-delà
 * du nombre maximal, le code est verrouillé.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../../lib/http";
import { createServiceClient, requireDriver } from "../../../../../../lib/supabaseServer";
import { verifyDeliveryCode } from "../../../../../../lib/delivery/deliveryService";
import { assertCodSettledBeforeDelivery } from "../../../../../../lib/orders/codService";
import { listDriverMissions } from "../../../../../../lib/delivery/driverMissionService";
import { loadMission } from "../../../../../../lib/delivery/missionService";
import { syncDriverEarning, releaseEarning } from "../../../../../../lib/delivery/payoutService";
import { releaseOrderFunds } from "../../../../../../lib/wallet/orderWalletService";
import { materializeNotifications } from "../../../../../../lib/delivery/notificationService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { user, driverId } = await requireDriver(request);
    const { missionId } = await context.params;

    if (!UUID_RE.test(missionId)) {
      return jsonError(400, "Identifiant de mission invalide.");
    }

    const payload = await readJsonBody(request);
    const code = typeof payload.code === "string" ? payload.code.trim() : "";

    if (!/^[0-9]{4,10}$/.test(code)) {
      return jsonError(400, "Saisissez le code à chiffres communiqué par le client.");
    }

    const supabase = createServiceClient();

    const mission = await loadMission(supabase, missionId);
    if (!mission) return jsonError(404, "Livraison introuvable.");
    if (mission.driverId !== driverId) {
      return jsonError(403, "Cette mission n'est pas la vôtre.");
    }

    /**
     * Paiement à la livraison (spec §21) : le code de livraison prouve la REMISE
     * du produit, jamais le paiement. Tant que le livreur n'a rien déclaré (ni
     * encaissement, ni incident motivé), la remise est refusée — c'est ce qui
     * empêche de livrer sans être payé par simple oubli.
     */
    await assertCodSettledBeforeDelivery(supabase, mission);

    const updated = await verifyDeliveryCode(supabase, {
      mission,
      driverId,
      driverUserId: user.id,
      code,
    });

    // §21 : la livraison rend la rémunération ÉLIGIBLE. Le dépôt dans le
    // portefeuille du livreur est IMMÉDIAT (holdHours = 0) : la course est
    // terminée, le livreur doit voir son argent. L'échec n'annule pas la livraison.
    let earningWarning: string | null = null;
    try {
      await syncDriverEarning(supabase, mission.id);

      /* Crédit (portefeuille livreur) puis mise à disposition immédiate. */
      await releaseEarning(supabase, {
        deliveryId: mission.id,
        actorId: user.id,
        force: false,
        note: null,
      });
    } catch (error) {
      earningWarning =
        error instanceof Error ? error.message : "La rémunération n'a pas pu être déposée.";
      console.error("[delivery-api] payout sync/release:", earningWarning);
    }

    // §35 : la livraison déclenche les notifications (in-app immédiatement ;
    // e-mail/SMS uniquement si un canal est réellement configuré côté serveur).
    try {
      await materializeNotifications(supabase, { deliveryId: mission.id });
    } catch (notificationError) {
      console.error(
        "[delivery-api] notifications:",
        notificationError instanceof Error ? notificationError.message : notificationError,
      );
    }

    /*
     * PART VENDEUR : elle est libérée (en attente → disponible) au moment de la
     * livraison. Sans cet appel, l'argent du vendeur restait en attente pour
     * toujours (`wallet_release_sale` n'était jamais appelée).
     * Le montant est la part EXACTE calculée à la création (produit − commission) :
     * la part livraison revient au livreur, pas au vendeur.
     */
    let sellerReleaseWarning: string | null = null;
    if (mission.pricing.sellerAmount !== null && mission.pricing.sellerAmount > 0) {
      try {
        const releaseResult = await releaseOrderFunds(supabase, {
          orderId: mission.orderId,
          deliveryId: mission.id,
          actorId: user.id,
          sellerId: mission.sellerId,
          amount: mission.pricing.sellerAmount,
        });
        if (!releaseResult.ok) {
          sellerReleaseWarning = releaseResult.errors.join(" ");
        }
      } catch (error) {
        sellerReleaseWarning =
          error instanceof Error ? error.message : "La part vendeur n'a pas pu être libérée.";
        console.error("[delivery-api] release seller funds:", sellerReleaseWarning);
      }
    }

    /* Réponse au livreur. */
    const refreshed = await listDriverMissions(supabase, driverId);

    return jsonOk({
      mission: updated,
      active: refreshed.active,
      available: refreshed.available,
      history: refreshed.history,
      actedAs: "driver",
      earningWarning,
      sellerReleaseWarning,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
