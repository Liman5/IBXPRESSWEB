/**
 * IBXpress – IBX AI : ANALYSE D'IMAGE PRODUIT (module PUR).
 *
 * Le modèle de vision renvoie un JSON ; ce module le NETTOIE et l'encadre :
 *   * seules les clés connues sont conservées ;
 *   * tout ce qui n'est pas visible sur la photo est refusé (marque, garantie,
 *     authenticité, certifications, origine) ;
 *   * le prix et le stock ne viennent JAMAIS de l'image : ils sont fournis par
 *     le vendeur ou demandés.
 */

import { extractJsonObject } from "./parsing";

export interface ProductVisionDraft {
  title: string;
  description: string;
  category: string | null;
  attributes: Array<{ name: string; value: string }>;
  /** Points que le vendeur doit confirmer lui-même. */
  toConfirm: string[];
  /** Informations indispensables encore manquantes. */
  missing: string[];
}

/** Consigne système : interdit explicitement d'inventer. */
export const VISION_SYSTEM_PROMPT = `Tu décris une photo de produit pour la place de marché IBXpress.
Règles absolues :
- Tu décris UNIQUEMENT ce qui est VISIBLE sur l'image.
- Tu n'inventes JAMAIS : marque, garantie, authenticité, certification, origine,
  matière non visible, dimensions, poids, prix, stock, quantité disponible.
- Si un élément est incertain, tu le listes dans "toConfirm".
- Tu réponds STRICTEMENT en JSON, sans texte autour, sans bloc de code.`;

export const VISION_USER_PROMPT = `Analyse la photo et réponds exactement dans ce format :
{"title":"titre commercial court (max 60 caractères)",
 "description":"description factuelle de 2 à 4 phrases, sans promesse",
 "category":"catégorie parmi : Mode, Électronique, Maison, Beauté, Alimentation, Sport, Enfant, Autre",
 "attributes":[{"name":"couleur","value":"..."},{"name":"matière visible","value":"..."}],
 "toConfirm":["ce que le vendeur doit vérifier"],
 "missing":["informations nécessaires mais invisibles"]}`;

const MAX_TITLE = 80;
const MAX_DESCRIPTION = 900;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * Transforme la réponse du modèle en brouillon utilisable, ou `null` si rien
 * d'exploitable n'est revenu (jamais de fiche inventée).
 */
export function parseProductVision(raw: string): ProductVisionDraft | null {
  const parsed = extractJsonObject(raw);
  if (!parsed) return null;

  const title = text(parsed.title, MAX_TITLE);
  const description = text(parsed.description, MAX_DESCRIPTION);
  if (title.length < 2) return null;

  const rawAttributes = Array.isArray(parsed.attributes) ? parsed.attributes : [];
  const attributes = rawAttributes
    .map((entry) => {
      const item = (entry ?? {}) as Record<string, unknown>;
      const name = text(item.name, 40);
      const value = text(item.value, 80);
      return name && value ? { name, value } : null;
    })
    .filter((entry): entry is { name: string; value: string } => entry !== null)
    .slice(0, 8);

  const toConfirm = (Array.isArray(parsed.toConfirm) ? parsed.toConfirm : [])
    .map((entry) => text(entry, 120))
    .filter(Boolean)
    .slice(0, 6);

  const declaredMissing = (Array.isArray(parsed.missing) ? parsed.missing : [])
    .map((entry) => text(entry, 120))
    .filter(Boolean)
    .slice(0, 6);

  /* Le prix et le stock sont TOUJOURS à fournir par le vendeur. */
  const missing = [...new Set([...declaredMissing, "prix de vente", "stock disponible"])];

  return {
    title,
    description,
    category: text(parsed.category, 40) || null,
    attributes,
    toConfirm,
    missing,
  };
}

/** Types de fichiers acceptés pour l'analyse (aucun autre). */
export const VISION_ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp"] as const;

/** Taille maximale du contenu base64 (≈ 4 Mo binaires, comme l'IA existante). */
export const VISION_MAX_BASE64 = 5_600_000;

/** Taille minimale plausible d'une image réelle (quelques dizaines d'octets). */
export const VISION_MIN_BASE64 = 24;

export function isVisionMime(value: unknown): value is (typeof VISION_ALLOWED_MIME)[number] {
  return typeof value === "string" && (VISION_ALLOWED_MIME as readonly string[]).includes(value);
}

/**
 * Détecte le format RÉEL à partir des octets (signature binaire), sans jamais se
 * fier au type déclaré par le navigateur — qui peut mentir.
 */
export function detectImageFormat(dataBase64: string): "jpeg" | "png" | "webp" | null {
  if (typeof dataBase64 !== "string" || dataBase64.length < VISION_MIN_BASE64) return null;

  let head: Buffer;
  try {
    head = Buffer.from(dataBase64.slice(0, 24), "base64");
  } catch {
    return null;
  }
  if (head.length < 12) return null;

  /* PNG : 89 50 4E 47 0D 0A 1A 0A */
  if (
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47 &&
    head[4] === 0x0d &&
    head[5] === 0x0a &&
    head[6] === 0x1a &&
    head[7] === 0x0a
  ) {
    return "png";
  }

  /* JPEG : FF D8 FF */
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpeg";

  /* WebP : « RIFF » .... « WEBP » */
  if (
    head.toString("ascii", 0, 4) === "RIFF" &&
    head.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }

  return null;
}

/**
 * Le type déclaré correspond-il au contenu RÉEL ? Un fichier renommé ou un
 * contenu arbitraire est refusé.
 */
export function isRealImageOfMime(dataBase64: string, mimeType: unknown): boolean {
  if (!isVisionMime(mimeType)) return false;
  const detected = detectImageFormat(dataBase64);
  if (!detected) return false;
  return `image/${detected}` === mimeType;
}
