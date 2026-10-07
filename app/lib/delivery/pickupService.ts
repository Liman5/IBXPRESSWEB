/**
 * IBXpress – Livraison : code de collecte et preuves (§13, §14, §19).
 *
 * SERVEUR UNIQUEMENT. Règles appliquées :
 *  - le code n'est jamais stocké en clair (hash + chiffrement) ;
 *  - le code n'est renvoyé QU'AU VENDEUR (§13 : « le vendeur communique le
 *    code ») et à IBXpress — jamais au livreur, jamais à l'acheteur ;
 *  - la vérification est atomique en base (une tentative erronée est persistée) ;
 *  - les preuves sont facultatives sauf politique contraire (§14).
 */

import { HttpError } from "../http";
import { assertDbOk } from "../supabaseServer";
import {
  CODE_FAILURE_MESSAGES,
  CODE_FAILURE_REASONS,
  CODE_PURPOSES,
  attemptsRemaining,
  buildProofStoragePath,
  computeCodeExpiry,
  evaluateCodeAvailability,
  hasRequiredPickupProof,
  pickupProofRequirements,
  validateProofUploadMeta,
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
import { createSignedPathUrl } from "./driverQueries";
import { STORAGE_BUCKETS, STORAGE_SCOPES, uploadFile } from "../storage";
import { mapDeliveryOrderRow } from "./missionMappers";
import type { ServiceClient } from "./missionService";
import type { DbRow } from "./mappers";
import type { DeliveryOrder } from "./types";

/** Statuts pendant lesquels un code de collecte reste utile. */
const PICKUP_CODE_USABLE_STATUSES: readonly DeliveryStatus[] = [
  DELIVERY_STATUS.DRIVER_ACCEPTED,
  DELIVERY_STATUS.DRIVER_EN_ROUTE_TO_PICKUP,
  DELIVERY_STATUS.DRIVER_ARRIVED_PICKUP,
  DELIVERY_STATUS.PICKUP_VERIFICATION,
];

export interface PickupCodeView {
  purpose: string;
  /** Code en clair : renvoyé uniquement au vendeur / à IBXpress. */
  code: string | null;
  expiresAt: string;
  attempts: number;
  maxAttempts: number;
  attemptsRemaining: number;
  consumedAt: string | null;
  issueCount: number;
}

function toCodeView(row: DbRow, includeCode: boolean): PickupCodeView {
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

/* ───────────────────── Émission du code de collecte ─────────────────────── */

export async function issuePickupCode(
  supabase: ServiceClient,
  params: { mission: DeliveryOrder; actorId: string | null; reissue: boolean },
): Promise<PickupCodeView> {
  if (!isCodeServiceConfigured()) {
    throw new HttpError(
      503,
      "Les codes de collecte ne sont pas configurés sur ce serveur (DELIVERY_CODE_SECRET manquant).",
    );
  }

  const { mission, actorId, reissue } = params;

  if (!PICKUP_CODE_USABLE_STATUSES.includes(mission.status)) {
    throw new HttpError(
      409,
      "Un code de collecte ne peut plus être généré à ce stade de la mission.",
      { status: mission.status },
    );
  }

  const existingRes = await supabase
    .from("delivery_codes")
    .select("*")
    .eq("delivery_id", mission.id)
    .eq("purpose", CODE_PURPOSES.PICKUP)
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
    if (availability.available) {
      return toCodeView(existing, true);
    }
    // Code inutilisable (expiré, verrouillé, consommé) : on en émet un nouveau
    // pour que le vendeur puisse dicter un code valide (émission journalisée).
  }

  const code = generateDeliveryCode();
  const expiresAt = computeCodeExpiry(CODE_PURPOSES.PICKUP);
  const issueCount = existing ? Number(existing.issue_count ?? 1) + 1 : 1;

  const { data, error } = await supabase
    .from("delivery_codes")
    .upsert(
      {
        delivery_id: mission.id,
        purpose: CODE_PURPOSES.PICKUP,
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
  if (!data) throw new HttpError(500, "Le code de collecte n'a pas pu être généré.");

  // Journal (§27) : jamais le code, uniquement les métadonnées.
  const { error: eventError } = await supabase.from("delivery_events").insert({
    delivery_id: mission.id,
    order_id: mission.orderId,
    event_type: DELIVERY_EVENT_TYPES.PICKUP_CODE_ISSUED,
    actor_type: actorId ? "seller" : "system",
    actor_id: actorId,
    status_from: mission.status,
    status_to: mission.status,
    source: "api",
    metadata: {
      purpose: CODE_PURPOSES.PICKUP,
      reissued: Boolean(existing),
      issueCount,
      expiresAt,
    },
  });
  assertDbOk(eventError, "delivery_events");

  return toCodeView(data as DbRow, true);
}

/** Lecture du code pour le vendeur / IBXpress (jamais pour le livreur). */
export async function loadPickupCode(
  supabase: ServiceClient,
  missionId: string,
  includeCode: boolean,
): Promise<PickupCodeView | null> {
  const { data, error } = await supabase
    .from("delivery_codes")
    .select("*")
    .eq("delivery_id", missionId)
    .eq("purpose", CODE_PURPOSES.PICKUP)
    .maybeSingle();

  assertDbOk(error, "delivery_codes");
  return data ? toCodeView(data as DbRow, includeCode) : null;
}

/* ───────────────────────────── Preuves (§14, §19) ──────────────────────── */

export interface ProofView {
  id: string;
  kind: string;
  hasFile: boolean;
  valueText: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  capturedAt: string;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
}

function asOptionalNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asOptionalString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function mapProofRow(row: DbRow): ProofView {
  return {
    id: String(row.id),
    kind: String(row.kind),
    hasFile: Boolean(row.storage_path),
    valueText: asOptionalString(row.value_text),
    mimeType: asOptionalString(row.mime_type),
    sizeBytes: asOptionalNumber(row.size_bytes),
    capturedAt: String(row.captured_at),
    lat: asOptionalNumber(row.lat),
    lng: asOptionalNumber(row.lng),
    accuracyM: asOptionalNumber(row.accuracy_m),
  };
}

export async function listProofs(
  supabase: ServiceClient,
  deliveryId: string,
): Promise<ProofView[]> {
  const { data, error } = await supabase
    .from("delivery_proofs")
    .select("*")
    .eq("delivery_id", deliveryId)
    .order("captured_at", { ascending: true });
  assertDbOk(error, "delivery_proofs");
  return ((data ?? []) as DbRow[]).map((row) => mapProofRow(row));
}

/** Ligne brute d'une preuve (avec son chemin privé) — usage serveur. */
export async function loadProofRecord(
  supabase: ServiceClient,
  deliveryId: string,
  proofId: string,
): Promise<{ id: string; kind: string; storagePath: string | null } | null> {
  const { data, error } = await supabase
    .from("delivery_proofs")
    .select("id, kind, storage_path")
    .eq("id", proofId)
    .eq("delivery_id", deliveryId)
    .maybeSingle();
  assertDbOk(error, "delivery_proofs");
  if (!data) return null;
  return {
    id: String(data.id),
    kind: String(data.kind),
    storagePath: asOptionalString(data.storage_path),
  };
}

/** URL signée TEMPORAIRE d'une preuve (jamais d'URL publique, §33). */
export async function createProofSignedUrl(
  supabase: ServiceClient,
  storagePath: string,
): Promise<{ url: string; expiresInSeconds: number }> {
  return createSignedPathUrl(
    supabase,
    DELIVERY_CONFIG.proof.pickup.storageBucket,
    storagePath,
    DELIVERY_CONFIG.proof.pickup.signedUrlTtlSeconds,
  );
}

/** Preuve "texte" : poids relevé, numéro de colis, note. */
export async function addTextProof(
  supabase: ServiceClient,
  params: {
    mission: DeliveryOrder;
    kind: string;
    valueText: string;
    actorId: string;
    lat?: number | null;
    lng?: number | null;
    accuracyM?: number | null;
  },
): Promise<ProofView> {
  const { data, error } = await supabase
    .from("delivery_proofs")
    .insert({
      delivery_id: params.mission.id,
      kind: params.kind,
      value_text: params.valueText.slice(0, 200),
      captured_by: params.actorId,
      lat: params.lat ?? null,
      lng: params.lng ?? null,
      accuracy_m: params.accuracyM ?? null,
    })
    .select("*")
    .maybeSingle();

  assertDbOk(error, "delivery_proofs");
  if (!data) throw new HttpError(500, "La preuve n'a pas pu être enregistrée.");
  return mapProofRow(data as DbRow);
}

/** Preuve "fichier" (photo, signature) : bucket privé, nom de fichier maîtrisé. */
export async function uploadProofFile(
  supabase: ServiceClient,
  params: {
    mission: DeliveryOrder;
    kind: string;
    buffer: ArrayBuffer;
    mimeType: string;
    sizeBytes: number;
    actorId: string;
    lat?: number | null;
    lng?: number | null;
    accuracyM?: number | null;
  },
): Promise<ProofView> {
  const validation = validateProofUploadMeta({
    mimeType: params.mimeType,
    sizeBytes: params.sizeBytes,
  });
  if (!validation.ok) {
    throw new HttpError(400, validation.errors[0] ?? "Fichier refusé.", {
      errors: validation.errors,
    });
  }

  // STOCKAGE : Cloudflare R2, bucket privé « IBXpress Private ». La clé d'objet
  // est construite par le serveur (dossier `orders/{commande}/proofs/`), le type
  // est imposé par la politique et la taille réelle est relue depuis le stockage.
  const stored = await uploadFile({
    scope: STORAGE_SCOPES.ORDER_PROOF,
    resourceId: params.mission.orderId,
    body: params.buffer,
    mimeType: params.mimeType,
    sizeBytes: params.sizeBytes,
    originalName: null,
  });

  const { data, error } = await supabase
    .from("delivery_proofs")
    .insert({
      delivery_id: params.mission.id,
      kind: params.kind,
      storage_bucket: stored.bucket,
      storage_path: stored.objectKey,
      mime_type: stored.mimeType,
      size_bytes: stored.sizeBytes,
      captured_by: params.actorId,
      lat: params.lat ?? null,
      lng: params.lng ?? null,
      accuracy_m: params.accuracyM ?? null,
    })
    .select("*")
    .maybeSingle();

  assertDbOk(error, "delivery_proofs");
  if (!data) throw new HttpError(500, "La preuve n'a pas pu être enregistrée.");
  return mapProofRow(data as DbRow);
}

/* ─────────────────── Vérification du code de collecte (§13) ─────────────── */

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

function translateCodeFailure(reason: string | null, attempts: number | null): HttpError {
  const key = (reason ?? CODE_FAILURE_REASONS.INVALID) as CodeFailureReason;
  const message = CODE_FAILURE_MESSAGES[key] ?? "Code de collecte refusé.";
  return new HttpError(409, message, { reason: key, attempts });
}

/**
 * Vérifie le code de collecte et applique la transition (§13).
 * Tout est atomique : la vérification, la consommation du code et le changement
 * d'état ont lieu dans la même transaction (RPC `delivery_verify_code`).
 */
export async function verifyPickupCode(
  supabase: ServiceClient,
  params: { mission: DeliveryOrder; driverId: string; driverUserId: string; code: string },
): Promise<DeliveryOrder> {
  if (!isCodeServiceConfigured()) {
    throw new HttpError(503, "Les codes de collecte ne sont pas configurés sur ce serveur.");
  }

  const { mission, driverId, driverUserId, code } = params;

  if (mission.driverId !== driverId) {
    throw new HttpError(403, "Cette mission n'est pas la vôtre.");
  }

  const codeView = await loadPickupCode(supabase, mission.id, false);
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

  // Preuve de collecte exigée par la politique (§14) ?
  const requirements = pickupProofRequirements(mission.parcel.value);
  if (requirements.photoRequired) {
    const proofs = await loadProofKinds(supabase, mission.id);
    if (!hasRequiredPickupProof(proofs, requirements)) {
      throw new HttpError(400, requirements.reason ?? "Une preuve de collecte est requise.", {
        proofRequired: "photo",
      });
    }
  }

  // Le passage explicite par `pickup_verification` est respecté (§17).
  const needsIntermediate = mission.status === DELIVERY_STATUS.DRIVER_ARRIVED_PICKUP;

  const { data, error } = await supabase.rpc("delivery_verify_code", {
    p_delivery_id: mission.id,
    p_purpose: CODE_PURPOSES.PICKUP,
    p_submitted_hash: hashDeliveryCode(code),
    p_expected_status: mission.status,
    p_new_status: DELIVERY_STATUS.PICKED_UP,
    p_event_type: DELIVERY_EVENT_TYPES.PACKAGE_PICKED_UP,
    p_intermediate_status: needsIntermediate ? DELIVERY_STATUS.PICKUP_VERIFICATION : null,
    p_intermediate_event: needsIntermediate ? DELIVERY_EVENT_TYPES.PICKUP_CONFIRMED : null,
    p_actor_type: "driver",
    p_actor_id: driverUserId,
    p_metadata: { driverId, pickupPointId: mission.pickupPointId },
  });

  if (error) {
    // Le code SQL est exposé dans `details` : la réponse reste générique pour le
    // livreur, mais le support (onglet Réseau / journaux) dispose du motif exact
    // au lieu d'un 500 muet — comme l'ambiguïté de colonne 42702 corrigée en 44.
    console.error("[delivery-api] verify code:", error.message);
    throw new HttpError(500, "La vérification du code de collecte n'a pas abouti.", {
      sqlCode: (error as { code?: string }).code ?? null,
    });
  }

  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const result = rows[0] as DbRow | undefined;
  if (!result) throw new HttpError(500, "La vérification du code de collecte n'a pas abouti.");

  if (result.ok !== true) {
    throw translateCodeFailure(
      result.reason === null || result.reason === undefined ? null : String(result.reason),
      result.attempts === null || result.attempts === undefined ? null : Number(result.attempts),
    );
  }

  const missionRow = result.mission as DbRow | null;
  if (!missionRow) throw new HttpError(500, "Transition de collecte incomplète.");
  return mapDeliveryOrderRow(missionRow);
}



