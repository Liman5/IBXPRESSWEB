/**
 * IBXpress – Nettoyage R2 : règles PURES (testables sans réseau ni base).
 *
 * Un fichier n'est supprimé que si TOUTES les conditions sont réunies :
 *   1. il se trouve dans le dossier produit géré par IBXpress
 *      (`products/{uuid}/images|videos/…`) ;
 *   2. il n'est référencé NULLE PART en base ;
 *   3. il est plus vieux que la durée minimale (24 h par défaut).
 *
 * Le mode par défaut est **simulation** : rien n'est supprimé tant que
 * l'exploitant n'a pas explicitement basculé `R2_ORPHAN_CLEANUP_MODE=apply`.
 */

export const R2_CLEANUP_MODES = ["dry-run", "apply"] as const;
export type R2CleanupMode = (typeof R2_CLEANUP_MODES)[number];

export const PRODUCT_OBJECT_PREFIX = "products/";
export const DEFAULT_ORPHAN_MIN_AGE_HOURS = 24;
export const MAX_ORPHAN_MIN_AGE_HOURS = 30 * 24; // 30 jours
export const DEFAULT_RATE_LIMIT_RETENTION_HOURS = 24;
export const MAX_RATE_LIMIT_RETENTION_HOURS = 30 * 24;

const PRODUCT_OBJECT_RE =
  /^products\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\/(images|videos)\/[A-Za-z0-9._-]+$/;

/** Le mode est-il explicitement « apply » ? Toute autre valeur = simulation. */
export function parseCleanupMode(value: unknown): R2CleanupMode {
  return String(value ?? "").trim().toLowerCase() === "apply" ? "apply" : "dry-run";
}

/** Durée minimale (heures) bornée : jamais moins d'1 h, jamais plus de 30 jours. */
export function clampOrphanMinAgeHours(value: unknown): number {
  const raw = Number(value);
  if (!Number.isFinite(raw)) return DEFAULT_ORPHAN_MIN_AGE_HOURS;
  return Math.min(Math.max(Math.trunc(raw), 1), MAX_ORPHAN_MIN_AGE_HOURS);
}

/** Rétention des compteurs de débit (heures), bornée de la même façon. */
export function clampRateLimitRetentionHours(value: unknown): number {
  const raw = Number(value);
  if (!Number.isFinite(raw)) return DEFAULT_RATE_LIMIT_RETENTION_HOURS;
  return Math.min(Math.max(Math.trunc(raw), 1), MAX_RATE_LIMIT_RETENTION_HOURS);
}

/** Date limite ISO : tout compteur plus ancien est expiré. */
export function rateLimitCutoffIso(nowMs: number, retentionHours: number): string {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const hours = clampRateLimitRetentionHours(retentionHours);
  return new Date(safeNow - hours * 60 * 60 * 1000).toISOString();
}

/** Clé d'objet dans le périmètre produit (images ou vidéos). */
export function isProductStorageKey(key: unknown): boolean {
  return typeof key === "string" && PRODUCT_OBJECT_RE.test(key);
}

/**
 * Convertit une URL publique R2 en clé d'objet (pour comparer avec les
 * références stockées dans `products.image_url`, `images`, `video_url`).
 * Retourne `null` si l'URL n'appartient pas au domaine public configuré.
 */
export function publicUrlToObjectKey(
  url: unknown,
  publicBaseUrl: string | null | undefined,
): string | null {
  if (typeof url !== "string" || !url) return null;
  const base = String(publicBaseUrl ?? "").trim().replace(/\/+$/, "");
  if (!base) return null;

  const withoutQuery = url.split("?")[0].split("#")[0];
  if (!withoutQuery.startsWith(`${base}/`)) return null;

  let key = withoutQuery.slice(base.length + 1);
  try {
    key = decodeURIComponent(key);
  } catch {
    return null;
  }

  if (!key || key.startsWith("/") || key.includes("..") || key.includes("\\")) return null;
  return key;
}

export interface OrphanCandidateInput {
  key: string;
  lastModified: Date | null;
  nowMs: number;
  minAgeMs: number;
  referenced: ReadonlySet<string>;
}

/**
 * Décision PURE : ce fichier peut-il être supprimé ?
 * Une date inconnue, une clé hors périmètre ou une référence en base → NON.
 */
export function isOrphanCandidate(input: OrphanCandidateInput): boolean {
  if (!isProductStorageKey(input.key)) return false;
  if (input.referenced.has(input.key)) return false;
  if (!(input.lastModified instanceof Date)) return false;

  const modifiedMs = input.lastModified.getTime();
  if (!Number.isFinite(modifiedMs) || !Number.isFinite(input.nowMs)) return false;

  const minAge = Number.isFinite(input.minAgeMs) && input.minAgeMs > 0 ? input.minAgeMs : 0;
  return input.nowMs - modifiedMs >= minAge;
}
