/**
 * IBXpress – Résolution des bandeaux à afficher sur un produit.
 *
 * Fonction PURE (aucun accès réseau) : elle est utilisée par le serveur pour
 * l'API publique, par la vitrine web et par l'application mobile, afin que les
 * trois affichent exactement les mêmes bandeaux.
 *
 * Règles :
 *   * un bandeau AUTOMATIQUE s'affiche si sa condition est vraie (promotion
 *     active, livraison offerte, stock faible, nouveauté) — le vendeur n'a rien
 *     à faire ;
 *   * le vendeur peut DÉSACTIVER n'importe quel bandeau, ou le PERSONNALISER
 *     (texte, emoji, animation) ;
 *   * un bandeau manuel ne s'affiche que si le vendeur l'a activé, pour tous ses
 *     produits ou pour un produit précis ;
 *   * au maximum `MAX_BADGES` bandeaux sont retenus, par ordre de priorité.
 */

import {
  BADGE_PRESETS,
  LOW_STOCK_THRESHOLD,
  NEW_PRODUCT_DAYS,
  findBadgePreset,
  type BadgeAnimation,
} from "./catalog";

export const MAX_BADGES = 3;

export interface BadgeSetting {
  presetId: string;
  /** "all" = tous les produits du vendeur, "product" = un produit précis. */
  scope: "all" | "product";
  productId: string | null;
  customText: string | null;
  /** null = emoji par défaut ; "" = aucun emoji ; sinon emoji choisi. */
  emoji: string | null;
  animation: BadgeAnimation | null;
  enabled: boolean;
}

export interface BadgeProductInput {
  id: string;
  stock?: number | null;
  freeShipping?: boolean | null;
  createdAt?: string | null;
  isActive?: boolean | null;
}

export interface BadgePromoInput {
  /** Remise en pourcentage, si une promotion s'applique au produit. */
  discount?: number | null;
  /** Date de fin (ISO) : permet le compte à rebours. */
  endDate?: string | null;
}

export interface ResolvedBadge {
  presetId: string;
  text: string;
  emoji: string;
  icon: string;
  colorClass: string;
  hex: string;
  animation: BadgeAnimation;
  priority: number;
  /** true lorsque le bandeau vient d'une règle automatique (non choisi). */
  automatic: boolean;
}

function conditionsMet(
  preset: (typeof BADGE_PRESETS)[number],
  product: BadgeProductInput,
  promo: BadgePromoInput | null,
  now: Date,
): boolean {
  switch (preset.auto) {
    case "active_promo":
      return Boolean(promo && typeof promo.discount === "number" && promo.discount > 0);
    case "free_shipping":
      return product.freeShipping === true;
    case "low_stock": {
      const stock = Number(product.stock ?? 0);
      return stock > 0 && stock <= LOW_STOCK_THRESHOLD;
    }
    case "out_of_stock":
      return Number(product.stock ?? 0) <= 0;
    case "new_product": {
      if (!product.createdAt) return false;
      const created = new Date(product.createdAt);
      if (Number.isNaN(created.getTime())) return false;
      const days = (now.getTime() - created.getTime()) / 86_400_000;
      return days >= 0 && days <= NEW_PRODUCT_DAYS;
    }
    default:
      return false;
  }
}

function buildText(
  template: string,
  product: BadgeProductInput,
  promo: BadgePromoInput | null,
): string {
  const stock = Number(product.stock ?? 0);
  return template
    .replace(/\{n\}/g, String(stock))
    .replace(/\{discount\}/g, promo?.discount ? String(Math.round(promo.discount)) : "");
}

/**
 * Calcule les bandeaux visibles pour un produit.
 *
 * @param settings Réglages du vendeur (peut être vide : seuls les automatiques
 *                 s'affichent alors).
 */
export function resolveProductBadges({
  product,
  promo = null,
  settings = [],
  now = new Date(),
}: {
  product: BadgeProductInput;
  promo?: BadgePromoInput | null;
  settings?: BadgeSetting[];
  now?: Date;
}): ResolvedBadge[] {
  const resolved: ResolvedBadge[] = [];

  for (const preset of BADGE_PRESETS) {
    // A product override belongs to its target only. Other products use the seller default.
    const own = settings.find(s=>s.presetId===preset.id && s.scope==="product" && s.productId===product.id)
      ?? settings.find(s=>s.presetId===preset.id && s.scope==="all") ?? null;

    // Un bandeau désactivé reste désactivé, même s'il est automatique.
    if (own && own.enabled === false) continue;

    let applies = false;
    let automatic = false;

    if (own && own.enabled) {
      const targetsProduct =
        own.scope === "all" || (own.scope === "product" && own.productId === product.id);

      if (targetsProduct) {
        applies = true;
        automatic = preset.auto !== null;
      } else if (preset.auto !== null && conditionsMet(preset, product, promo, now)) {
        // Ciblé sur un autre produit, mais la règle automatique s'applique ici.
        applies = true;
        automatic = true;
      }
    } else if (preset.auto !== null && conditionsMet(preset, product, promo, now)) {
      applies = true;
      automatic = true;
    }

    if (!applies) continue;

    // Le compte à rebours n'a de sens que si la promotion a une date de fin.
    if (preset.id === "limited_time" && !promo?.endDate) continue;

    const emoji = own?.emoji === null || own?.emoji === undefined ? preset.emoji : own.emoji;

    resolved.push({
      presetId: preset.id,
      text: buildText(own?.customText?.trim() || preset.defaultText, product, promo),
      emoji,
      icon: preset.icon,
      colorClass: preset.colorClass,
      hex: preset.hex,
      animation: own?.animation ?? preset.animation,
      priority: preset.priority,
      automatic,
    });
  }

  return resolved.sort((a, b) => a.priority - b.priority).slice(0, MAX_BADGES);
}

/** Valide et normalise un réglage reçu de l'interface vendeur. */
export function normalizeBadgeSetting(input: unknown): BadgeSetting | null {
  if (typeof input !== "object" || input === null) return null;
  const row = input as Record<string, unknown>;

  const preset = findBadgePreset(row.presetId);
  if (!preset) return null;

  const scope = row.scope === "product" ? "product" : "all";
  const productId =
    typeof row.productId === "string" && row.productId.length > 0 ? row.productId : null;

  // Un ciblage « produit » sans identifiant retombe sur « tous les produits ».
  const effectiveScope = scope === "product" && !productId ? "all" : scope;

  const rawText = typeof row.customText === "string" ? row.customText.trim() : "";
  const emoji = typeof row.emoji === "string" ? row.emoji.slice(0, 4) : null;

  const animation =
    typeof row.animation === "string" &&
    ["none", "pulse", "shine", "bounce", "countdown"].includes(row.animation)
      ? (row.animation as BadgeAnimation)
      : null;

  return {
    presetId: preset.id,
    scope: effectiveScope,
    productId: effectiveScope === "product" ? productId : null,
    customText: rawText.length > 0 ? rawText.slice(0, 40) : null,
    emoji,
    animation,
    enabled: row.enabled !== false,
  };
}
