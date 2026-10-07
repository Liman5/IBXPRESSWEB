/**
 * IBXpress – Chat : langue du lecteur et repérage du message à traduire (PUR).
 *
 * POURQUOI SANS APPEL RÉSEAU
 *   Proposer « Traduire » sur CHAQUE message serait du bruit, et détecter la langue
 *   par une IA à chaque message coûterait de l'argent pour rien. Ce module fait
 *   donc un repérage LOCAL, volontairement limité et HONNÊTE : s'il n'est pas
 *   certain, il ne propose rien (plutôt que de proposer au hasard).
 *
 * La traduction elle-même reste une action de la personne, à la demande, servie par
 * `/api/ai/translate` (jamais automatique : le coût reste maîtrisé).
 */

export type ChatLang = "fr" | "en";

export const CHAT_LANGUAGES: readonly { code: ChatLang; label: string }[] = [
  { code: "fr", label: "Français" },
  { code: "en", label: "English" },
];

/**
 * Mots très fréquents, distinctifs d'une langue.
 *
 * Aucun mot ne figure dans les deux listes : un mot ambigu (« on » en français,
 * « en » en anglais) est volontairement ÉCARTÉ, car il produirait de fausses
 * propositions.
 */
const FRENCH_WORDS = [
  "le", "la", "les", "un", "une", "des", "et", "vous", "pour", "comment", "est",
  "ce", "cette", "avec", "quoi", "quand", "pas", "mon", "votre", "merci", "prix",
  "disponible", "bonjour", "bonsoir", "salut", "taille", "couleur", "livraison",
  "je", "nous", "svp", "combien", "pouvez", "voudrais", "cherche", "besoin",
];

const ENGLISH_WORDS = [
  "the", "and", "you", "your", "for", "how", "are", "is", "this", "that", "with",
  "what", "when", "not", "my", "thanks", "thank", "please", "price", "available",
  "hello", "hi", "size", "color", "colour", "delivery", "do", "does", "want",
  "need", "i", "we", "they", "it", "to", "at", "of", "can", "will", "looking",
];

/** Accents français : indice fort, et impossible à confondre avec l'anglais. */
const FRENCH_ACCENTS = /[àâäçéèêëîïôöùûüÿœ]/;

/** Ramène toute valeur à une langue gérée (« fr » par défaut). */
export function normalizeLanguage(value: unknown): ChatLang {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  return raw.startsWith("en") ? "en" : "fr";
}

/**
 * Langue dominante perçue, ou `null` si ce n'est pas concluant.
 * `null` est une RÉPONSE UTILE : elle signifie « je ne propose rien ».
 */
export function detectLanguage(text: string): ChatLang | null {
  const clean = String(text ?? "").toLowerCase();
  if (clean.trim().length < 3) return null;

  const words = clean
    // Les liens, chiffres, emojis et symboles ne portent aucune langue.
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-zà-öø-ÿ\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((word) => word.length >= 2);

  if (words.length === 0) return null;

  let french = FRENCH_ACCENTS.test(clean) ? 1 : 0;
  let english = 0;

  for (const word of words) {
    if (FRENCH_WORDS.includes(word)) french += 1;
    else if (ENGLISH_WORDS.includes(word)) english += 1;
  }

  if (french === 0 && english === 0) return null;
  if (french === english) return null; // ambigu : on s'abstient
  return french > english ? "fr" : "en";
}

/**
 * Faut-il proposer « Traduire » sur ce message, pour cette personne ?
 *
 * On ne propose que si le message est assez long pour valoir une traduction ET que
 * sa langue perçue diffère de celle du lecteur. « ok », « merci », un prix, une
 * adresse : rien n'est proposé — c'est ce qui rend la mention discrète.
 */
export function shouldOfferTranslation(text: string, viewerLanguage: unknown): boolean {
  const body = String(text ?? "").trim();
  if (body.length < 12) return false;

  const detected = detectLanguage(body);
  if (detected === null) return false;

  return detected !== normalizeLanguage(viewerLanguage);
}

/** Libellé court de la langue (« FR », « EN ») pour les micro-mentions. */
export function languageBadge(value: unknown): string {
  return normalizeLanguage(value).toUpperCase();
}

/* ───────────────── Préférence de langue du lecteur (navigateur) ───────────────── */

const STORAGE_KEY = "ibx_chat_language";
const listeners = new Set<(language: ChatLang) => void>();

/** Langue choisie par la personne (une seule préférence pour tout le chat). */
export function readViewerLanguage(): ChatLang {
  if (typeof window === "undefined") return "fr";
  try {
    return normalizeLanguage(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return "fr";
  }
}

/** Enregistre la préférence et prévient les écrans ouverts. */
export function setViewerLanguage(value: unknown): ChatLang {
  const language = normalizeLanguage(value);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, language);
    } catch {
      /* stockage refusé : la préférence reste valable pour la session en cours */
    }
  }
  for (const listener of listeners) listener(language);
  return language;
}

export function subscribeViewerLanguage(listener: (language: ChatLang) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
