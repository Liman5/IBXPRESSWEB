/**
 * IBXpress – Livraison : code de livraison et preuve de livraison (§18, §19).
 *
 * SERVEUR UNIQUEMENT. Règles appliquées :
 *  - le code de livraison est généré côté serveur, jamais stocké en clair
 *    (empreinte HMAC + chiffrement authentifié) et JAMAIS renvoyé au livreur ;
 *  - il est lisible par l'ACHETEUR (c'est lui qui le donne au livreur, §18) et
 *    par IBXpress pour le support — jamais par le vendeur ;
 *  - la vérification est atomique en base (`delivery_verify_code`) : une tentative
 *    erronée est persistée, un code consommé ne peut pas resservir ;
 *  - la preuve de livraison reste facultative (§19) : elle n'est jamais exigée
 *    pour valider une livraison, sauf politique explicite.
 */

import { HttpError } from "../http";
import { assertDbOk } from "../supabaseServer";
import {
  CODE_FAILURE_MESSAGES,
  CODE_FAILURE_REASONS,
  CODE_PURPOSES,
  attemptsRemaining,
  computeCodeExpiry,
  deliveryProofRequirements,
  evaluateCodeAvailability,
  isDeliveryProofKind,
  isProofWindowOpen,
  type CodeFailureReason,
} from "./codePolicy";
import { DELIVERY_CONFIG } from "./config";
import { DELIVERY_EVENT_TYPES, DELIVERY_STATUS, type DeliveryStatus } from "./constants";
import {
  decryptDeliveryCode,
  encryptDeliveryCode,
  generateDeliveryCode,
  hashDeliveryCode,
  isCodeServiceConfigured,
} from "./deliveryCodeCrypto";
import { mapDeliveryOrderRow } from "./missionMappers";
import type { ServiceClient } from "./missionService";
import type { DbRow } from "./mappers";
import type { DeliveryOrder } from "./types";

/** Statuts pendant lesquels le code de livraison doit exister. */
const DELIVERY_CODE_USABLE_STATUSES: readonly DeliveryStatus[] = [
  DELIVERY_STATUS.PICKED_UP,
  DELIVERY_STATUS.IN_TRANSIT,
  DELIVERY_STATUS.DRIVER_ARRIVED_DELIVERY,
  DELIVERY_STATUS.DELIVERY_VERIFICATION,
];

export interface DeliveryCodeView {
  purpose: string;
  /** Code en clair : renvoyé uniquement à l'acheteur / à IBXpress. */
  code: string | null;
  expiresAt: string;
  attempts: number;
  maxAttempts: number;
  attemptsRemaining: number;
  consumedAt: string | null;
  issueCount: number;
}

function toCodeView(row: DbRow, includeCode: boolean): DeliveryCodeView {
  const maxAttempts = Number(row.max_attempts ?? DELIVERY_CONFIG.codes.maxAttempts);
  const attempts = Number(row.attempts ?? 0);
  return {
    purpose: String(row.purpose),
    code: includeCode ? decryptDeliveryCode(String(row.code_cipher ?? "")) : null,
    expiresAt: String(row.expires_at),
    attempts,
    maxAttempts,
    attemptsRemaining: attemptsRemaining({
      consumedAt: row.consumed_at ? String(row.consumed_at) : null,
      expiresAt: String(row.expires_at),
      attempts,
      maxAttempts,
    }),
    consumedAt: row.consumed_at ? String(row.consumed_at) : null,
    issueCount: Number(row.issue_count ?? 1),
  };
}

/* ─────────────────── Émission du code de livraison (§18) ─────────────────── */

export async function issueDeliveryCode(
  supabase: ServiceClient,
  params: { mission: DeliveryOrder; actorId: string | null; actorType: string; reissue: boolean },
): Promise<DeliveryCodeView> {
  if (!isCodeServiceConfigured()) {
    throw new HttpError(
      503,
      "Les codes de livraison ne sont pas configurés sur ce serveur (DELIVERY_CODE_SECRET manquant).",
    );
  }

  const { mission, actorId, actorType, reissue } = params;

  if (!DELIVERY_CODE_USABLE_STATUSES.includes(mission.status)) {
    throw new HttpError(
      409,
      "Un code de livraison ne peut être généré qu'après la prise en charge du colis.",
      { status: mission.status },
    );
  }

  const existingRes = await supabase
    .from("delivery_codes")
    .select("*")
    .eq("delivery_id", mission.id)
    .eq("purpose", CODE_PURPOSES.DELIVERY)
    .maybeSingle();
  assertDbOk(existingRes.error, "delivery_codes");
  const existing = existingRes.data as DbRow | null;

  if (existing && !reissue) {
    const availability = evaluateCodeAvailability(
      {
        consumedAt: existing.consumed_at ? String(existing.consumed_at) : null,
        expiresAt: String(existing.expires_at),
        attempts: Number(existing.attempts ?? 0),
        maxAttempts: Number(existing.max_attempts ?? DELIVERY_CONFIG.codes.maxAttempts),
      },
      new Date(),
    );
    // Un code expiré est réémis : l'acheteur doit toujours avoir un code valable.
    if (availability.available) return toCodeView(existing, true);
  }

  const code = generateDeliveryCode();
  const expiresAt = computeCodeExpiry(CODE_PURPOSES.DELIVERY);
  const issueCount = existing ? Number(existing.issue_count ?? 1) + 1 : 1;

  const { data, error } = await supabase
    .from("delivery_codes")
    .upsert(
      {
        delivery_id: mission.id,
        purpose: CODE_PURPOSES.DELIVERY,
        code_hash: hashDeliveryCode(code),
        code_cipher: encryptDeliveryCode(code),
        attempts: 0,
        max_attempts: DELIVERY_CONFIG.codes.maxAttempts,
        issue_count: issueCount,
        expires_at: expiresAt,
        consumed_at: null,
        consumed_by: null,
        issued_by: actorId,
        issued_at: new Date().toISOString(),
      },
      { onConflict: "delivery_id,purpose" },
    )
    .select("*")
    .maybeSingle();

  assertDbOk(error, "delivery_codes");
  if (!data) throw new HttpError(500, "Le code de livraison n'a pas pu être généré.");

  // Journal (§27) : jamais le code, uniquement les métadonnées.
  const { error: eventError } = await supabase.from("delivery_events").insert({
    delivery_id: mission.id,
    order_id: mission.orderId,
    event_type: DELIVERY_EVENT_TYPES.DELIVERY_CODE_ISSUED,
    actor_type: actorType,
    actor_id: actorId,
    status_from: mission.status,
    status_to: mission.status,
    source: "api",
    metadata: {
      purpose: CODE_PURPOSES.DELIVERY,
      reissued: Boolean(existing),
      issueCount,
      expiresAt,
    },
  });
  assertDbOk(eventError, "delivery_events");

  return toCodeView(data as DbRow, true);
}

/** Lecture du code pour l'acheteur / IBXpress (jamais pour le livreur). */
export async function loadDeliveryCode(
  supabase: ServiceClient,
  missionId: string,
  includeCode: boolean,
): Promise<DeliveryCodeView | null> {
  const { data, error } = await supabase
    .from("delivery_codes")
    .select("*")
    .eq("delivery_id", missionId)
    .eq("purpose", CODE_PURPOSES.DELIVERY)
    .maybeSingle();

  assertDbOk(error, "delivery_codes");
  return data ? toCodeView(data as DbRow, includeCode) : null;
}

/* ──────────── Vérification du code de livraison (§18, §33) ──────────────── */

function translateCodeFailure(reason: string | null, attempts: number | null): HttpError {
  const key = (reason ?? CODE_FAILURE_REASONS.INVALID) as CodeFailureReason;
  const message = CODE_FAILURE_MESSAGES[key] ?? "Code de livraison refusé.";
  return new HttpError(409, message, { reason: key, attempts });
}

async function loadProofKinds(
  supabase: ServiceClient,
  missionId: string,
): Promise<Array<{ kind: string }>> {
  const { data, error } = await supabase
    .from("delivery_proofs")
    .select("kind")
    .eq("delivery_id", missionId);
  assertDbOk(error, "delivery_proofs");
  return ((data ?? []) as DbRow[]).map((row) => ({ kind: String(row.kind) }));
}

/**
 * Vérifie le code de livraison et applique la transition (§18).
 * Le passage par `delivery_verification` est respecté : arrivée chez le client
 * → vérification → livré. Tout est atomique (RPC `delivery_verify_code`).
 */
export async function verifyDeliveryCode(
  supabase: ServiceClient,
  params: { mission: DeliveryOrder; driverId: string; driverUserId: string; code: string },
): Promise<DeliveryOrder> {
  if (!isCodeServiceConfigured()) {
    throw new HttpError(503, "Les codes de livraison ne sont pas configurés sur ce serveur.");
  }

  const { mission, driverId, driverUserId, code } = params;

  if (mission.driverId !== driverId) {
    throw new HttpError(403, "Cette mission n'est pas la vôtre.");
  }

  if (
    mission.status !== DELIVERY_STATUS.DRIVER_ARRIVED_DELIVERY &&
    mission.status !== DELIVERY_STATUS.DELIVERY_VERIFICATION
  ) {
    throw new HttpError(
      409,
      "Le code de livraison ne peut être saisi qu'une fois arrivé chez le client.",
      { status: mission.status },
    );
  }

  const codeView = await loadDeliveryCode(supabase, mission.id, false);
  if (!codeView) {
    throw translateCodeFailure(CODE_FAILURE_REASONS.NOT_ISSUED, 0);
  }

  const availability = evaluateCodeAvailability(
    {
      consumedAt: codeView.consumedAt,
      expiresAt: codeView.expiresAt,
      attempts: codeView.attempts,
      maxAttempts: codeView.maxAttempts,
    },
    new Date(),
  );
  if (!availability.available) {
    throw translateCodeFailure(
      availability.reason ?? CODE_FAILURE_REASONS.INVALID,
      codeView.attempts,
    );
  }

  // Preuve de livraison exigée par la politique (§19) ? Par défaut : non.
  const requirements = deliveryProofRequirements();
  if (requirements.photoRequired) {
    const proofs = await loadProofKinds(supabase, mission.id);
    const hasPhoto = proofs.some((proof) => proof.kind === "delivery_photo");
    if (!hasPhoto) {
      throw new HttpError(400, requirements.reason ?? "Une preuve de livraison est requise.", {
        proofRequired: "photo",
      });
    }
  }

  const needsIntermediate = mission.status === DELIVERY_STATUS.DRIVER_ARRIVED_DELIVERY;

  const { data, error } = await supabase.rpc("delivery_verify_code", {
    p_delivery_id: mission.id,
    p_purpose: CODE_PURPOSES.DELIVERY,
    p_submitted_hash: hashDeliveryCode(code),
    p_expected_status: mission.status,
    p_new_status: DELIVERY_STATUS.DELIVERED,
    p_event_type: DELIVERY_EVENT_TYPES.DELIVERED,
    p_intermediate_status: needsIntermediate ? DELIVERY_STATUS.DELIVERY_VERIFICATION : null,
    p_intermediate_event: needsIntermediate ? DELIVERY_EVENT_TYPES.DELIVERY_CODE_VERIFIED : null,
    p_actor_type: "driver",
    p_actor_id: driverUserId,
    p_metadata: { driverId, dropoffCity: mission.dropoff.city },
  });

  if (error) {
    // Même règle que pour la collecte : le motif SQL exact est joignable dans
    // `details` sans exposer de message interne au client final.
    console.error("[delivery-api] verify delivery code:", error.message);
    throw new HttpError(500, "La vérification du code de livraison n'a pas abouti.", {
      sqlCode: (error as { code?: string }).code ?? null,
    });
  }

  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const result = rows[0] as DbRow | undefined;
  if (!result) throw new HttpError(500, "La vérification du code de livraison n'a pas abouti.");

  if (result.ok !== true) {
    throw translateCodeFailure(
      result.reason === null || result.reason === undefined ? null : String(result.reason),
      result.attempts === null || result.attempts === undefined ? null : Number(result.attempts),
    );
  }

  const missionRow = result.mission as DbRow | null;
  if (!missionRow) throw new HttpError(500, "Transition de livraison incomplète.");
  return mapDeliveryOrderRow(missionRow);
}

/** Le code de livraison peut-il être consulté par l'acheteur à ce stade ? */
export function isDeliveryCodeAvailableStatus(status: string): boolean {
  return (
    DELIVERY_CODE_USABLE_STATUSES.includes(status as DeliveryStatus) ||
    status === DELIVERY_STATUS.DELIVERED
  );
}

/**
 * Une preuve peut-elle être déposée à cet instant ? (§14, §19)
 * La fenêtre est évaluée côté serveur, jamais d'après le client.
 */
export function canRecordProof(params: {
  kind: string;
  status: string;
  deliveredAt: string | null;
  now?: Date;
}): boolean {
  return isProofWindowOpen(params);
}

