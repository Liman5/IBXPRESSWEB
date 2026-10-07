/**
 * IBXpress – Agent VISUEL PRODUIT (SERVEUR UNIQUEMENT).
 *
 * DEUX CHOSES DIFFÉRENTES, JAMAIS CONFONDUES :
 *   * PHOTO RÉELLE AMÉLIORÉE (`image_enhance`) : PAS ENCORE branchée. Elle est
 *     refusée avec un motif lisible — jamais remplacée par une image inventée ;
 *   * VISUEL MARKETING (`image_generate`) : produit par un fournisseur d'images,
 *     et TOUJOURS étiqueté « image générée par IA » côté acheteur. Un acheteur ne
 *     doit jamais croire qu'il regarde le produit réel.
 *
 * L'AI Core ne fabrique aucune URL : il rend l'image en base64 avec son type
 * MIME. C'est l'appelant qui l'enregistre (bucket public) et qui range le
 * résultat AVEC sa nature (`generated`).
 */

import { AI_ENV, AI_TASKS, type AiStatus, type AiSurface } from "../constants";
import { runAiTask } from "../facade";
import { sanitizeModelText } from "../promptGuards";
import { readEnv } from "../providers/types";
import { STORAGE_SCOPES, uploadFile } from "../../storage";
import { registerAiProposalMedia } from "../../products/productMediaService";
import type { AiServiceClient } from "../types";

/** Nature d'un visuel : elle accompagne l'image jusqu'à l'acheteur. */
export const IMAGE_KINDS = {
  /** Visuel publicitaire créé de toutes pièces. */
  GENERATED: "generated",
  /** Photo réelle retouchée (non branchée à ce jour). */
  REAL_ENHANCED: "real_enhanced",
} as const;

export type ImageKind = (typeof IMAGE_KINDS)[keyof typeof IMAGE_KINDS];

/** Mention obligatoire affichée avec tout visuel créé par IA. */
export const GENERATED_IMAGE_DISCLOSURE =
  "Image marketing générée par IA : elle ne représente pas le produit réel.";

export interface MarketingImageResult {
  ok: boolean;
  status: AiStatus;
  kind: ImageKind;
  /** Mention à afficher près de l'image (jamais masquée). */
  disclosure: string;
  /**
   * URL PUBLIQUE du visuel, une fois stocké dans R2.
   *
   * AUCUNE image n'est renvoyée en base64 : un visuel de catalogue vit dans le
   * stockage, jamais dans une réponse d'API ni dans la base.
   */
  imageUrl: string | null;
  /** Proposition enregistrée, NON publiée : c'est le vendeur qui décide. */
  mediaId: string | null;
  /** Rappel explicite : aucune photo d'origine n'a été touchée. */
  originalKept: true;
  reason: string;
  provider: string | null;
  model: string | null;
  costUsd: number | null;
}

/**
 * Consigne d'image : un visuel PROPRE et honnête.
 *
 * On demande une mise en scène (fond, lumière, cadrage) SANS ajouter de détails
 * mensongers : ni accessoire, ni logo, ni texte inventés sur le produit.
 */
export function marketingPrompt(input: {
  productName: string;
  category?: string | null;
  instructions?: string | null;
}): string {
  const instructions = sanitizeModelText(input.instructions, 300);
  return [
    "Visuel publicitaire de produit pour une marketplace.",
    `Produit : ${input.productName.trim()}.`,
    input.category ? `Catégorie : ${input.category}.` : "",
    "Mise en scène sobre : fond uni clair, éclairage doux, cadrage centré, format carré.",
    "N'ajoute NI texte, NI logo, NI marque, NI accessoire qui ne soit pas demandé.",
    instructions ? `Demande du vendeur : ${instructions}` : "",
  ]
    .filter((line) => line.length > 0)
    .join("\n");
}

/**
 * Produit un visuel marketing STOCKÉ dans R2 — jamais renvoyé en base64.
 *
 * La création est enregistrée comme **proposition** (non publiée) : comme pour la
 * retouche, c'est le vendeur qui décide de la garder. Elle porte toujours la
 * mention « image générée par IA », imposée par la base.
 */
export async function generateMarketingImage(input: {
  supabase: AiServiceClient;
  productId: string;
  sellerId: string;
  productName: string;
  category?: string | null;
  instructions?: string | null;
  userId?: string | null;
  surface?: AiSurface;
}): Promise<MarketingImageResult> {
  const productName = sanitizeModelText(input.productName, 120) ?? "";

  const result = await runAiTask({
    task: AI_TASKS.IMAGE_GENERATE,
    text: marketingPrompt({
      productName: productName.length > 0 ? productName : "produit",
      category: input.category ?? null,
      instructions: input.instructions ?? null,
    }),
    system: "Tu génères un visuel publicitaire honnête, sans texte ni marque ajoutés.",
    supabase: input.supabase,
    userId: input.userId ?? null,
    surface: input.surface,
  });

  const image = result.image ?? null;

  if (!image) {
    return {
      ok: false,
      status: result.status,
      kind: IMAGE_KINDS.GENERATED,
      disclosure: GENERATED_IMAGE_DISCLOSURE,
      imageUrl: null,
      mediaId: null,
      originalKept: true,
      reason: result.reason || "Le fournisseur n'a produit aucune image.",
      provider: result.provider,
      model: result.model,
      costUsd: result.costUsd,
    };
  }

  /*
   * L'image quitte immédiatement la mémoire du serveur pour le stockage : aucune
   * base64 n'est renvoyée à l'appelant, et rien n'est écrit en base sous cette
   * forme. Ce qui circule ensuite, c'est une URL.
   */
  let stored;
  try {
    stored = await uploadFile({
      scope: STORAGE_SCOPES.PRODUCT_IMAGE,
      resourceId: input.productId,
      slug: "ai-marketing",
      body: Uint8Array.from(Buffer.from(image.dataBase64, "base64")),
      mimeType: image.mimeType,
      sizeBytes: Math.max(1, Math.floor((image.dataBase64.length * 3) / 4)),
      originalName: "visuel-marketing-ia.png",
    });
  } catch (error) {
    return {
      ok: false,
      status: "failed",
      kind: IMAGE_KINDS.GENERATED,
      disclosure: GENERATED_IMAGE_DISCLOSURE,
      imageUrl: null,
      mediaId: null,
      originalKept: true,
      reason:
        error instanceof Error && error.message
          ? `Visuel produit, mais non enregistré : ${error.message}`
          : "Visuel produit, mais le stockage est indisponible.",
      provider: result.provider,
      model: result.model,
      costUsd: result.costUsd,
    };
  }

  let media;
  try {
    type MediaClient = Parameters<typeof registerAiProposalMedia>[0];

    media = await registerAiProposalMedia(input.supabase as unknown as MediaClient, {
      productId: input.productId,
      sellerId: input.sellerId,
      stored,
      disclosure: GENERATED_IMAGE_DISCLOSURE,
      provider: result.provider,
      model: result.model,
    });
  } catch (error) {
    return {
      ok: false,
      status: "failed",
      kind: IMAGE_KINDS.GENERATED,
      disclosure: GENERATED_IMAGE_DISCLOSURE,
      imageUrl: stored.publicUrl,
      mediaId: null,
      originalKept: true,
      reason:
        error instanceof Error && error.message
          ? `Visuel stocké, mais non enregistré en base : ${error.message}`
          : "Visuel stocké, mais la proposition n'a pas pu être enregistrée.",
      provider: result.provider,
      model: result.model,
      costUsd: result.costUsd,
    };
  }

  return {
    ok: true,
    status: result.status,
    kind: IMAGE_KINDS.GENERATED,
    disclosure: GENERATED_IMAGE_DISCLOSURE,
    imageUrl: stored.publicUrl,
    mediaId: media.id,
    originalKept: true,
    reason: "",
    provider: result.provider,
    model: result.model,
    costUsd: result.costUsd,
  };
}

/**
 * Amélioration d'une PHOTO RÉELLE : PAS branchée par cette fonction.
 *
 * Conservée comme point de sortie honnête pour un appelant qui demanderait une
 * « amélioration » sans fournir de photo : aucune image n'est produite, aucun
 * visuel n'est inventé. Le vrai chemin est `improveProductPhoto()`.
 */
export function enhanceRealPhotoRefusal(): MarketingImageResult {
  return {
    ok: false,
    status: "skipped",
    kind: IMAGE_KINDS.REAL_ENHANCED,
    disclosure: "",
    imageUrl: null,
    mediaId: null,
    originalKept: true,
    reason:
      "Aucune photo n'a été fournie : l'amélioration a besoin de la photo d'origine. Rien n'a été produit.",
    provider: null,
    model: null,
    costUsd: null,
  };
}

/* ───────────────── Amélioration d'une photo produit (PROPOSITION) ────────── */

/** Fond demandé par le vendeur pour la photo retouchée. */
export const PHOTO_BACKGROUNDS = {
  WHITE: "white",
  BLACK: "black",
  /** On garde le fond d'origine : on ne touche qu'à la lumière. */
  KEEP: "none",
} as const;

export type PhotoBackground = (typeof PHOTO_BACKGROUNDS)[keyof typeof PHOTO_BACKGROUNDS];

export function isPhotoBackground(value: unknown): value is PhotoBackground {
  return (
    typeof value === "string" &&
    Object.values(PHOTO_BACKGROUNDS).includes(value as PhotoBackground)
  );
}

/** Mention obligatoire accompagnant une photo retouchée par IA. */
export const ENHANCED_IMAGE_DISCLOSURE =
  "Photo retouchée par IA (fond, lumière, cadrage) : le produit lui-même est inchangé.";

/**
 * Consigne de RETOUCHE (PUR, testable).
 *
 * Les LIMITES y sont écrites noir sur blanc : le produit ne doit pas être modifié,
 * et rien ne doit être inventé. C'est la traduction, dans la consigne, de la règle
 * « l'IA propose, elle ne fabrique pas le produit ».
 */
export function enhancePrompt(input: {
  background: PhotoBackground;
  instructions?: string | null;
}): string {
  const background =
    input.background === PHOTO_BACKGROUNDS.WHITE
      ? "Fond BLANC uni, produit parfaitement détouré (rendu photo de catalogue)."
      : input.background === PHOTO_BACKGROUNDS.BLACK
        ? "Fond NOIR uni, produit parfaitement détouré (rendu premium)."
        : "Garde le fond d'origine : améliore seulement l'éclairage et la netteté.";

  const instructions = sanitizeModelText(input.instructions, 200);

  return [
    "Retouche d'une photo de produit pour une marketplace.",
    background,
    "INTERDIT : modifier le produit (forme, couleur, matière, logo, marque, état d'usure).",
    "INTERDIT : ajouter du texte, un logo, un accessoire ou un décor absent de la photo.",
    "INTERDIT : inventer une partie du produit qui n'est pas visible sur la photo.",
    "Autorisé uniquement : luminosité, contraste, netteté, ombre douce, léger recadrage centré.",
    instructions ? `Demande du vendeur : ${instructions}` : "",
  ]
    .filter((line) => line.length > 0)
    .join("\n");
}

export interface ImprovementResult {
  ok: boolean;
  status: AiStatus;
  reason: string;
  /** Proposition ENREGISTRÉE dans le stockage, mais NON publiée. */
  proposal: { mediaId: string; publicUrl: string | null; disclosure: string } | null;
  /** Rappel explicite : la photo d'origine n'a pas été touchée. */
  originalKept: true;
  provider: string | null;
  model: string | null;
  costUsd: number | null;
}

/**
 * Propose une version RETOUCHÉE d'une photo produit (fond blanc ou noir).
 *
 * TROIS GARANTIES
 *   1. L'original n'est JAMAIS modifié ni supprimé : on crée une PROPOSITION.
 *   2. La proposition porte la mention « retouchée par IA » (contrainte en base).
 *   3. Elle n'entre dans la galerie publique QUE si le vendeur la garde.
 */
export async function improveProductPhoto(input: {
  supabase: AiServiceClient;
  productId: string;
  sellerId: string;
  background: PhotoBackground;
  image: { mimeType: string; dataBase64: string };
  instructions?: string | null;
  userId?: string | null;
  surface?: AiSurface;
}): Promise<ImprovementResult> {
  const base = { proposal: null as ImprovementResult["proposal"], originalKept: true as const };

  const result = await runAiTask({
    task: AI_TASKS.IMAGE_ENHANCE,
    text: enhancePrompt({
      background: input.background,
      instructions: input.instructions ?? null,
    }),
    system:
      "Tu retouches la photo d'un produit sans JAMAIS modifier le produit ni ajouter d'élément absent.",
    image: input.image,
    modelOverride: readEnv(AI_ENV.IMAGE_EDIT_MODEL),
    supabase: input.supabase,
    userId: input.userId ?? null,
    surface: input.surface,
  });

  const image = result.image ?? null;
  if (!image) {
    return {
      ...base,
      ok: false,
      status: result.status,
      reason: result.reason || "Aucune image retouchée n'a été produite.",
      provider: result.provider,
      model: result.model,
      costUsd: result.costUsd,
    };
  }

  // Le visuel est ENREGISTRÉ dans le stockage (bucket public), puis décrit en base
  // comme proposition : la galerie publique ne le verra qu'après le choix du vendeur.
  let stored;
  try {
    stored = await uploadFile({
      scope: STORAGE_SCOPES.PRODUCT_IMAGE,
      resourceId: input.productId,
      slug: "ai-enhance",
      body: Uint8Array.from(Buffer.from(image.dataBase64, "base64")),
      mimeType: image.mimeType,
      sizeBytes: Math.max(1, Math.floor((image.dataBase64.length * 3) / 4)),
      originalName: "photo-retouchee-ia.png",
    });
  } catch (error) {
    return {
      ...base,
      ok: false,
      status: "failed",
      reason:
        error instanceof Error && error.message
          ? `Image retouchée produite, mais non enregistrée : ${error.message}`
          : "Image retouchée produite, mais le stockage est indisponible.",
      provider: result.provider,
      model: result.model,
      costUsd: result.costUsd,
    };
  }

  let media;
  try {
    /*
     * Le client réel est un SupabaseClient complet ; le contrat de l'agent reste
     * minimal (pour ne pas dépendre du SDK dans les modules IA). La conversion
     * ci-dessous est donc purement déclarative : aucune donnée ne change.
     */
    type MediaClient = Parameters<typeof registerAiProposalMedia>[0];

    media = await registerAiProposalMedia(input.supabase as unknown as MediaClient, {
      productId: input.productId,
      sellerId: input.sellerId,
      stored,
      disclosure: ENHANCED_IMAGE_DISCLOSURE,
      provider: result.provider,
      model: result.model,
    });
  } catch (error) {
    return {
      ...base,
      ok: false,
      status: "failed",
      reason:
        error instanceof Error && error.message
          ? `Image retouchée produite, mais non enregistrée en base : ${error.message}`
          : "Image retouchée produite, mais la proposition n'a pas pu être enregistrée.",
      provider: result.provider,
      model: result.model,
      costUsd: result.costUsd,
    };
  }

  return {
    ok: true,
    status: result.status,
    reason: "",
    proposal: {
      mediaId: media.id,
      publicUrl: media.publicUrl,
      disclosure: ENHANCED_IMAGE_DISCLOSURE,
    },
    originalKept: true,
    provider: result.provider,
    model: result.model,
    costUsd: result.costUsd,
  };
}

