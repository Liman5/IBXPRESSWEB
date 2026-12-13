/**
 * IBXpress – IBX AI Core : contrat d'un fournisseur d'IA (SERVEUR UNIQUEMENT).
 *
 * Un adaptateur est le SEUL endroit qui connait l'adresse, le format de requete
 * et le format de reponse d'un fournisseur. L'AI Core, le routeur, les agents et
 * l'interface ne connaissent que ce contrat : ajouter Mistral, Claude ou Qwen
 * demain consistera donc a ecrire UN fichier de ce dossier, sans rien casser.
 *
 * Aucun adaptateur n'imprime ni ne journalise sa cle d'API.
 */

import { AI_STATUS, type AiCapability, type AiProviderName } from "../constants";

/** Demande de generation de texte, deja nettoyee par l'AI Core. */
export interface ProviderTextRequest {
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
  model: string;
  /** Consigne systeme : elle porte le role et les interdictions. */
  system: string;
  user: string;
  maxOutputTokens: number;
  timeoutMs?: number;
}

/**
 * Demande de LECTURE D'IMAGE (recherche par photo, fiche depuis une photo).
 *
 * L'image arrive en base64 : elle n'est jamais deposee chez le fournisseur par un
 * lien public. La consigne doit interditre au modele d'inventer ce qu'il ne voit
 * pas (voir `promptGuards`).
 */
export interface ProviderVisionRequest {
  model: string;
  system: string;
  user: string;
  /** Type MIME reel (`image/jpeg`, `image/png`, `image/webp`). */
  mimeType: string;
  /** Contenu de l'image, sans en-tete data:URL. */
  dataBase64: string;
  maxOutputTokens: number;
  timeoutMs?: number;
}


/**
 * Resultat d'un appel. `tokensIn`/`tokensOut` sont ce que le fournisseur a
 * REELLEMENT rapporte : `null` s'il ne les communique pas, jamais une estimation.
 */
export interface ProviderCallResult {
  ok: boolean;
  status: typeof AI_STATUS.OK | typeof AI_STATUS.FAILED | typeof AI_STATUS.SKIPPED;
  reason: string;
  text: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  /** Nombre d'images produites (facturation a l'unite). */
  images: number | null;
  latencyMs: number | null;
  /**
   * Image reellement produite par le fournisseur (base64 sans en-tete).
   * `null` pour un appel de texte. Aucun lien n'est jamais fabrique ici.
   */
  image?: ProviderImage | null;
}

/** Image produite : type MIME reel + contenu en base64. */
export interface ProviderImage {
  mimeType: string;
  dataBase64: string;
}

/** Demande de GENERATION / EDITION d'image. */
export interface ProviderImageRequest {
  transparent?: boolean;
  model: string;
  /** Description de l'image voulue (ou consigne d'edition). */
  prompt: string;
  /** Consigne de cadrage/usage (ex. « visuel publicitaire carre »). */
  timeoutMs?: number;
}

/**
 * Demande de RETOUCHE d'une photo existante (fond blanc/noir, nettoyage léger).
 *
 * L'image d'origine est fournie en base64 : elle n'est jamais publiée par un lien.
 * La consigne impose de CONSERVER le produit (mêmes formes, mêmes couleurs) : une
 * « amélioration » qui change le produit tromperait l'acheteur.
 */
export interface ProviderImageEditRequest {
  model: string;
  /** Consigne d'édition (ex. « fond blanc uni, produit inchangé »). */
  prompt: string;
  /** Photo d'origine à retoucher. */
  mimeType: string;
  dataBase64: string;
  timeoutMs?: number;
}

/** Demande de VECTEUR SEMANTIQUE (index de recherche par similarite). */
export interface ProviderEmbeddingRequest {
  model: string;
  /** Textes a vectoriser. Jamais une image, jamais un document binaire. */
  texts: readonly string[];
  timeoutMs?: number;
}

export interface ProviderEmbeddingResult {
  ok: boolean;
  status: typeof AI_STATUS.OK | typeof AI_STATUS.FAILED | typeof AI_STATUS.SKIPPED;
  reason: string;
  /** Un vecteur par texte, dans le MEME ordre. Aucun vecteur fabrique. */
  vectors: number[][];
  /** Dimension reellement renvoyee par le fournisseur (0 si echec). */
  dimensions: number;
  tokensIn: number | null;
  latencyMs: number | null;
}

export interface AiProviderAdapter {
  name: AiProviderName;
  label: string;
  /** Capacites REELLEMENT implementees pour ce fournisseur. */
  capabilities: readonly AiCapability[];
  /** Variables d'environnement exigees (la cle d'API, au minimum). */
  requiredEnvKeys: readonly string[];
  /** Modeles par defaut (surchargeables par variable ou par routage admin). */
  defaultModels: Partial<Record<AiCapability, string>>;
  /** Cle d'API lue dans l'environnement, ou `null` si absente. */
  apiKey(): string | null;
  /** Generation de texte. */
  completeText(request: ProviderTextRequest): Promise<ProviderCallResult>;
  /**
   * LECTURE d'image (capacite `vision`). Facultatif : un fournisseur qui ne
   * l'implemente pas ne declare pas la capacite, et le routeur l'ecarte.
   */
  completeVision?(request: ProviderVisionRequest): Promise<ProviderCallResult>;
  /**
   * GENERATION d'image (capacite `image`). Facultatif, pour la meme raison.
   * Ne sert QUE au visuel marketing : une photo reelle amelioree n'est jamais
   * presentee comme une creation.
   */
  completeImage?(request: ProviderImageRequest): Promise<ProviderCallResult>;
  /**
   * RETOUCHE d'une photo existante (capacite `image` egalement).
   * Facultatif : sans cette methode, la retouche est refusee avec un motif — elle
   * n'est jamais remplacee par une image inventee.
   */
  completeImageEdit?(request: ProviderImageEditRequest): Promise<ProviderCallResult>;
  /**
   * VECTEUR SEMANTIQUE (capacite `embed`) : alimente l'index de recherche par
   * similarite. Facultatif — un fournisseur sans cette methode n'est jamais
   * sollicite pour indexer.
   */
  completeEmbedding?(request: ProviderEmbeddingRequest): Promise<ProviderEmbeddingResult>;
}

/* ───────────────────────── Fabriques de resultat ─────────────────────────── */

export function skippedResult(reason: string): ProviderCallResult {
  return {
    ok: false,
    status: AI_STATUS.SKIPPED,
    reason,
    text: null,
    tokensIn: null,
    tokensOut: null,
    images: null,
    latencyMs: null,
  };
}

export function failedResult(reason: string, latencyMs: number | null = null): ProviderCallResult {
  return {
    ok: false,
    status: AI_STATUS.FAILED,
    reason,
    text: null,
    tokensIn: null,
    tokensOut: null,
    images: null,
    latencyMs,
  };
}

export function successResult(input: {
  text: string;
  tokensIn: number | null;
  tokensOut: number | null;
  images?: number | null;
  latencyMs: number | null;
  /** Image produite (generation) : base64 sans en-tete. */
  image?: ProviderImage | null;
}): ProviderCallResult {
  return {
    ok: true,
    status: AI_STATUS.OK,
    reason: "",
    text: input.text,
    tokensIn: input.tokensIn,
    tokensOut: input.tokensOut,
    images: input.images ?? null,
    latencyMs: input.latencyMs,
    image: input.image ?? null,
  };
}

/** Lecture stricte d'une variable d'environnement (jamais une valeur inventee). */
export function readEnv(key: string): string | null {
  const value = process.env[key];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Nombre sur, borne a `null` quand le fournisseur ne le communique pas. */
export function safeTokenCount(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.trunc(parsed);
}

/** Duree ecoulee, en millisecondes entieres. */
export function elapsedMs(startedAt: number): number {
  return Math.max(0, Math.trunc(Date.now() - startedAt));
}
