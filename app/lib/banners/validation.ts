/**
 * IBXpress – Régie publicitaire : validation d'une campagne (fonction pure).
 *
 * Le serveur est le SEUL à décider : cette validation permet d'afficher une
 * erreur immédiate dans l'interface ET d'être rejouée côté API. Une campagne ne
 * part jamais si l'image, le format, la durée ou la cible ne sont pas corrects.
 */

import { BANNER_CTAS, BANNER_DEFAULTS, BANNER_OBJECTIVES } from "./constants";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const HTTP_RE = /^https?:\/\/[^\s]+$/i;

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed.slice(0, max);
}

export interface PlacementOption {
  code: string;
  label?: string;
  width?: number;
  height?: number;
}

/**
 * Remise RÉELLE d'un produit, en pourcentage entier (0 = aucune remise).
 *
 * Un seul endroit décide de ce qui s'affiche sur une bannière : les DEUX prix
 * enregistrés. Un prix barré absent ou inférieur au prix ne produit donc jamais
 * de « remise » — aucune promotion publicitaire inventée.
 */
export function productDiscountPercent(price: unknown, originalPrice: unknown): number {
  const current = Number(price);
  const original = Number(originalPrice);
  if (!Number.isFinite(current) || !Number.isFinite(original)) return 0;
  if (original <= 0 || original <= current) return 0;
  return Math.round((1 - current / original) * 100);
}

/** Un texte contient-il un pourcentage (donc une remise affichée) ? */
export function mentionsPercent(value: string | null | undefined): boolean {
  return typeof value === "string" && /\d\s*%/.test(value);
}

/**
 * Pastille de la bannière : AUTORITÉ AU SERVEUR.
 *
 *   * une remise réelle existe → la pastille devient « -X % », calculée sur les
 *     prix du produit. Le vendeur ne peut pas annoncer une remise plus forte ;
 *   * aucune remise réelle → la pastille du vendeur est conservée SEULEMENT si
 *     elle n'annonce aucun pourcentage. Un « -20 % » sans prix barré réel est
 *     refusé : c'est exactement ce qui rend une promotion mensongère.
 */
export function resolveCampaignBadge(
  badge: unknown,
  discountPercent: number,
): string | null {
  const requested = text(badge, 20);

  if (discountPercent > 0) return `-${discountPercent} %`;
  if (requested && mentionsPercent(requested)) return null;
  return requested;
}


export interface ValidationSettings {
  max_days?: number;
  maxDays?: number;
  allow_future_booking?: boolean;
  allowFutureBooking?: boolean;
  /**
   * Une bannière de la MAISON (créée par IBXpress) n'a pas toujours de lien :
   * elle peut annoncer une opération sans adresse de destination. Dans ce cas
   * une cible manquante n'est pas une erreur.
   */
  allowMissingTarget?: boolean;
}

export interface CampaignInputValue {
  placementCode: string;
  days: number;
  startsAt: string;
  endsAt: string;
  title: string;
  subtitle: string | null;
  badge: string | null;
  objective: string;
  productId: string | null;
  shopId: string | null;
  targetUrl: string | null;
  ctaType: string;
  imageUrl: string;
  imageOriginalUrl: string | null;
  imageKey: string | null;
  isDynamic: boolean;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  value: CampaignInputValue | null;
}

export interface CampaignWindow {
  startsAt: string;
  endsAt: string;
  days: number;
}

/** Bornes de la fenêtre de diffusion : début (par défaut : maintenant) + durée. */
export function campaignWindow(
  startsAt: string | Date | null | undefined,
  days: number,
  now: Date = new Date(),
): CampaignWindow {
  const duration = Math.max(1, Math.trunc(Number(days) || 1));

  let requested: Date;
  if (!startsAt) requested = new Date(now);
  else if (startsAt instanceof Date) requested = new Date(startsAt.getTime());
  else requested = new Date(startsAt);

  const valid = Number.isNaN(requested.getTime()) ? new Date(now) : requested;

  // Un début dans le passé est ramené à l'instant présent : on ne diffuse pas
  // rétroactivement, et on n'offre pas de jours gratuits.
  const effectiveStart = valid.getTime() < now.getTime() ? new Date(now) : valid;
  const ends = new Date(effectiveStart.getTime() + duration * 24 * 3600 * 1000);

  return { startsAt: effectiveStart.toISOString(), endsAt: ends.toISOString(), days: duration };
}

/**
 * Valide la création d'une campagne.
 *   payload    : ce que le vendeur a saisi
 *   placements : les emplacements connus (code + dimensions)
 *   settings   : les réglages, dans la limite desquels on valide la durée
 */
export function validateBannerCampaignInput(
  payload: unknown,
  { placements = [], settings = null }: { placements?: PlacementOption[]; settings?: ValidationSettings | null } = {},
): ValidationResult {
  const errors: string[] = [];
  const body = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;

  const maxDays =
    Number(settings?.max_days ?? settings?.maxDays ?? BANNER_DEFAULTS.maxDays) || BANNER_DEFAULTS.maxDays;

  const placementCode = text(body.placementCode, 40);
  const placement = placements.find((entry) => entry.code === placementCode);
  if (!placementCode) errors.push("Choisissez un emplacement.");
  else if (!placement) errors.push("Cet emplacement n'existe pas.");

  const days = Math.trunc(Number(body.days));
  if (!Number.isFinite(days) || days < 1) errors.push("Choisissez une durée.");
  else if (days > maxDays) errors.push(`La durée maximum est de ${maxDays} jours.`);

  const title = text(body.title, 120);
  if (!title || title.length < 3) errors.push("Un titre de 3 caractères minimum est requis.");

  const subtitle = text(body.subtitle, 200);
  const badge = text(body.badge, 20);

  const objective = (BANNER_OBJECTIVES as readonly string[]).includes(String(body.objective))
    ? String(body.objective)
    : "url";
  const productId = text(body.productId, 40);
  const shopId = text(body.shopId, 40);
  const targetUrl = text(body.targetUrl, 500);

  // Une bannière de la maison peut n'avoir AUCUNE cible : on n'exige donc pas
  // d'adresse (ni de produit, ni de boutique) quand `allowMissingTarget` est vrai.
  const allowMissingTarget = settings?.allowMissingTarget === true;

  if (!allowMissingTarget && objective === "product" && !UUID_RE.test(productId ?? "")) {
    errors.push("Sélectionnez le produit à promouvoir.");
  }
  if (!allowMissingTarget && objective === "shop" && !UUID_RE.test(shopId ?? "")) {
    errors.push("Sélectionnez la boutique à promouvoir.");
  }
  if (!allowMissingTarget && objective === "url" && !HTTP_RE.test(targetUrl ?? "")) {
    errors.push("Indiquez une adresse complète commençant par http:// ou https://.");
  }

  const ctaType = (BANNER_CTAS as readonly string[]).includes(String(body.ctaType))
    ? String(body.ctaType)
    : "discover";

  const imageUrl = text(body.imageUrl, 1000);
  if (!imageUrl) errors.push("Une image de bannière est requise.");

  const imageOriginalUrl = text(body.imageOriginalUrl, 1000);
  const imageKey = text(body.imageKey, 300);

  // La programmation respecte le réglage « réservation future ».
  const allowFuture =
    settings?.allow_future_booking ?? settings?.allowFutureBooking ?? BANNER_DEFAULTS.allowFutureBooking;

  let startsAt = text(body.startsAt, 40);
  if (startsAt) {
    const parsed = new Date(startsAt);
    if (Number.isNaN(parsed.getTime())) {
      errors.push("La date de début est invalide.");
      startsAt = null;
    } else if (!allowFuture && parsed.getTime() > Date.now() + 60_000) {
      errors.push("La programmation à l'avance est désactivée pour le moment.");
    }
  }

  if (errors.length > 0) return { ok: false, errors, value: null };

  const window = campaignWindow(startsAt, days);

  return {
    ok: true,
    errors: [],
    value: {
      placementCode: placementCode as string,
      days: window.days,
      startsAt: window.startsAt,
      endsAt: window.endsAt,
      title: title as string,
      subtitle,
      badge,
      objective,
      productId: objective === "product" ? productId : null,
      shopId: objective === "shop" ? shopId : null,
      targetUrl: objective === "url" ? targetUrl : null,
      ctaType,
      imageUrl: imageUrl as string,
      imageOriginalUrl,
      imageKey,
      // Une campagne sur produit est DYNAMIQUE : elle suit le prix du produit.
      isDynamic: objective === "product",
    },
  };
}
