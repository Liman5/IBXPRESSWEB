/**
 * IBXpress – IBX AI Core : types partages (SERVEUR uniquement).
 *
 * Aucun de ces types ne connait un fournisseur precis : le routeur, le
 * monitoring et les garde-fous manipulent les MEMES structures, quel que soit le
 * fournisseur branche. Ajouter Mistral, Claude ou Qwen demain ne changera donc
 * aucun agent : seule la table des adaptateurs s'allonge.
 */

import type {
  AiCapability,
  AiProviderName,
  AiStatus,
  AiSurface,
  AiTaskName,
} from "./constants";

/** Client Supabase « minimal » : ce que ces modules utilisent reellement. */
export interface AiServiceClient {
  from: (table: string) => any;
  /** Appel d'une fonction SQL (utilise par la recherche par similarite). */
  rpc?: (fn: string, params?: Record<string, unknown>) => any;
}

/* ───────────────────────────── Catalogue des fonctions ───────────────────── */

export interface AiTaskRequirements {
  task: AiTaskName;
  /** Libelle affiche dans le Centre de controle. */
  label: string;
  /** Capacite exigee du fournisseur (texte, lecture d'image, image). */
  capability: AiCapability;
  /** Une meme entree donne le meme resultat : le cache evite de payer deux fois. */
  cacheable: boolean;
  /** Unite facturee : au moins une requete, ou une image generee. */
  unit: "request" | "image";
  /** `false` tant que le lot correspondant n'est pas livre (jamais promis a tort). */
  implemented: boolean;
  description: string;
}

/* ───────────────────────────── Reglages ──────────────────────────────────── */

export interface AiRoutingRule {
  provider: AiProviderName;
  model?: string;
}

export interface AiSettings {
  enabled: boolean;
  /** Fonctions coupees par l'administration (refusees avant tout appel). */
  disabledTasks: string[];
  /** Fournisseurs autorises (liste vide = tous ceux qui sont configures). */
  enabledProviders: string[];
  /** Plafond de cout ESTIME par jour (USD). `null` = aucune limite. */
  dailyBudgetUsd: number | null;
  /** Plafond de cout ESTIME par mois (USD). `null` = aucune limite. */
  monthlyBudgetUsd: number | null;
  /** Appels autorises par personne et par jour. 0 = aucune limite. */
  userDailyRequestLimit: number;
  /** Routage par fonction : permet de changer de fournisseur sans redeployer. */
  routing: Partial<Record<AiTaskName, AiRoutingRule>>;
}

/* ───────────────────────────── Fournisseurs ─────────────────────────────── */

/**
 * Etat d'un fournisseur, calcule a partir de l'ENVIRONNEMENT du serveur.
 * `configured` est faux des qu'une cle manque : dans ce cas, il n'est jamais
 * appele et l'appelant recoit un motif lisible (jamais un faux resultat).
 */
export interface AiProviderAvailability {
  provider: AiProviderName;
  configured: boolean;
  /** Capacites REELLEMENT implementees et utilisables pour ce fournisseur. */
  capabilities: readonly AiCapability[];
  /** Modele par defaut par capacite (clé d'environnement prioritaire). */
  models: Partial<Record<AiCapability, string>>;
  /** Variables d'environnement absentes, nommees pour aller les renseigner. */
  missingKeys: readonly string[];
  reason: string;
}

/* ───────────────────────────── Prix & couts ─────────────────────────────── */

export interface AiModelPrice {
  provider: string;
  model: string;
  inputPer1kUsd: number | null;
  outputPer1kUsd: number | null;
  perImageUsd: number | null;
  isActive: boolean;
}

export interface AiUsageAmounts {
  tokensIn: number | null;
  tokensOut: number | null;
  images: number | null;
}

/** Resultat d'une estimation de cout : `null` = inconnu, JAMAIS 0 par defaut. */
export interface AiCallCost {
  costUsd: number | null;
  reason: string;
}

/* ───────────────────────────── Budget ───────────────────────────────────── */

export interface AiBudgetSpent {
  /** Cout estime deja consomme aujourd'hui (null = inconnu). */
  todayUsd: number | null;
  /** Cout estime deja consomme ce mois (null = inconnu). */
  monthUsd: number | null;
  /** Nombre d'appels deja effectues aujourd'hui par cette personne. */
  todayRequests: number;
}

export interface AiBudgetCheck {
  allowed: boolean;
  reason: string;
  /** Marge restante (jour et mois confondus) ; `null` = aucune limite fixee. */
  remainingUsd: number | null;
  spentTodayUsd: number | null;
  spentMonthUsd: number | null;
}

/* ───────────────────────────── Journal ──────────────────────────────────── */

/** Une tentative consignee dans `ai_usage_events`. */
export interface AiUsageEventInput {
  task: string;
  provider: string | null;
  model: string | null;
  status: AiStatus;
  reason: string | null;
  userId: string | null;
  surface: AiSurface | string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  images: number | null;
  latencyMs: number | null;
  costEstimateUsd: number | null;
  cacheHit: boolean;
  requestId: string | null;
}

/** Ligne agregee de la vue `v_ai_usage_daily`. */
export interface AiUsageDailyRow {
  day: string;
  provider: string | null;
  model: string | null;
  task: string;
  requests: number;
  okCount: number;
  notOkCount: number;
  cacheHits: number;
  tokensIn: number;
  tokensOut: number;
  images: number;
  costEstimateUsd: number | null;
  unknownCostCalls: number;
}

/* ───────────────────────────── Resultat d'appel ─────────────────────────── */

/** Ce que `runAiTask` renvoie : jamais un faux resultat, toujours un motif. */
export interface AiRunResult {
  ok: boolean;
  status: AiStatus;
  task: AiTaskName;
  provider: AiProviderName | null;
  model: string | null;
  /** Texte produit, ou `null` quand rien n'a ete produit. */
  text: string | null;
  /**
   * Image reellement produite (visuel marketing) : type MIME + base64.
   * `null` pour toute autre fonction. L'appelant l'enregistre lui-meme dans le
   * stockage : l'AI Core ne fabrique jamais d'URL.
   */
  image: { mimeType: string; dataBase64: string } | null;
  reason: string;
  /** Cout ESTIME en USD (null = inconnu). */
  costUsd: number | null;
  cacheHit: boolean;
  usage: AiUsageAmounts;
}
