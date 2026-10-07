/**
 * IBXpress – IBX AI Core : garde-fous de sortie (PUR, testable).
 *
 * REGLE DE CONFIANCE
 *   L'IA ne remplit JAMAIS un champ qu'elle ignore. Un champ absent devient
 *   « Information non fournie » — jamais une valeur plausible mais fausse
 *   (« Garantie : 12 mois » alors que rien ne le dit). Un acheteur qui decouvre
 *   une information inventee ne pardonne pas, et il a raison.
 *
 * Ce module ne genere rien : il NETTOIE et borne ce qui revient d'un modele, et
 * il fournit les briques dont les agents (fiches produit, recherche) se serviront
 * sans reecrire chacun sa propre regle.
 */

import { AI_LIMITS, AI_MISSING_INFO } from "./constants";

/** Valeur affichee pour un champ que l'IA ne connait PAS. */
export const MISSING_INFO = AI_MISSING_INFO;

/** Valeur exploitable d'un champ, ou « Information non fournie ». */
export function fieldOrMissing(value: unknown): string {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : MISSING_INFO;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "oui" : "non";
  return MISSING_INFO;
}

/** Valeur exploitable d'un champ, ou `null` quand elle est absente (champ optionnel). */
export function optionalField(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

export interface GuardedFields {
  /** Uniquement les cles attendues, chacune remplie ou « Information non fournie ». */
  fields: Record<string, string>;
  /** Cles proposees par le modele mais NON attendues : elles sont ignorees. */
  dropped: string[];
}

/**
 * Projette la reponse d'un modele sur une liste de champs CONNUS.
 *
 * Un champ inconnu n'est jamais accepte : on ne laisse pas un modele ajouter des
 * attributs a une fiche produit. Le tri est explicite pour que le vendeur voie
 * exactement ce qui a ete retenu et ce qui a ete ecarte.
 */
export function fieldsWithMissingInfo(
  raw: Record<string, unknown> | null | undefined,
  keys: readonly string[],
): GuardedFields {
  const source = raw ?? {};
  const fields: Record<string, string> = {};
  for (const key of keys) {
    fields[key] = fieldOrMissing(source[key]);
  }
  const dropped = Object.keys(source).filter((key) => !keys.includes(key));
  return { fields, dropped };
}

/**
 * Texte brut renvoye par un modele : nettoye et borne, ou `null` s'il est vide.
 * Les caracteres de controle sont retires : ils n'ont rien a faire dans un
 * message affiche a un utilisateur.
 */
export function sanitizeModelText(
  raw: unknown,
  maxChars: number = AI_LIMITS.MAX_TEXT_CHARS,
): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim();
  if (cleaned.length === 0) return null;
  return cleaned.length > maxChars ? cleaned.slice(0, maxChars) : cleaned;
}

export interface JsonParseResult {
  ok: boolean;
  value: Record<string, unknown> | null;
  reason: string;
}

/**
 * Lit un objet JSON renvoye par un modele.
 *
 * Les modeles encadrent souvent leur JSON de balises Markdown : on les retire.
 * Un JSON invalide n'est JAMAIS « repare » en silence — il est refuse avec un
 * motif, car deviner le contenu reviendrait a inventer les donnees de la fiche.
 */
export function parseJsonObject(raw: unknown): JsonParseResult {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return { ok: false, value: null, reason: "Aucune réponse exploitable du modèle." };
  }

  const withoutFences = raw
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/, "")
    .trim();

  const first = withoutFences.indexOf("{");
  const last = withoutFences.lastIndexOf("}");
  if (first === -1 || last === -1 || last <= first) {
    return { ok: false, value: null, reason: "Le modèle n'a pas renvoyé d'objet JSON." };
  }

  try {
    const parsed: unknown = JSON.parse(withoutFences.slice(first, last + 1));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ok: false, value: null, reason: "Le JSON renvoyé n'est pas un objet." };
    }
    return { ok: true, value: parsed as Record<string, unknown>, reason: "" };
  } catch {
    return { ok: false, value: null, reason: "JSON illisible renvoyé par le modèle." };
  }
}

/** Forme comparable d'un texte : espaces normalises, minuscules, sans accents. */
export function normalizeForCompare(text: string): string {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Le « texte traduit » est-il identique a l'original ?
 *
 * Sert a le DIRE a l'utilisateur (« déjà dans cette langue ») plutot qu'a
 * afficher une traduction identique en laissant croire qu'un travail a ete fait.
 */
export function isIdenticalToSource(original: string, translated: string): boolean {
  const a = normalizeForCompare(original);
  const b = normalizeForCompare(translated);
  if (a.length === 0 || b.length === 0) return false;
  return a === b;
}
