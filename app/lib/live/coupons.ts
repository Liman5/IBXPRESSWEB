/**
 * IBXpress – Coupons du live (Phase 4).
 *
 * Un coupon de live n'est PAS un nouveau moteur de remise : c'est un
 * `seller_promos` de type `coupon` auquel on ajoute `live_id`, `max_uses` et
 * `max_uses_per_buyer`. La remise est calculée et appliquée par
 * `public.create_order` (migration 96), jamais par le client.
 *
 * Ce module ne fait que :
 *  - créer / lister / désactiver les coupons d'un live (vendeur propriétaire) ;
 *  - exposer au spectateur le coupon actif (code, remise, utilisations restantes).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../http";

type ServiceClient = SupabaseClient;

interface Row {
  [key: string]: unknown;
}

export interface LiveCouponView {
  id: string;
  code: string;
  /** Remise en pourcentage (1..70). */
  discount: number;
  minOrder: number;
  /** NULL = illimité. */
  maxUses: number | null;
  maxUsesPerBuyer: number;
  usedCount: number;
  /** Utilisations restantes (null si illimité). */
  remaining: number | null;
  isActive: boolean;
  endsAt: string | null;
  /** Fin de validité à l'heure près (compte à rebours). */
  expiresAt: string | null;
}

export interface LiveCouponInput {
  code?: unknown;
  discount?: unknown;
  maxUses?: unknown;
  minOrder?: unknown;
  /** Durée de validité en minutes (5..240). Vide = pas de compte à rebours. */
  durationMinutes?: unknown;
}

const MAX_DISCOUNT = 70;
const MIN_DISCOUNT = 1;
const MAX_USES_CAP = 10000;

/** Code : 4 à 16 caractères, lettres/chiffres, sans I, O, 0, 1 (confusion). */
const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{4,16}$/;

export function normalizeLiveCouponCode(raw: unknown): string {
  return String(raw ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 16);
}

/** Valide la saisie du vendeur. Retourne un message d'erreur ou null (pure). */
export function validateLiveCouponInput(input: LiveCouponInput): string | null {
  const code = normalizeLiveCouponCode(input.code);
  if (!CODE_PATTERN.test(code)) {
    return "Le code doit contenir 4 à 16 lettres ou chiffres (I, O, 0 et 1 sont refusés).";
  }

  const discount = Number(input.discount);
  if (!Number.isFinite(discount) || !Number.isInteger(discount)) {
    return "La remise doit être un pourcentage entier.";
  }
  if (discount < MIN_DISCOUNT || discount > MAX_DISCOUNT) {
    return `La remise doit être comprise entre ${MIN_DISCOUNT} % et ${MAX_DISCOUNT} %.`;
  }

  if (input.maxUses !== null && input.maxUses !== undefined && input.maxUses !== "") {
    const maxUses = Number(input.maxUses);
    if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > MAX_USES_CAP) {
      return `Le nombre d'utilisations doit être compris entre 1 et ${MAX_USES_CAP}.`;
    }
  }

  if (input.minOrder !== null && input.minOrder !== undefined && input.minOrder !== "") {
    const minOrder = Number(input.minOrder);
    if (!Number.isFinite(minOrder) || minOrder < 0) {
      return "Le minimum de panier ne peut pas être négatif.";
    }
  }

  if (
    input.durationMinutes !== null &&
    input.durationMinutes !== undefined &&
    input.durationMinutes !== ""
  ) {
    const minutes = Number(input.durationMinutes);
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240) {
      return "La durée de validité doit être comprise entre 5 et 240 minutes.";
    }
  }

  return null;
}

/** Utilisations restantes à partir du nombre d'utilisations déjà enregistrées. */
export function computeRemaining(maxUses: number | null, usedCount: number): number | null {
  if (maxUses === null) return null;
  return Math.max(0, maxUses - Math.max(0, usedCount));
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function fail(error: { message?: string } | null | undefined, context: string): never {
  throw new HttpError(500, `Base de données indisponible (${context}).`, {
    detail: error?.message ?? null,
  });
}

function missingMigration(error: { message?: string } | null | undefined): boolean {
  const message = error?.message ?? "";
  return /live_id|max_uses|live_coupon_redemptions|column|schema cache/i.test(message);
}

const MIGRATION_HINT =
  "Les coupons du live nécessitent la migration 96 (coupons live et commandes rattachées).";

async function requireLiveOwnedBy(
  supabase: ServiceClient,
  liveId: string,
  userId: string,
): Promise<{ sellerId: string; status: string }> {
  const { data: live, error } = await supabase
    .from("live_sessions")
    .select("id, seller_id, status")
    .eq("id", liveId)
    .maybeSingle();

  if (error) fail(error, "live_sessions");

  const { data: seller } = await supabase
    .from("seller_profiles")
    .select("id, user_id")
    .eq("user_id", userId)
    .maybeSingle();

  if (!live || !seller || asString(live.seller_id) !== asString(seller.id)) {
    throw new HttpError(403, "Seul le vendeur de ce live peut gérer ses coupons.");
  }

  return { sellerId: asString(seller.id), status: asString(live.status) };
}

async function countRedemptions(
  supabase: ServiceClient,
  promoIds: string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (promoIds.length === 0) return counts;

  const { data, error } = await supabase
    .from("live_coupon_redemptions")
    .select("promo_id")
    .in("promo_id", promoIds);

  if (error) {
    if (missingMigration(error)) return counts;
    fail(error, "live_coupon_redemptions");
  }

  for (const row of (data ?? []) as Row[]) {
    const id = asString(row.promo_id);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

function mapCoupon(row: Row, usedCount: number): LiveCouponView {
  const maxUses =
    row.max_uses === null || row.max_uses === undefined ? null : asNumber(row.max_uses);
  return {
    id: asString(row.id),
    code: asString(row.code),
    discount: asNumber(row.discount),
    minOrder: asNumber(row.min_order),
    maxUses,
    maxUsesPerBuyer: Math.max(1, asNumber(row.max_uses_per_buyer, 1)),
    usedCount,
    remaining: computeRemaining(maxUses, usedCount),
    isActive: row.is_active === true,
    endsAt: row.end_date ? asString(row.end_date) : null,
    expiresAt: row.expires_at ? asString(row.expires_at) : null,
  };
}

/** Coupons d'un live, avec leurs compteurs (vendeur propriétaire uniquement). */
export async function listLiveCoupons(
  supabase: ServiceClient,
  liveId: string,
  userId: string,
): Promise<LiveCouponView[]> {
  await requireLiveOwnedBy(supabase, liveId, userId);

  const { data, error } = await supabase
    .from("seller_promos")
    .select("id, code, discount, min_order, max_uses, max_uses_per_buyer, is_active, end_date, expires_at")
    .eq("live_id", liveId)
    .eq("promo_type", "coupon")
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) {
    if (missingMigration(error)) throw new HttpError(503, MIGRATION_HINT);
    fail(error, "seller_promos");
  }

  const rows = (data ?? []) as Row[];
  const counts = await countRedemptions(
    supabase,
    rows.map((row) => asString(row.id)).filter(Boolean),
  );

  return rows.map((row) => mapCoupon(row, counts.get(asString(row.id)) ?? 0));
}

/** Crée un coupon pour ce live. Le code doit être unique chez ce vendeur. */
export async function createLiveCoupon(
  supabase: ServiceClient,
  params: { liveId: string; userId: string } & LiveCouponInput,
): Promise<LiveCouponView> {
  const { sellerId, status } = await requireLiveOwnedBy(supabase, params.liveId, params.userId);

  if (status !== "live" && status !== "scheduled") {
    throw new HttpError(409, "Ce live est terminé : impossible de créer un coupon.");
  }

  const invalid = validateLiveCouponInput(params);
  if (invalid) throw new HttpError(400, invalid);

  const code = normalizeLiveCouponCode(params.code);
  const discount = Math.round(Number(params.discount));
  const maxUses =
    params.maxUses === null || params.maxUses === undefined || params.maxUses === ""
      ? null
      : Math.round(Number(params.maxUses));
  const minOrder = Math.max(0, Number(params.minOrder ?? 0) || 0);

  // Un même code ne doit pas désigner deux remises différentes chez un vendeur.
  const { data: existing, error: existingError } = await supabase
    .from("seller_promos")
    .select("id, live_id")
    .eq("seller_id", sellerId)
    .eq("promo_type", "coupon")
    .ilike("code", code)
    .maybeSingle();

  if (existingError && !missingMigration(existingError)) fail(existingError, "seller_promos");
  if (existing && asString(existing.live_id) !== params.liveId) {
    throw new HttpError(409, "Ce code existe déjà dans votre boutique. Choisissez-en un autre.");
  }

  /*
   * DURÉE DE VALIDITÉ : on enregistre `expires_at` (heure exacte, pour le compte
   * à rebours) ET `end_date` (jour), afin que `create_order` — qui ne connaît que
   * la date — continue de refuser un code expiré sans modification SQL.
   */
  const durationRaw = params.durationMinutes;
  const durationMinutes =
    durationRaw === null || durationRaw === undefined || durationRaw === ""
      ? null
      : Math.round(Number(durationRaw));

  const expiresAt =
    durationMinutes && durationMinutes > 0
      ? new Date(Date.now() + durationMinutes * 60_000)
      : null;

  const { data, error } = await supabase
    .from("seller_promos")
    .insert({
      seller_id: sellerId,
      promo_type: "coupon",
      label: `Live -${discount}%`,
      discount,
      code,
      min_order: minOrder,
      product_ids: [],
      is_active: true,
      live_id: params.liveId,
      max_uses: maxUses,
      max_uses_per_buyer: 1,
      ...(expiresAt ? { expires_at: expiresAt.toISOString() } : {}),
      ...(expiresAt ? { end_date: expiresAt.toISOString().slice(0, 10) } : {}),
    })
    .select("id, code, discount, min_order, max_uses, max_uses_per_buyer, is_active, end_date, expires_at")
    .single();

  if (error) {
    if (missingMigration(error)) throw new HttpError(503, MIGRATION_HINT);
    fail(error, "seller_promos");
  }

  return mapCoupon(data as Row, 0);
}

/** Désactive un coupon (les utilisations déjà enregistrées sont conservées). */
export async function deactivateLiveCoupon(
  supabase: ServiceClient,
  params: { liveId: string; couponId: string; userId: string },
): Promise<void> {
  await requireLiveOwnedBy(supabase, params.liveId, params.userId);

  const { error } = await supabase
    .from("seller_promos")
    .update({ is_active: false })
    .eq("id", params.couponId)
    .eq("live_id", params.liveId);

  if (error) {
    if (missingMigration(error)) throw new HttpError(503, MIGRATION_HINT);
    fail(error, "seller_promos");
  }
}

/**
 * Coupon visible par les spectateurs : le plus récent encore actif et non épuisé.
 * Ne renvoie QUE des champs publics (jamais l'identifiant vendeur).
 */
export async function getPublicLiveCoupon(
  supabase: ServiceClient,
  liveId: string,
): Promise<LiveCouponView | null> {
  const today = new Date().toISOString().slice(0, 10);

  const { data, error } = await supabase
    .from("seller_promos")
    .select("id, code, discount, min_order, max_uses, max_uses_per_buyer, is_active, end_date, expires_at")
    .eq("live_id", liveId)
    .eq("promo_type", "coupon")
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(5);

  if (error) {
    if (missingMigration(error)) return null;
    fail(error, "seller_promos");
  }

  const rows = ((data ?? []) as Row[]).filter((row) => {
    const end = row.end_date ? asString(row.end_date) : "";
    if (end && end < today) return false;

    // Expiration à l'heure près : un code épuisé en cours de direct disparaît.
    const expires = row.expires_at ? asString(row.expires_at) : "";
    if (expires && new Date(expires).getTime() <= Date.now()) return false;

    return true;
  });

  const counts = await countRedemptions(
    supabase,
    rows.map((row) => asString(row.id)).filter(Boolean),
  );

  for (const row of rows) {
    const coupon = mapCoupon(row, counts.get(asString(row.id)) ?? 0);
    if (coupon.remaining === null || coupon.remaining > 0) return coupon;
  }

  return null;
}
