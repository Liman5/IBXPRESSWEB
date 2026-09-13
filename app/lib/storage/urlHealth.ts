/**
 * IBXpress – Stockage : analyse d'une URL stockée en base.
 *
 * Module PUR (aucun accès réseau) : sert à détecter une valeur dangereuse avant
 * de l'afficher. Une URL SIGNÉE expire, une URL pointant vers le point d'accès S3
 * exige une signature : dans les deux cas, l'image cesse de s'afficher après
 * quelques minutes — c'est exactement le symptôme observé côté profil.
 */

export type StoredUrlKind =
  | "public_permanent"
  | "signed"
  | "s3_endpoint"
  | "external"
  | "invalid";

export interface StoredUrlAnalysis {
  kind: StoredUrlKind;
  /** Clé d'objet déduite du chemin (utile pour recalculer l'URL publique). */
  objectKey: string | null;
  /** Date d'expiration si la signature en contient une. */
  expiresAt: string | null;
  reason: string;
}

const S3_HOST_RE = /\.r2\.cloudflarestorage\.com$/i;
const SIGNATURE_RE = /[?&](x-amz-signature|x-amz-credential|x-amz-date|signature|token)=/i;
const EXPIRES_RE = /[?&]x-amz-expires=(\d+)/i;
const DATE_RE = /[?&]x-amz-date=(\d{8}T\d{6}Z)/i;

/** Retire les paramètres pour ne comparer que le chemin. */
export function stripQuery(url: string): string {
  return url.split("#")[0].split("?")[0];
}

export function analyzeStoredUrl(value: unknown): StoredUrlAnalysis {
  if (typeof value !== "string" || value.trim().length === 0) {
    return { kind: "invalid", objectKey: null, expiresAt: null, reason: "URL absente." };
  }

  const url = value.trim();
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { kind: "invalid", objectKey: null, expiresAt: null, reason: "URL illisible." };
  }

  const hasSignature = SIGNATURE_RE.test(url) || url.includes("X-Amz-Signature");
  const objectKey = decodeURIComponent(parsed.pathname.replace(/^\/+/, "")) || null;

  if (hasSignature) {
    let expiresAt: string | null = null;
    const expiresMatch = url.match(EXPIRES_RE);
    const dateMatch = url.match(DATE_RE);
    if (expiresMatch && dateMatch) {
      const date = dateMatch[1];
      const iso = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${date.slice(
        9,
        11,
      )}:${date.slice(11, 13)}:${date.slice(13, 15)}Z`;
      const base = Date.parse(iso);
      if (Number.isFinite(base)) {
        expiresAt = new Date(base + Number(expiresMatch[1]) * 1000).toISOString();
      }
    }
    return {
      kind: "signed",
      objectKey,
      expiresAt,
      reason: "URL signée : elle expire et l'image disparaîtra.",
    };
  }

  if (S3_HOST_RE.test(parsed.hostname)) {
    return {
      kind: "s3_endpoint",
      objectKey,
      expiresAt: null,
      reason: "Point d'accès S3 : non public sans signature.",
    };
  }

  return {
    kind: "public_permanent",
    objectKey,
    expiresAt: null,
    reason: "URL permanente exploitable pour l'affichage.",
  };
}
