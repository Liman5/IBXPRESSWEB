/**
 * IBXpress – IBX AI Core : constantes partagees (SERVEUR uniquement).
 *
 * Ce module ne parle a personne : il nomme les choses. Toute la plateforme
 * (routeur, garde-fous, monitoring, agents a venir) s'appuie sur CES noms, ce qui
 * permet d'ajouter ou de remplacer un fournisseur sans toucher aux agents.
 *
 * REGLE DE FOND : rien ici ne contient de cle d'API ni de prix. Une cle vit dans
 * l'environnement du serveur, un prix vit dans la table `ai_provider_prices`.
 */

/* ───────────────────────────── Fournisseurs ──────────────────────────────── */

export const AI_PROVIDERS = {
  DEEPSEEK: "deepseek",
  GEMINI: "gemini",
  OPENAI: "openai",
  /** Fournisseur « aucun » : jamais configure, jamais selectionnable. */
  NONE: "none",
} as const;

export type AiProviderName = (typeof AI_PROVIDERS)[keyof typeof AI_PROVIDERS];

/** Fournisseurs reellement proposables (le fournisseur « none » est exclu). */
export const AI_PROVIDER_VALUES: readonly AiProviderName[] = [
  AI_PROVIDERS.DEEPSEEK,
  AI_PROVIDERS.GEMINI,
  AI_PROVIDERS.OPENAI,
];

export const AI_PROVIDER_LABELS: Record<AiProviderName, string> = {
  deepseek: "DeepSeek",
  gemini: "Google Gemini",
  openai: "OpenAI",
  none: "Aucun fournisseur",
};

export function isAiProviderName(value: unknown): value is AiProviderName {
  return typeof value === "string" && (Object.values(AI_PROVIDERS) as string[]).includes(value);
}

/* ───────────────────────────── Capacites ─────────────────────────────────── */

export const AI_CAPABILITIES = {
  TEXT: "text",
  VISION: "vision",
  IMAGE: "image",
  /** Vecteur semantique : sert a l'index de recherche par similarite. */
  EMBED: "embed",
} as const;

export type AiCapability = (typeof AI_CAPABILITIES)[keyof typeof AI_CAPABILITIES];

export const AI_CAPABILITY_VALUES: readonly AiCapability[] = [
  AI_CAPABILITIES.TEXT,
  AI_CAPABILITIES.VISION,
  AI_CAPABILITIES.IMAGE,
  AI_CAPABILITIES.EMBED,
];

export const AI_CAPABILITY_LABELS: Record<AiCapability, string> = {
  text: "Texte",
  vision: "Lecture d'image",
  image: "Génération d'image",
  embed: "Vecteur de recherche",
};

export function isAiCapability(value: unknown): value is AiCapability {
  return typeof value === "string" && (AI_CAPABILITY_VALUES as readonly string[]).includes(value);
}

/* ───────────────────────────── Fonctions (taches) ────────────────────────── */

export const AI_TASKS = {
  TRANSLATION: "translation",
  LISTING: "listing",
  SEARCH: "search",
  SEARCH_PHOTO: "search_photo",
  CHAT: "chat",
  SELLER_ASSISTANT: "seller_assistant",
  IMAGE_ENHANCE: "image_enhance",
  IMAGE_GENERATE: "image_generate",
} as const;

export type AiTaskName = (typeof AI_TASKS)[keyof typeof AI_TASKS];

export const AI_TASK_VALUES: readonly AiTaskName[] = [
  AI_TASKS.TRANSLATION,
  AI_TASKS.LISTING,
  AI_TASKS.SEARCH,
  AI_TASKS.SEARCH_PHOTO,
  AI_TASKS.CHAT,
  AI_TASKS.SELLER_ASSISTANT,
  AI_TASKS.IMAGE_ENHANCE,
  AI_TASKS.IMAGE_GENERATE,
];

export function isAiTaskName(value: unknown): value is AiTaskName {
  return typeof value === "string" && (AI_TASK_VALUES as readonly string[]).includes(value);
}

/* ───────────────────────────── Statuts & surfaces ────────────────────────── */

/** `ok` : appel reussi. `skipped` : rien n'a ete appele (configure/honnete). */
export const AI_STATUS = {
  OK: "ok",
  SKIPPED: "skipped",
  FAILED: "failed",
  REFUSED: "refused",
} as const;

export type AiStatus = (typeof AI_STATUS)[keyof typeof AI_STATUS];

export const AI_STATUS_VALUES: readonly AiStatus[] = [
  AI_STATUS.OK,
  AI_STATUS.SKIPPED,
  AI_STATUS.FAILED,
  AI_STATUS.REFUSED,
];

/** D'ou vient la demande (journal + quotas par surface). */
export const AI_SURFACES = {
  WEB: "web",
  MOBILE: "mobile",
  ADMIN: "admin",
  SERVER: "server",
} as const;

export type AiSurface = (typeof AI_SURFACES)[keyof typeof AI_SURFACES];

/* ───────────────────────────── Langues ───────────────────────────────────── */

/**
 * Langues proposees au bouton « Traduire ». La traduction n'est JAMAIS
 * automatique : c'est la personne qui la demande (controle du cout).
 */
export const AI_LANGUAGES = [
  { code: "fr", label: "Français" },
  { code: "en", label: "English" },
] as const;

export type AiLanguageCode = (typeof AI_LANGUAGES)[number]["code"];

export const AI_LANGUAGE_CODES: readonly string[] = AI_LANGUAGES.map((language) => language.code);

export function isAiLanguageCode(value: unknown): boolean {
  return typeof value === "string" && AI_LANGUAGE_CODES.includes(value.toLowerCase());
}

/** Libelle lisible d'une langue, ou le code tel quel s'il est inconnu. */
export function languageLabel(code: string): string {
  const found = AI_LANGUAGES.find((language) => language.code === code);
  return found ? found.label : code;
}

/* ───────────────────────────── Bornes ────────────────────────────────────── */

export const AI_LIMITS = {
  /** Texte maximum transmis a un modele (au-dela : refus explicite). */
  MAX_TEXT_CHARS: 6_000,
  /** Longueur maximale d'un motif consigne (lisibilite des journaux). */
  MAX_REASON_CHARS: 300,
  /**
   * Reponse maximale demandee au modele (borne le cout d'un appel).
   *
   * ATTENTION : les modeles recents (Gemini 3.x) consomment des JETONS DE
   * RAISONNEMENT interne, factures comme de la sortie. Un budget trop juste
   * (quelques dizaines de jetons) produit une reponse VIDE — ce qui ressemble a
   * tort a une panne. Ce plafond par defaut laisse donc de la marge.
   */
  MAX_OUTPUT_TOKENS: 1_024,
  /** Delai maximal d'un appel fournisseur avant abandon. */
  CALL_TIMEOUT_MS: 30_000,
} as const;

/** Ce qu'on affiche quand l'IA ne SAIT PAS : jamais une valeur inventee. */
export const AI_MISSING_INFO = "Information non fournie";

/* ─────────────────────────── Motifs lisibles ─────────────────────────────── */

/**
 * Motifs consignes tels quels (journaux ET reponses d'API). Chacun explique
 * POURQUOI il ne s'est rien passe — jamais un faux resultat, jamais un silence.
 */
export const AI_REASONS = {
  DISABLED: "L'IA est désactivée dans IBXpress (Centre de contrôle IA).",
  TASK_DISABLED: "Cette fonctionnalité IA est désactivée par l'administration.",
  NOT_IMPLEMENTED: "Cette fonctionnalité IA n'est pas encore branchée dans IBXpress.",
  UNKNOWN_TASK: "Fonctionnalité IA inconnue.",
  NO_PROVIDER:
    "Aucun fournisseur IA n'est configuré : renseignez au moins une clé API sur le serveur.",
  NO_PROVIDER_FOR_CAPABILITY:
    "Aucun fournisseur configuré ne sait traiter ce type de demande (clé absente ou fournisseur non autorisé).",
  PROVIDER_NOT_ALLOWED:
    "Le fournisseur IA prévu pour cette fonctionnalité n'est pas autorisé par l'administration.",
  EMPTY_INPUT: "Le texte à traiter est vide.",
  TEXT_TOO_LONG:
    "Le texte dépasse la longueur maximale acceptée (" + AI_LIMITS.MAX_TEXT_CHARS + " caractères).",
  UNSUPPORTED_LANGUAGE: "Langue cible non prise en charge.",
  CALL_FAILED: "Le fournisseur IA n'a pas répondu correctement.",
  ALREADY_ORIGINAL: "Le texte est déjà dans la langue demandée.",
  SCHEMA_MISSING:
    "Le Centre de contrôle IA n'est pas encore installé (migration prisma/sql/77_ai_core.sql).",
} as const;

/* ───────────────────────────── Replis ────────────────────────────────────── */

/**
 * Replis utilises QUAND la table `ai_settings` n'existe pas encore : la variable
 * d'environnement reste alors le seul moyen de piloter l'IA (meme regle que la
 * simulation du portefeuille, migration 69).
 */
export const AI_DEFAULTS = {
  ENABLED: false,
  USER_DAILY_REQUEST_LIMIT: 0,
} as const;

/** Nom des variables d'environnement : le SEUL endroit ou elles sont nommees. */
export const AI_ENV = {
  ENABLED: "IBX_AI_ENABLED",
  DAILY_BUDGET_USD: "IBX_AI_DAILY_BUDGET_USD",
  MONTHLY_BUDGET_USD: "IBX_AI_MONTHLY_BUDGET_USD",
  USER_DAILY_LIMIT: "IBX_AI_USER_DAILY_LIMIT",
  /**
   * Fournisseur essaye EN PREMIER quand aucun routage n'est fixe dans
   * l'administration (deepseek | gemini | openai). Un routage explicite reste
   * prioritaire : ce n'est qu'une preference, pas une contrainte.
   */
  DEFAULT_PROVIDER: "IBX_AI_DEFAULT_PROVIDER",
  /** Recherche par similarite (index vectoriel) : 1 pour l'activer. */
  VECTOR_SEARCH: "IBX_AI_VECTOR_SEARCH",
  /**
   * Modele utilise pour RETOUCHER une photo existante (fond blanc/noir, nettoyage).
   * Un seul reglage pour tous les fournisseurs : c'est le modele d'EDITION, pas de
   * creation pure. Vide = modele d'image du fournisseur.
   */
  IMAGE_EDIT_MODEL: "IBX_AI_IMAGE_EDIT_MODEL",
} as const;

/**
 * Modele impose par CAPACITE, valable pour tous les fournisseurs.
 * Prioritaire sur le modele par fournisseur, qui est lui-meme prioritaire sur le
 * defaut du code : c'est le reglage le plus simple pour « choisir le modele ».
 */
export const AI_CAPABILITY_ENV: Record<AiCapability, string> = {
  text: "IBX_AI_TEXT_MODEL",
  vision: "IBX_AI_VISION_MODEL",
  image: "IBX_AI_IMAGE_MODEL",
  embed: "IBX_AI_EMBED_MODEL",
};

/** Cle d'API attendue pour chaque fournisseur (jamais ecrite dans le code). */
export const AI_PROVIDER_ENV: Record<AiProviderName, { apiKey: string; modelOverride: string }> = {
  deepseek: { apiKey: "DEEPSEEK_API_KEY", modelOverride: "IBX_AI_DEEPSEEK_MODEL" },
  gemini: { apiKey: "GEMINI_API_KEY", modelOverride: "IBX_AI_GEMINI_MODEL" },
  openai: { apiKey: "OPENAI_API_KEY", modelOverride: "IBX_AI_OPENAI_MODEL" },
  none: { apiKey: "", modelOverride: "" },
};

