/**
 * IBXpress – Retrait chez le vendeur : préparation et confirmation (spec §10).
 * SERVEUR UNIQUEMENT.
 *
 * WORKFLOW (aucun livreur n'intervient)
 * 1. le vendeur prépare la commande → `ready_for_pickup` + un CODE DE RETRAIT
 * est émis ; il le communique au client en main propre ;
 * 2. le client vient chercher son colis et SAISIT ce code → la commande passe
 * à `picked_up` : la remise est prouvée, la commande est terminée.
 *
 * Ce module ne crée AUCUNE mission : le retrait ne doit jamais déclencher la
 * recherche d'un livreur. Le code vit donc sur la COMMANDE (migration 58), pas
 * sur une expédition — tout en réutilisant le même mécanisme que les autres
 * codes (hachage, expiration, tentatives limitées).
 */

import { HttpError } from "../http";
import {
  computeCodeExpiry,
  evaluateCodeAvailability,
  CODE_FAILURE_MESSAGES,
  CODE_FAILURE_REASONS,
  CODE_PURPOSES,
  type CodeFailureReason,
} from "../delivery/codePolicy";
import {
  decryptDeliveryCode,
  encryptDeliveryCode,
  generateDeliveryCode,
  hashDeliveryCode,
  hashesMatch,
  isCodeServiceConfigured,
} from "../delivery/deliveryCodeCrypto";
import type { ServiceClient } from "../delivery/missionService";
import { notifyChat } from "../chat/notify";
import { notifyOrderProgress } from "../notifications/integrations";
import { formatOrderReference } from "./orderReference";
import { buildPickupInstructions, type PickupInstructions } from "./pickupInstructions";

type DbRow = Record<string, unknown>;

/** Refus de code → erreur HTTP lisible (mêmes messages que la livraison). */
function translateCodeFailure(reason: string | null, attempts: number | null): HttpError {
  const key = (reason ?? CODE_FAILURE_REASONS.INVALID) as CodeFailureReason;
  return new HttpError(409, CODE_FAILURE_MESSAGES[key] ?? "Code de retrait refusé.", {
    reason: key,
    attempts,
  });
}

/** Statuts de commande compatibles avec un retrait. */
const READY_STATUSES = ["pending", "confirmed", "paid", "preparing", "processing"];
const PICKED_UP_STATUSES = ["picked_up", "delivered"];

export interface PickupState {
  orderId: string;
  status: string;
  readyForPickupAt: string | null;
  pickedUpAt: string | null;
  /** Code de retrait : visible par le VENDEUR qui doit le communiquer. */
  code: string | null;
  expiresAt: string | null;
  method: string | null;
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

async function loadOrder(supabase: ServiceClient, orderId: string): Promise<DbRow> {
  const { data, error } = await supabase
    .from("orders")
    .select(
      "id, status, user_id, delivery_method, ready_for_pickup_at, picked_up_at, total_amount, currency",
    )
    .eq("id", orderId)
    .maybeSingle();

  if (error) {
    if (/ready_for_pickup_at|does not exist|schema cache/i.test(error.message ?? "")) {
      throw new HttpError(503, "Le retrait chez le vendeur n'est pas encore activé .");
    }
    throw new HttpError(500, `Commande illisible : ${error.message}`);
  }
  if (!data) throw new HttpError(404, "Commande introuvable.");
  return data as DbRow;
}

/** Le vendeur connecté est-il bien celui de cette commande ? */
async function requireOrderSeller(
  supabase: ServiceClient,
  orderId: string,
  userId: string,
): Promise<string> {
  const { data } = await supabase
    .from("order_items")
    .select("seller_id")
    .eq("order_id", orderId)
    .limit(1)
    .maybeSingle();

  const sellerId = data?.seller_id ? String(data.seller_id) : null;
  if (!sellerId) throw new HttpError(404, "Cette commande n'a aucun article.");

  const { data: seller } = await supabase
    .from("seller_profiles")
    .select("user_id")
    .eq("id", sellerId)
    .maybeSingle();

  if (!seller || String(seller.user_id) !== userId) {
    throw new HttpError(403, "Cette commande ne concerne pas votre boutique.");
  }

  return sellerId;
}

/**
 * Le VENDEUR marque la commande prête et reçoit le code de retrait à dicter.
 * Le code n'est renvoyé qu'ici : le client ne le voit jamais avant la remise.
 */
export async function markReadyForPickup(
  supabase: ServiceClient,
  params: { orderId: string; userId: string },
): Promise<PickupState> {
  if (!isCodeServiceConfigured) {
    throw new HttpError(
      503,
      "Les codes de retrait ne sont pas configurés sur ce serveur (DELIVERY_CODE_SECRET manquant).",
    );
  }

  const sellerId = await requireOrderSeller(supabase, params.orderId, params.userId);
  const order = await loadOrder(supabase, params.orderId);
  const status = asString(order.status, "pending");

  if (PICKED_UP_STATUSES.includes(status)) {
    throw new HttpError(409, "Cette commande a déjà été récupérée.");
  }
  if (status === "cancelled" || status === "refunded") {
    throw new HttpError(409, "Cette commande est annulée.");
  }

  const method = asString(order.delivery_method, "");
  if (method !== "seller_pickup") {
    const { data: delivery } = await supabase
      .from("order_deliveries")
      .select("mode")
      .eq("order_id", params.orderId)
      .eq("seller_id", sellerId)
      .maybeSingle();

    if (asString(delivery?.mode, method) !== "seller_pickup") {
      throw new HttpError(
        409,
        "Cette commande n'est pas en retrait chez le vendeur : elle doit être expédiée.",
      );
    }
  }

  const existingRes = await supabase
    .from("delivery_codes")
    .select("*")
    .eq("order_id", params.orderId)
    .eq("purpose", CODE_PURPOSES.DELIVERY)
    .maybeSingle();

  const existing = (existingRes.data as DbRow | null) ?? null;
  if (existing && !existing.consumed_at) {
    const availability = evaluateCodeAvailability(
      {
        consumedAt: null,
        expiresAt: String(existing.expires_at),
        attempts: Number(existing.attempts ?? 0),
        maxAttempts: Number(existing.max_attempts ?? 5),
      },
      new Date(),
    );
    if (availability.available) {
      // Déjà prêt : le vendeur peut RELIRE le code existant (il l'a peut-être
      // perdu), sans qu'un nouveau code soit émis — le client garde le même.
      const { error: statusError } = await supabase
        .from("orders")
        .update({ status: "ready_for_pickup", ready_for_pickup_at: new Date().toISOString() })
        .eq("id", params.orderId);
      if (statusError)
        console.warn(`[orders] statut retrait non enregistré : ${statusError.message}`);

      return {
        orderId: params.orderId,
        status: "ready_for_pickup",
        readyForPickupAt: new Date().toISOString(),
        pickedUpAt: null,
        code: decryptDeliveryCode(
          existing.code_cipher === null || existing.code_cipher === undefined
            ? null
            : String(existing.code_cipher),
        ),
        expiresAt: String(existing.expires_at),
        method: "seller_pickup",
      };
    }
  }

  const code = generateDeliveryCode();
  const expiresAt = computeCodeExpiry(CODE_PURPOSES.DELIVERY);
  const issueCount = existing ? Number(existing.issue_count ?? 1) + 1 : 1;

  const { error: codeError } = await supabase.from("delivery_codes").upsert(
    {
      order_id: params.orderId,
      purpose: CODE_PURPOSES.DELIVERY,
      code_hash: hashDeliveryCode(code),
      code_cipher: encryptDeliveryCode(code),
      attempts: 0,
      max_attempts: 5,
      issue_count: issueCount,
      expires_at: expiresAt,
      consumed_at: null,
      consumed_by: null,
      issued_by: params.userId,
      issued_at: new Date().toISOString(),
    },
    { onConflict: "order_id,purpose" },
  );

  if (codeError) throw new HttpError(500, `Code de retrait non généré : ${codeError.message}`);

  const { error: statusError } = await supabase
    .from("orders")
    .update({ status: "ready_for_pickup", ready_for_pickup_at: new Date().toISOString() })
    .eq("id", params.orderId);

  if (statusError) throw new HttpError(500, `Statut non enregistré : ${statusError.message}`);

  await tracePickup(supabase, {
    orderId: params.orderId,
    buyerId: String(order.user_id),
    body: `Votre commande ${formatOrderReference(params.orderId)} est prête à être retirée. Présentez-vous chez le vendeur : il vous donnera le code de retrait à saisir dans l'application.`,
    notifyTitle: "Commande prête à retirer",
    notifyBody: `Commande ${formatOrderReference(params.orderId)} : présentez-vous chez le vendeur.`,
  });

  /* E10 — notification du moteur (cloche + push) à l'acheteur. */
  await notifyOrderProgress(supabase, { orderId: params.orderId, status: "ready_for_pickup" });

  return {
    orderId: params.orderId,
    status: "ready_for_pickup",
    readyForPickupAt: new Date().toISOString(),
    pickedUpAt: null,
    // Le code n'est renvoyé QU'AU VENDEUR, au moment où il le dicte au client.
    code,
    expiresAt,
    method: "seller_pickup",
  };
}

/**
 * Le CLIENT confirme avoir récupéré sa commande avec le code donné par le
 * vendeur. La commande passe alors à `picked_up` : la remise est prouvée.
 */
export async function confirmOrderPickup(
  supabase: ServiceClient,
  params: { orderId: string; userId: string; code: string },
): Promise<PickupState> {
  const order = await loadOrder(supabase, params.orderId);
  const status = asString(order.status, "pending");

  if (String(order.user_id) !== params.userId) {
    throw new HttpError(403, "Cette commande ne vous appartient pas.");
  }
  if (PICKED_UP_STATUSES.includes(status)) {
    throw new HttpError(409, "Cette commande a déjà été récupérée.");
  }
  if (status !== "ready_for_pickup") {
    throw new HttpError(409, "Le vendeur n'a pas encore marqué cette commande prête au retrait.");
  }

  const submitted = (params.code ?? "").trim();
  if (!/^[0-9]{4,10}$/.test(submitted)) {
    throw new HttpError(400, "Saisissez le code à chiffres donné par le vendeur.");
  }

  const codeRes = await supabase
    .from("delivery_codes")
    .select("*")
    .eq("order_id", params.orderId)
    .eq("purpose", CODE_PURPOSES.DELIVERY)
    .maybeSingle();

  const record = (codeRes.data as DbRow | null) ?? null;
  if (!record) throw translateCodeFailure(CODE_FAILURE_REASONS.NOT_ISSUED, 0);

  const availability = evaluateCodeAvailability(
    {
      consumedAt: record.consumed_at ? String(record.consumed_at) : null,
      expiresAt: String(record.expires_at),
      attempts: Number(record.attempts ?? 0),
      maxAttempts: Number(record.max_attempts ?? 5),
    },
    new Date(),
  );

  if (!availability.available) {
    throw translateCodeFailure(
      availability.reason ?? CODE_FAILURE_REASONS.INVALID,
      Number(record.attempts ?? 0),
    );
  }

  if (!hashesMatch(hashDeliveryCode(submitted), String(record.code_hash))) {
    const attempts = Number(record.attempts ?? 0) + 1;
    await supabase.from("delivery_codes").update({ attempts }).eq("id", String(record.id));
    throw translateCodeFailure(CODE_FAILURE_REASONS.INVALID, attempts);
  }

  const pickedUpAt = new Date().toISOString();

  const { error: consumeError } = await supabase
    .from("delivery_codes")
    .update({ consumed_at: pickedUpAt, consumed_by: params.userId })
    .eq("id", String(record.id));

  if (consumeError) console.warn(`[orders] code de retrait non consommé : ${consumeError.message}`);

  const { error: statusError } = await supabase
    .from("orders")
    .update({ status: "picked_up", picked_up_at: pickedUpAt })
    .eq("id", params.orderId);

  if (statusError)
    throw new HttpError(500, `Confirmation non enregistrée : ${statusError.message}`);

  await tracePickup(supabase, {
    orderId: params.orderId,
    buyerId: params.userId,
    body: `Le client a récupéré la commande ${formatOrderReference(params.orderId)} chez le vendeur (code de retrait validé).`,
    notifyTitle: "Commande récupérée",
    notifyBody: `Commande ${formatOrderReference(params.orderId)} retirée par le client.`,
    notifySeller: true,
  });

  /* E10 — notification du moteur (cloche + push) : acheteur ET vendeur. */
  await notifyOrderProgress(supabase, { orderId: params.orderId, status: "picked_up" });

  return {
    orderId: params.orderId,
    status: "picked_up",
    readyForPickupAt: null,
    pickedUpAt,
    code: null,
    expiresAt: null,
    method: "seller_pickup",
  };
}

/** Trace du retrait dans la conversation liée (+ notification). */
async function tracePickup(
  supabase: ServiceClient,
  params: {
    orderId: string;
    buyerId: string;
    body: string;
    notifyTitle: string;
    notifyBody: string;
    notifySeller?: boolean;
  },
): Promise<void> {
  const conversationsRes = await supabase
    .from("conversations")
    .select("id, seller_id")
    .eq("order_id", params.orderId);

  const rows = (conversationsRes.data ?? []) as DbRow[];
  const conversationId = rows.length > 0 ? String(rows[0].id) : null;
  if (!conversationId) return;

  const { error } = await supabase.from("messages").insert({
    conversation_id: conversationId,
    sender_id: null,
    sender_role: "system",
    type: "system",
    body: params.body,
    metadata: {
      order: { order_id: params.orderId, reference: formatOrderReference(params.orderId) },
    },
  });

  if (error) console.warn(`[orders] trace de retrait non écrite : ${error.message}`);

  let recipient = params.buyerId;
  let audience: "buyer" | "seller" = "buyer";

  if (params.notifySeller) {
    const sellerId = rows.length > 0 ? String(rows[0].seller_id) : "";
    const { data: seller } = await supabase
      .from("seller_profiles")
      .select("user_id")
      .eq("id", sellerId)
      .maybeSingle();

    if (seller?.user_id) {
      recipient = String(seller.user_id);
      audience = "seller";
    }
  }

  await notifyChat(supabase, {
    userId: recipient,
    audience,
    type: "chat_order",
    title: params.notifyTitle,
    body: params.notifyBody,
    conversationId,
    orderId: params.orderId,
  });
}

/* ═══════════════════════════════════════════════════════════════════════════════
 * E6 — OÙ LE CLIENT DOIT SE PRÉSENTER
 *
 * Le code de retrait prouvait la remise, mais le client ne savait pas OÙ aller :
 * l'écran affichait seulement « présentez-vous chez le vendeur ». On expose donc
 * le nom de la boutique et le point de retrait déclaré par le vendeur.
 *
 * Lecture TOLÉRANTE : une table ou une colonne absente ne doit jamais faire
 * échouer l'affichage des commandes — on renvoie alors simplement `null`.
 * ═══════════════════════════════════════════════════════════════════════════════ */

export async function loadPickupInstructions(
  supabase: ServiceClient,
  sellerIds: string[],
): Promise<Map<string, PickupInstructions>> {
  const map = new Map<string, PickupInstructions>();
  const ids = [...new Set(sellerIds.filter((id) => id.length > 0))];
  if (ids.length === 0) return map;

  const profiles = new Map<string, DbRow>();
  const profilesRes = await supabase
    .from("seller_profiles")
    .select("id, shop_name, contact_phone")
    .in("id", ids);
  if (!profilesRes.error) {
    for (const row of (profilesRes.data ?? []) as DbRow[]) {
      profiles.set(asString(row.id), row);
    }
  }

  /** Le point de retrait de référence : le point par défaut, sinon le premier. */
  const points = new Map<string, DbRow>();
  const pointsRes = await supabase
    .from("seller_pickup_points")
    .select("*")
    .in("seller_id", ids)
    .eq("is_active", true)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true });
  if (!pointsRes.error) {
    for (const row of (pointsRes.data ?? []) as DbRow[]) {
      const sellerId = asString(row.seller_id);
      if (!points.has(sellerId)) points.set(sellerId, row);
    }
  }

  for (const id of ids) {
    map.set(id, buildPickupInstructions(profiles.get(id) ?? null, points.get(id) ?? null));
  }
  return map;
}
