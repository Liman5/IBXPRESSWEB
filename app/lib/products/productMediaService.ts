/**
 * IBXpress – Médias produits (SERVEUR UNIQUEMENT).
 *
 * Le bucket PUBLIC `IBXpress Storage` contient les images et la vidéo de
 * démonstration d'un produit. La base ne conserve que les métadonnées ; les
 * colonnes historiques `products.image_url` / `products.images` / `products.video_url`
 * sont resynchronisées par le serveur pour que l'affichage existant continue de
 * fonctionner sans modification.
 *
 * Sécurité : le vendeur est TOUJOURS déduit de la session, jamais du corps de la
 * requête, et la clé d'objet doit appartenir au produit visé.
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";
import {
  STORAGE_SCOPES,
  objectKeyBelongsTo,
  removeFile,
  verifyUploadedFile,
  type StorageScope,
} from "../storage";
import { MAX_VIDEO_DURATION_SECONDS } from "../storage/validation";
import { getObjectBody } from "../storage/r2Client";
import {
  detectImageSignature,
  expectedSignatureForMime,
} from "../storage/imageSignature";

type Row = Record<string, unknown>;

/**
 * Vérifie le CONTENU RÉEL d'une image, pas seulement son type déclaré.
 * Une URL présignée peut recevoir n'importe quels octets : on lit la signature
 * binaire (WebP/JPEG/PNG/AVIF) avant d'enregistrer quoi que ce soit.
 */
async function assertImageContent(params: {
  objectKey: string;
  mimeType: string;
  label: string;
}): Promise<void> {
  const bytes = await getObjectBody({ bucket: "public", objectKey: params.objectKey });

  if (!bytes || bytes.length < 12) {
    throw new HttpError(400, `Le contenu de ${params.label} n'est pas une image valide.`);
  }

  const expected = expectedSignatureForMime(params.mimeType);
  if (!expected) {
    throw new HttpError(
      400,
      `Type d'image non pris en charge (${params.mimeType}). Formats acceptés : WebP, JPEG, PNG, AVIF.`,
    );
  }

  const actual = detectImageSignature(bytes);
  if (!actual) {
    throw new HttpError(
      400,
      `Le contenu réel de ${params.label} n'est pas une image reconnue (WebP, JPEG, PNG ou AVIF).`,
    );
  }

  if (actual !== expected) {
    throw new HttpError(
      400,
      `Le contenu réel de ${params.label} (${actual}) ne correspond pas au type annoncé (${params.mimeType}).`,
    );
  }
}

export interface ProductMediaView {
  id: string;
  productId: string;
  mediaType: "image" | "video";
  objectKey: string;
  publicUrl: string | null;
  /** Miniature 400 px (WebP), générée et envoyée par le navigateur du vendeur. */
  thumbnailUrl: string | null;
  /** Clé R2 de la miniature (suppression conjointe avec le média). */
  thumbnailObjectKey: string | null;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number | null;
  position: number;
  createdAt: string | null;
  /**
   * `true` = visuel CREE par une IA (marketing). L'acheteur doit alors voir la
   * mention ci-dessous : la base refuse un visuel IA sans elle (migration 79).
   */
  aiGenerated: boolean;
  /** Mention affichee avec un visuel IA (`null` pour une photo reelle). */
  aiDisclosure: string | null;
  /**
   * `true` = visuel genere PROPOSE au vendeur, encore NON publie.
   *
   * Une proposition n'entre jamais dans la galerie publique et ne remplace jamais
   * la photo d'origine : c'est le vendeur qui decide (migration 80).
   */
  aiProposal: boolean;
}

export function mapProductMediaRow(row: Row): ProductMediaView {
  return {
    id: String(row.id),
    productId: String(row.product_id),
    mediaType: row.media_type === "video" ? "video" : "image",
    objectKey: String(row.object_key),
    publicUrl: typeof row.public_url === "string" ? row.public_url : null,
    thumbnailUrl: typeof row.thumbnail_url === "string" ? row.thumbnail_url : null,
    thumbnailObjectKey:
      typeof row.thumbnail_object_key === "string" ? row.thumbnail_object_key : null,
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes ?? 0),
    durationSeconds: row.duration_seconds === null || row.duration_seconds === undefined
      ? null
      : Number(row.duration_seconds),
    position: Number(row.position ?? 0),
    createdAt: typeof row.created_at === "string" ? row.created_at : null,
    aiGenerated: row.ai_generated === true,
    aiDisclosure:
      typeof row.ai_disclosure === "string" && row.ai_disclosure.trim().length > 0
        ? row.ai_disclosure
        : null,
    aiProposal: row.is_ai_proposal === true,
  };
}

/** Le produit doit exister ET appartenir au vendeur connecté. */
export async function loadOwnedProduct(
  supabase: ServiceClient,
  params: { productId: string; sellerId: string },
): Promise<{ id: string; sellerId: string; name: string }> {
  const { data, error } = await supabase
    .from("products")
    .select("id, seller_id, name")
    .eq("id", params.productId)
    .maybeSingle();

  if (error) throw new HttpError(500, `Lecture du produit impossible : ${error.message}`);
  if (!data) throw new HttpError(404, "Produit introuvable.");
  if (String(data.seller_id) !== params.sellerId) {
    // 404 volontaire : on ne révèle pas l'existence du produit d'un autre vendeur.
    throw new HttpError(404, "Produit introuvable.");
  }
  return { id: String(data.id), sellerId: String(data.seller_id), name: String(data.name ?? "") };
}

/**
 * Médias d'un produit.
 *
 * Par défaut, les PROPOSITIONS de l'IA sont EXCLUES : c'est ce qui garantit
 * qu'elles ne rejoignent jamais la galerie publique ni `products.images`. Le
 * vendeur les demande explicitement (`includeProposals: true`).
 */
export async function listProductMedia(
  supabase: ServiceClient,
  productId: string,
  options: { includeProposals?: boolean } = {},
): Promise<ProductMediaView[]> {
  const { data, error } = await supabase
    .from("product_media")
    .select("*")
    .eq("product_id", productId)
    .order("media_type", { ascending: true })
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) throw new HttpError(500, `Lecture des médias impossible : ${error.message}`);

  const media = ((data ?? []) as Row[]).map(mapProductMediaRow);
  return options.includeProposals === true ? media : media.filter((item) => !item.aiProposal);
}

/**
 * Médias de PLUSIEURS produits, en UNE SEULE requête.
 *
 * POURQUOI : avant, l'écran vendeur appelait `listProductMedia` dans une boucle —
 * une requête PAR produit. Une boutique de 100 produits provoquait donc 100
 * allers-retours à chaque chargement, ce qui suffit à épuiser un plan gratuit.
 */
export async function listMediaByProduct(
  supabase: ServiceClient,
  productIds: readonly string[],
  options: { includeProposals?: boolean } = {},
): Promise<Record<string, ProductMediaView[]>> {
  const ids = [...new Set(productIds.filter((id) => typeof id === "string" && id.length > 0))];
  const grouped: Record<string, ProductMediaView[]> = {};
  for (const id of ids) grouped[id] = [];
  if (ids.length === 0) return grouped;

  const { data, error } = await supabase
    .from("product_media")
    .select("*")
    .in("product_id", ids)
    .order("media_type", { ascending: true })
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) throw new HttpError(500, `Lecture des médias impossible : ${error.message}`);

  for (const item of ((data ?? []) as Row[]).map(mapProductMediaRow)) {
    // Les propositions IA restent invisibles par défaut (galerie publique incluse).
    if (item.aiProposal && options.includeProposals !== true) continue;
    if (!grouped[item.productId]) grouped[item.productId] = [];
    grouped[item.productId].push(item);
  }

  return grouped;
}

/**
 * Enregistre un média après vérification RÉELLE du fichier dans le bucket public.
 * Le serveur ne croit ni le type ni la taille annoncés par le client.
 */
export async function registerProductMedia(
  supabase: ServiceClient,
  params: {
    productId: string;
    sellerId: string;
    objectKey: string;
    /** Clé R2 de la miniature 400 px (facultative : anciens envois). */
    thumbnailObjectKey?: string | null;
    mediaType: "image" | "video";
    durationSeconds?: number | null;
  },
): Promise<ProductMediaView> {
  const scope: StorageScope =
    params.mediaType === "video" ? STORAGE_SCOPES.PRODUCT_VIDEO : STORAGE_SCOPES.PRODUCT_IMAGE;

  if (!objectKeyBelongsTo(params.objectKey, { scope, resourceId: params.productId })) {
    throw new HttpError(400, "Ce fichier n'appartient pas à ce produit.");
  }

  if (params.mediaType === "video") {
    const duration = params.durationSeconds ?? null;
    if (duration === null || !Number.isFinite(duration) || duration <= 0) {
      throw new HttpError(400, "Durée de la vidéo manquante.");
    }
    if (duration > MAX_VIDEO_DURATION_SECONDS) {
      throw new HttpError(
        400,
        `Vidéo trop longue : ${Math.round(duration)} s (maximum ${MAX_VIDEO_DURATION_SECONDS} s).`,
      );
    }
  }

  const stored = await verifyUploadedFile({
    bucket: "public",
    objectKey: params.objectKey,
    expectedMimeType: null,
  });

  // Le type MIME ne suffit pas : on vérifie les octets d'en-tête du fichier.
  if (params.mediaType === "image") {
    await assertImageContent({
      objectKey: stored.objectKey,
      mimeType: stored.mimeType,
      label: "l'image",
    });
  }

  /*
   * MINIATURE (facultative) : elle doit appartenir au MÊME produit et être un
   * WebP réel. Le serveur relit le fichier dans R2 : il ne croit pas le client.
   */
  let thumbnailUrl: string | null = null;
  let thumbnailObjectKey: string | null = null;

  const requestedThumbnail =
    typeof params.thumbnailObjectKey === "string" && params.thumbnailObjectKey.trim().length > 0
      ? params.thumbnailObjectKey.trim()
      : null;

  if (requestedThumbnail) {
    if (
      !objectKeyBelongsTo(requestedThumbnail, {
        scope: STORAGE_SCOPES.PRODUCT_IMAGE,
        resourceId: params.productId,
      })
    ) {
      throw new HttpError(400, "La miniature n'appartient pas à ce produit.");
    }

    const thumbnail = await verifyUploadedFile({
      bucket: "public",
      objectKey: requestedThumbnail,
      expectedMimeType: "image/webp",
    });

    // Double contrôle : le fichier doit réellement commencer par RIFF....WEBP.
    await assertImageContent({
      objectKey: requestedThumbnail,
      mimeType: "image/webp",
      label: "la miniature",
    });

    thumbnailUrl = thumbnail.publicUrl;
    thumbnailObjectKey = requestedThumbnail;
  }

  const existing = await listProductMedia(supabase, params.productId);
  const sameType = existing.filter((media) => media.mediaType === params.mediaType);

  if (params.mediaType === "video" && sameType.length >= 1) {
    // Remplacement : l'ancienne vidéo (ligne + fichier) est retirée pour ne pas
    // laisser de fichier orphelin, au lieu de refuser le nouvel envoi.
    for (const previous of sameType) {
      await supabase.from("product_media").delete().eq("id", previous.id);
      await removeFile({ bucket: "public", objectKey: previous.objectKey });
    }
  }
  if (params.mediaType === "image" && sameType.length >= 8) {
    throw new HttpError(400, "Huit images maximum par produit.");
  }

  const { data, error } = await supabase
    .from("product_media")
    .insert({
      product_id: params.productId,
      seller_id: params.sellerId,
      media_type: params.mediaType,
      storage_provider: "cloudflare-r2",
      storage_bucket: stored.bucket,
      object_key: stored.objectKey,
      public_url: stored.publicUrl,
      thumbnail_url: thumbnailUrl,
      thumbnail_object_key: thumbnailObjectKey,
      mime_type: stored.mimeType,
      size_bytes: stored.sizeBytes,
      duration_seconds: params.mediaType === "video" ? params.durationSeconds ?? null : null,
      position: sameType.length,
    })
    .select("*")
    .maybeSingle();

  if (error) throw new HttpError(500, `Enregistrement du média impossible : ${error.message}`);
  if (!data) throw new HttpError(500, "Le média n'a pas pu être enregistré.");

  await syncProductMediaColumns(supabase, params.productId);
  return mapProductMediaRow(data as Row);
}

/**
 * Supprime un média : la ligne d'abord (source de vérité), puis le fichier du
 * bucket public. Une erreur de suppression du fichier n'annule pas la demande.
 */
export async function deleteProductMedia(
  supabase: ServiceClient,
  params: { productId: string; sellerId: string; mediaId: string },
): Promise<{ deleted: boolean; fileRemoved: boolean }> {
  const { data, error } = await supabase
    .from("product_media")
    .select("id, product_id, seller_id, object_key, thumbnail_object_key")
    .eq("id", params.mediaId)
    .maybeSingle();

  if (error) throw new HttpError(500, `Lecture du média impossible : ${error.message}`);
  if (
    !data ||
    String(data.product_id) !== params.productId ||
    String(data.seller_id) !== params.sellerId
  ) {
    throw new HttpError(404, "Média introuvable pour ce produit.");
  }

  const { error: deleteError } = await supabase
    .from("product_media")
    .delete()
    .eq("id", params.mediaId);

  if (deleteError) throw new HttpError(500, `Suppression impossible : ${deleteError.message}`);

  // Le fichier est retiré du stockage ; si le stockage refuse, on l'annonce
  // (`fileRemoved: false`) au lieu de laisser croire à un nettoyage complet.
  const fileRemoved = await removeFile({ bucket: "public", objectKey: String(data.object_key) });

  // La miniature est supprimée AUSSI : sinon elle resterait facturée à vie.
  if (typeof data.thumbnail_object_key === "string" && data.thumbnail_object_key.length > 0) {
    await removeFile({ bucket: "public", objectKey: data.thumbnail_object_key });
  }

  await syncProductMediaColumns(supabase, params.productId);
  return { deleted: true, fileRemoved };
}

/**
 * Supprime un produit ET ses fichiers stockés dans le bucket public R2.
 *
 * ORDRE VOLONTAIRE — la base est la source de vérité :
 *   1. les clés d'objet sont relevées avant toute modification ;
 *   2. la ligne produit est supprimée (les lignes `product_media` partent en
 *      cascade) ; si la base refuse, AUCUN fichier n'est touché ;
 *   3. les fichiers sont ensuite retirés du bucket.
 *
 * Un produit déjà commandé ne peut pas être supprimé : `order_items.product_id`
 * est en `ON DELETE RESTRICT`, l'historique des commandes doit rester intact.
 * Le message le dit clairement et propose de masquer le produit.
 */
export async function deleteProductWithMedia(
  supabase: ServiceClient,
  params: { productId: string; sellerId: string },
): Promise<{ deleted: boolean; filesRemoved: number; filesFailed: number }> {
  // 1. Le produit doit appartenir au vendeur connecté (sinon 404).
  await loadOwnedProduct(supabase, { productId: params.productId, sellerId: params.sellerId });

  const media = await listProductMedia(supabase, params.productId, { includeProposals: true });
  const objectKeys = media
    .filter((item) => item.mediaType === "image" || item.mediaType === "video")
    .map((item) => item.objectKey)
    .concat(media.map((item) => item.thumbnailObjectKey).filter((key) => Boolean(key)) as string[])
    .filter((key) => objectKeyBelongsTo(key, { scope: STORAGE_SCOPES.PRODUCT_IMAGE, resourceId: params.productId }) ||
      objectKeyBelongsTo(key, { scope: STORAGE_SCOPES.PRODUCT_VIDEO, resourceId: params.productId }));

  // 2. Suppression en base (cascade sur product_media).
  const { data, error } = await supabase
    .from("products")
    .delete()
    .eq("id", params.productId)
    .eq("seller_id", params.sellerId)
    .select("id");

  if (error) {
    const message = String(error.message ?? "");
    if (error.code === "23503" || /foreign key|violates/i.test(message)) {
      throw new HttpError(
        409,
        "Ce produit figure dans des commandes : il ne peut pas être supprimé car l'historique des commandes doit rester intact. Masquez-le à la place (statut « masqué »).",
      );
    }
    throw new HttpError(500, `Suppression du produit impossible : ${message}`);
  }

  if (!data || data.length === 0) {
    throw new HttpError(404, "Produit introuvable.");
  }

  // 3. Nettoyage du stockage : uniquement après le succès de la base.
  let filesRemoved = 0;
  let filesFailed = 0;
  for (const objectKey of objectKeys) {
    try {
      // `false` = le stockage a refusé : ce n'est pas un succès.
      const removed = await removeFile({ bucket: "public", objectKey });
      if (removed) filesRemoved += 1;
      else filesFailed += 1;
    } catch (cleanupError) {
      filesFailed += 1;
      console.error(
        "[products] nettoyage R2:",
        objectKey,
        cleanupError instanceof Error ? cleanupError.message : cleanupError,
      );
    }
  }

  if (filesFailed > 0) {
    console.error(
      `[products] ${filesFailed} fichier(s) du produit ${params.productId} n'ont pas pu être supprimés du stockage.`,
    );
  }

  return { deleted: true, filesRemoved, filesFailed };
}

/**
 * Resynchronise les colonnes historiques du produit à partir des médias :
 *   image_url  ← première image
 *   images     ← toutes les images (ordre d'affichage)
 *   video_url  ← vidéo de démonstration
 *   video_duration_seconds ← durée de la vidéo
 *
 * Objectif : les pages existantes (catalogue, fiche produit, panier, commandes,
 * application mobile) continuent de fonctionner sans modification.
 */
export async function syncProductMediaColumns(
  supabase: ServiceClient,
  productId: string,
): Promise<void> {
  const media = await listProductMedia(supabase, productId);
  const images = media.filter((item) => item.mediaType === "image");
  const video = media.find((item) => item.mediaType === "video") ?? null;

  const urls = images
    .map((item) => item.publicUrl ?? "")
    .filter((url) => url.length > 0);

  const { error } = await supabase
    .from("products")
    .update({
      image_url: urls.length > 0 ? urls[0] : null,
      images: urls,
      video_url: video?.publicUrl ?? null,
      video_duration_seconds: video?.durationSeconds ?? null,
    })
    .eq("id", productId);

  if (error) {
    console.error("[products] synchronisation des médias:", error.message);
  }
}

/**
 * Marque un média comme VISUEL GÉNÉRÉ PAR UNE IA, avec sa mention obligatoire.
 *
 * POURQUOI UNE FONCTION DÉDIÉE
 *   La mention ne doit pas pouvoir être oubliée au moment de l'upload : la base
 *   refuse un visuel `ai_generated` sans mention lisible
 *   (`product_media_ai_disclosure_check`, migration 79). Cette fonction est donc
 *   le SEUL chemin d'écriture de l'étiquette, et elle exige la mention.
 *
 * La propriété du produit est revérifiée ici (le vendeur vient de la session) :
 * personne ne peut étiqueter le média d'un autre vendeur.
 */
export async function markMediaAsAiGenerated(
  supabase: ServiceClient,
  params: {
    mediaId: string;
    sellerId: string;
    /** Mention affichée à l'acheteur (au moins 10 caractères). */
    disclosure: string;
    provider?: string | null;
    model?: string | null;
  },
): Promise<ProductMediaView> {
  const { data: media, error: readError } = await supabase
    .from("product_media")
    .select("id, product_id")
    .eq("id", params.mediaId)
    .maybeSingle();

  if (readError) throw new HttpError(500, `Lecture du média impossible : ${readError.message}`);
  if (!media) throw new HttpError(404, "Média introuvable.");

  // 404 volontaire si le média appartient au produit d'un autre vendeur.
  await loadOwnedProduct(supabase, {
    productId: String(media.product_id),
    sellerId: params.sellerId,
  });

  const disclosure = String(params.disclosure ?? "").trim();
  if (disclosure.length < 10) {
    throw new HttpError(
      400,
      "La mention « image générée par IA » est obligatoire et doit être explicite (10 caractères minimum).",
    );
  }

  const { data, error } = await supabase
    .from("product_media")
    .update({
      ai_generated: true,
      ai_disclosure: disclosure.slice(0, 300),
      ai_provider: params.provider ?? null,
      ai_model: params.model ?? null,
    })
    .eq("id", params.mediaId)
    .select("*")
    .maybeSingle();

  if (error) {
    const message = String(error.message ?? "");
    if (/ai_disclosure_check|check constraint/i.test(message)) {
      throw new HttpError(
        400,
        "Un visuel généré par IA ne peut pas être enregistré sans sa mention : elle est obligatoire.",
      );
    }
    throw new HttpError(500, `Étiquetage du média impossible : ${message}`);
  }

  if (!data) throw new HttpError(404, "Média introuvable.");

  return mapProductMediaRow(data as Row);
}

/* ─────────────── Visuels générés : PROPOSITION, choix, mise à l'écart ─────── */

/** Média possédé par la boutique du vendeur connecté (404 volontaire sinon). */
async function loadOwnedMedia(
  supabase: ServiceClient,
  params: { mediaId: string; sellerId: string },
): Promise<ProductMediaView> {
  const { data, error } = await supabase
    .from("product_media")
    .select("*")
    .eq("id", params.mediaId)
    .maybeSingle();

  if (error) throw new HttpError(500, `Lecture du média impossible : ${error.message}`);
  if (!data) throw new HttpError(404, "Média introuvable.");

  const media = mapProductMediaRow(data as Row);
  await loadOwnedProduct(supabase, { productId: media.productId, sellerId: params.sellerId });
  return media;
}

/**
 * Enregistre un visuel IA comme PROPOSITION — jamais publié.
 *
 * Le fichier est déjà dans le stockage : cette fonction n'enregistre que ses
 * métadonnées, en marquant `is_ai_proposal`. Conséquence VOULUE : la galerie
 * publique et `products.image_url` l'ignorent jusqu'au choix du vendeur.
 */
export async function registerAiProposalMedia(
  supabase: ServiceClient,
  params: {
    productId: string;
    sellerId: string;
    stored: { objectKey: string; publicUrl: string | null; mimeType: string; sizeBytes: number };
    disclosure: string;
    provider?: string | null;
    model?: string | null;
  },
): Promise<ProductMediaView> {
  // La boutique doit posséder le produit (404 volontaire sinon).
  await loadOwnedProduct(supabase, { productId: params.productId, sellerId: params.sellerId });

  const disclosure = String(params.disclosure ?? "").trim();
  if (disclosure.length < 10) {
    throw new HttpError(
      400,
      "La mention « image générée par IA » est obligatoire pour une proposition.",
    );
  }

  // Position APRÈS les médias existants : même publiée plus tard sans décision
  // explicite, elle ne prendrait pas la place de l'image principale.
  const existing = await listProductMedia(supabase, params.productId, { includeProposals: true });
  const position = existing.reduce((max, item) => Math.max(max, item.position), 0) + 1;

  const { data, error } = await supabase
    .from("product_media")
    .insert({
      product_id: params.productId,
      seller_id: params.sellerId,
      media_type: "image",
      storage_provider: "cloudflare-r2",
      storage_bucket: "public",
      object_key: params.stored.objectKey,
      public_url: params.stored.publicUrl,
      mime_type: params.stored.mimeType,
      size_bytes: Math.max(1, Math.trunc(params.stored.sizeBytes)),
      position,
      is_ai_proposal: true,
      ai_generated: true,
      ai_disclosure: disclosure.slice(0, 300),
      ai_provider: params.provider ?? null,
      ai_model: params.model ?? null,
    })
    .select("*")
    .maybeSingle();

  if (error) {
    throw new HttpError(500, `Enregistrement de la proposition impossible : ${error.message}`);
  }
  if (!data) throw new HttpError(500, "La proposition n'a pas pu être enregistrée.");

  return mapProductMediaRow(data as Row);
}

/**
 * PUBLIE une proposition : le vendeur a choisi de la garder.
 *
 * Elle devient un média normal (elle entre alors dans la galerie) et les colonnes
 * historiques du produit sont resynchronisées. La photo d'origine n'est PAS
 * supprimée : le vendeur peut revenir en arrière.
 */
export async function applyAiProposal(
  supabase: ServiceClient,
  params: { mediaId: string; sellerId: string; makeMain?: boolean },
): Promise<ProductMediaView> {
  const media = await loadOwnedMedia(supabase, {
    mediaId: params.mediaId,
    sellerId: params.sellerId,
  });

  const patch: Record<string, unknown> = { is_ai_proposal: false };
  if (params.makeMain === true) patch.position = 0;

  const { data, error } = await supabase
    .from("product_media")
    .update(patch)
    .eq("id", params.mediaId)
    .select("*")
    .maybeSingle();

  if (error) throw new HttpError(500, `Publication du visuel impossible : ${error.message}`);
  if (!data) throw new HttpError(404, "Média introuvable.");

  if (params.makeMain === true) {
    // Une seule image principale : les autres reculent d'un cran.
    const others = (
      await listProductMedia(supabase, media.productId, { includeProposals: true })
    ).filter((item) => item.id !== params.mediaId && item.mediaType === "image");

    for (const [index, item] of others.entries()) {
      await supabase.from("product_media").update({ position: index + 1 }).eq("id", item.id);
    }
  }

  await syncProductMediaColumns(supabase, media.productId);
  return mapProductMediaRow(data as Row);
}

/**
 * ÉCARTE une proposition : elle quitte la base ET le stockage.
 * La photo d'origine n'a jamais été touchée.
 */
export async function deleteAiProposal(
  supabase: ServiceClient,
  params: { mediaId: string; sellerId: string },
): Promise<{ deleted: boolean; fileRemoved: boolean }> {
  const media = await loadOwnedMedia(supabase, {
    mediaId: params.mediaId,
    sellerId: params.sellerId,
  });

  const { error } = await supabase.from("product_media").delete().eq("id", params.mediaId);
  if (error) {
    throw new HttpError(500, `Suppression de la proposition impossible : ${error.message}`);
  }

  let fileRemoved = false;
  const belongs = objectKeyBelongsTo(media.objectKey, {
    scope: STORAGE_SCOPES.PRODUCT_IMAGE,
    resourceId: media.productId,
  });

  if (belongs) {
    try {
      // On rapporte le RÉSULTAT réel du stockage, pas une intention.
      fileRemoved = await removeFile({ bucket: "public", objectKey: media.objectKey });
    } catch (cleanupError) {
      console.error("[products] proposition non supprimée du stockage:", cleanupError);
    }
  }

  return { deleted: true, fileRemoved };
}
