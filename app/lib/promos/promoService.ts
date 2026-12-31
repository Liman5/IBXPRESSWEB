/**
 * IBXpress – Codes promo (boutique du vendeur).
 *
 * RÈGLE : la remise n'est JAMAIS calculée par le client. Ce module fournit :
 *  - les règles PURES de recevabilité d'un code (existe, actif, non expiré,
 *    montant minimum, produits concernés) → `evaluatePromoCoupon` ;
 *  - la lecture du code en base → `findPromoCouponByCode` ;
 *  - le sous-total ÉLIGIBLE du panier → `computeEligibleSubtotal`.
 *
 * ⚠️ L'application DÉFINITIVE de la remise se fait dans la transaction de la
 * commande (`public.create_order`, migration 47). Ce module sert à l'aperçu
 * affiché dans le panier, avec exactement les mêmes règles des deux côtés.
 */

import type { ServiceClient } from "../delivery/missionService";

export const PROMO_CODE_MAX_LENGTH = 32;

/** Un code promo : lettres/chiffres, `-` et `_`, au moins 2 caractères. */
const PROMO_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{1,31}$/;

export const PROMO_REJECTION_REASONS = {
  CODE_MISSING: "code_missing",
  CODE_INVALID: "code_invalid",
  CODE_EXPIRED: "code_expired",
  MIN_ORDER_NOT_REACHED: "min_order_not_reached",
} as const;

export type PromoRejectionReason =
  (typeof PROMO_REJECTION_REASONS)[keyof typeof PROMO_REJECTION_REASONS];

/** Libellés affichables, alignés sur ceux de la fonction SQL. */
export const PROMO_REJECTION_LABELS: Record<PromoRejectionReason, string> = {
  code_missing: "Saisissez un code promo.",
  code_invalid: "Ce code promo n'existe pas ou n'est plus actif.",
  code_expired: "Ce code promo a expiré.",
  min_order_not_reached:
    "Le montant minimum de cette promotion n'est pas atteint.",
};

export interface PromoCoupon {
  stack?: boolean;
  wholeAmount?: boolean;
  fixed?:number;cap?:number;
  id: string;
  sellerId: string;
  code: string;
  label: string;
  /** Pourcentage de remise (0–100). */
  discountPercent: number;
  /** Montant minimum d'achat exigé (0 = aucun). */
  minOrder: number;
  /** Produits ciblés (vide = tous les produits du vendeur). */
  productIds: string[];
  /** Dernier jour de validité (`YYYY-MM-DD`), `null` = sans limite. */
  endDate: string | null;
}

export interface PromoCouponLine {
  productId: string;
  quantity: number;
}

export type PromoEvaluation =
  | { ok: true; discountAmount: number }
  | { ok: false; reason: PromoRejectionReason; message: string };

function asNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

/** Normalise un code saisi : majuscules, sans espaces superflus. */
export function normalizePromoCode(raw: unknown): string | null {
  const text = asText(raw);
  if (!text) return null;
  return text.toUpperCase().replace(/\s+/g, "").slice(0, PROMO_CODE_MAX_LENGTH);
}

/** Un code au format attendu (évite d'interroger la base pour rien). */
export function isValidPromoCodeFormat(code: string): boolean {
  return PROMO_CODE_RE.test(code);
}

/** Ligne `seller_promos` → coupon exploitable (`null` si ce n'est pas un coupon). */
export function mapPromoCouponRow(
  row: Record<string, unknown>,
): PromoCoupon | null {
  if (String(row.promo_type ?? "") !== "coupon") return null;

  const code = normalizePromoCode(row.code);
  if (!code) return null;

  const productIds = Array.isArray(row.product_ids)
    ? row.product_ids.map((id) => String(id)).filter(Boolean)
    : [];

  return {
    id: String(row.id),
    sellerId: String(row.seller_id),
    code,
    label: asText(row.label) ?? code,
    ...(row.fixed?{fixed:Number(row.fixed)}:{}),...(row.cap?{cap:Number(row.cap)}:{}),
    discountPercent: Math.min(100, Math.max(0, asNumber(row.discount))),
    minOrder: Math.max(0, asNumber(row.min_order)),
    productIds,
    endDate: asText(row.end_date)?.slice(0, 10) ?? null,
  };
}

/**
 * Règles de recevabilité d'un coupon, calcul PUR (couvert par tests).
 * `eligibleSubtotal` est le sous-total des articles réellement concernés.
 */
export function evaluatePromoCoupon(params: {
  promo: PromoCoupon | null;
  eligibleSubtotal: number;
  /** Date du jour (`YYYY-MM-DD`) ; injectable pour les tests. */
  today?: string;
}): PromoEvaluation {
  const { promo } = params;
  if (!promo) {
    return {
      ok: false,
      reason: PROMO_REJECTION_REASONS.CODE_INVALID,
      message: PROMO_REJECTION_LABELS.code_invalid,
    };
  }

  const today = params.today ?? new Date().toISOString().slice(0, 10);
  if (promo.endDate && promo.endDate < today) {
    return {
      ok: false,
      reason: PROMO_REJECTION_REASONS.CODE_EXPIRED,
      message: `${PROMO_REJECTION_LABELS.code_expired} (fin le ${promo.endDate}).`,
    };
  }

  const eligible = Math.max(0, params.eligibleSubtotal);
  if (eligible <= 0) {
    return {
      ok: false,
      reason: PROMO_REJECTION_REASONS.CODE_INVALID,
      message: "Ce code promo ne s'applique à aucun article de votre panier.",
    };
  }

  if (eligible < promo.minOrder) {
    return {
      ok: false,
      reason: PROMO_REJECTION_REASONS.MIN_ORDER_NOT_REACHED,
      message: `${PROMO_REJECTION_LABELS.min_order_not_reached} (minimum ${promo.minOrder}).`,
    };
  }

  // Arrondi monétaire identique à celui de la fonction SQL.
  const discountAmount =
    Math.min(eligible,promo.cap??Infinity,promo.fixed??(Math.round(eligible * promo.discountPercent)/100));
  if((promo.fixed||promo.cap)&&discountAmount>=eligible)return {ok:false,reason:PROMO_REJECTION_REASONS.CODE_INVALID,message:"Le montant éligible doit dépasser la remise."};
  if (promo.wholeAmount && !Number.isSafeInteger(discountAmount))
    return {
      ok: false,
      reason: PROMO_REJECTION_REASONS.CODE_INVALID,
      message:
        "Ce code donnerait une remise avec une fraction de FCFA. Modifiez les quantités ou choisissez un autre code.",
    };
  return { ok: true, discountAmount };
}

/**
 * Code promo réellement actif en base (comparaison insensible à la casse).
 * Aucun accès au code d'un autre vendeur n'est possible : la recherche porte sur
 * le code lui-même, jamais sur un identifiant fourni par le client.
 */
export async function findPromoCouponByCode(
  supabase: ServiceClient,
  rawCode: unknown,
  actor?: string,
): Promise<PromoCoupon | null> {
  const code = normalizePromoCode(rawCode);
  if (!code || !isValidPromoCodeFormat(code)) return null;

  const { data, error } = await supabase
    .from("seller_promos")
    .select("*")
    .eq("is_active", true)
    .eq("promo_type", "coupon")
    .ilike("code", code.replaceAll("_", "\\_"))
    .order("updated_at", { ascending: false })
    .limit(1);

  if (error || !data || data.length === 0) return null;
  const row = data[0] as Record<string, any>;
  if (
    String(row.code).toUpperCase() !== code ||
    (row.start_on && row.start_on > new Date().toISOString().slice(0, 10)) ||
    (row.expires_at && Date.parse(row.expires_at) <= Date.now()) ||
    (row.visibility === "targeted" && (!actor || !row.targets?.includes(actor)))
  )
    return null;
  if (row.phase === "published") {
    const shop = await supabase
      .from("seller_profiles")
      .select("id")
      .eq("id", row.seller_id)
      .eq("application_status", "approved")
      .eq("is_banned", false)
      .maybeSingle();
    if (shop.error || !shop.data) return null;
  }
  if (row.phase && (row.max_uses != null || actor)) {
    const count = async (buyer?: string) => {
      let q = supabase
        .from("live_coupon_redemptions")
        .select("id", { count: "exact", head: true })
        .eq("promo_id", row.id);
      if (buyer) q = q.eq("buyer_id", buyer);
      const r = await q;
      return r.error || r.count == null ? Infinity : r.count;
    };
    if (
      (row.max_uses != null && (await count()) >= row.max_uses) ||
      (actor && (await count(actor)) >= (row.max_uses_per_buyer ?? 1))
    )
      return null;
  }
  const mapped = mapPromoCouponRow(row);
  if (mapped && row.stack === false) mapped.stack = false;
  if (mapped && row.phase === "published") mapped.wholeAmount = true;
  return mapped;
}

/**
 * Sous-total des articles du panier réellement concernés par le coupon :
 * ceux du vendeur, et—si le code cible des produits précis—uniquement ceux-là.
 * Les prix sont relus en base : aucun montant client n'est utilisé.
 */
export async function computeEligibleSubtotal(
  supabase: ServiceClient,
  promo: PromoCoupon,
  items: PromoCouponLine[],
): Promise<number> {
  const productIds = [
    ...new Set(items.map((item) => String(item.productId)).filter(Boolean)),
  ];
  if (productIds.length === 0) return 0;

  const { data, error } = await supabase
    .from("products")
    .select("id, seller_id, price, old_price, is_active")
    .in("id", productIds);

  if (error || !data) return 0;

  const targeted =
    promo.productIds.length > 0 ? new Set(promo.productIds) : null;
  let subtotal = 0;

  for (const item of items) {
    const row = (data as Array<Record<string, unknown>>).find(
      (product) => String(product.id) === String(item.productId),
    );
    if (!row) continue;
    if (String(row.seller_id) !== promo.sellerId) continue;
    if (row.is_active === false) continue;
    if (targeted && !targeted.has(String(row.id))) continue;

    if (promo.stack === false && Number(row.old_price) > Number(row.price))
      return 0;
    const quantity = Number(item.quantity);
    const price = Number(row.price);
    if (!Number.isFinite(quantity) || !Number.isFinite(price)) continue;
    if (quantity <= 0) continue;

    subtotal += price * quantity;
  }

  return Math.round(subtotal * 100) / 100;
}
