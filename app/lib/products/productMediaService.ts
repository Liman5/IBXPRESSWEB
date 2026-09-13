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

type Row = Record<string, unknown>;

export interface ProductMediaView {
  id: string;
  productId: string;
  mediaType: "image" | "video";
  objectKey: string;
  publicUrl: string | null;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number | null;
  position: number;
  createdAt: string | null;
}

export function mapProductMediaRow(row: Row): ProductMediaView {
  return {
    id: String(row.id),
    productId: String(row.product_id),
    mediaType: row.media_type === "video" ? "video" : "image",
    objectKey: String(row.object_key),
    publicUrl: typeof row.public_url === "string" ? row.public_url : null,
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes ?? 0),
    durationSeconds: row.duration_seconds === null || row.duration_seconds === undefined
      ? null
      : Number(row.duration_seconds),
    position: Number(row.position ?? 0),
    createdAt: typeof row.created_at === "string" ? row.created_at : null,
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

export async function listProductMedia(
  supabase: ServiceClient,
  productId: string,
): Promise<ProductMediaView[]> {
  const { data, error } = await supabase
    .from("product_media")
    .select("*")
    .eq("product_id", productId)
    .order("media_type", { ascending: true })
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) throw new HttpError(500, `Lecture des médias impossible : ${error.message}`);
  return ((data ?? []) as Row[]).map(mapProductMediaRow);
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
): Promise<{ deleted: boolean }> {
  const { data, error } = await supabase
    .from("product_media")
    .select("id, product_id, seller_id, object_key")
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

  await removeFile({ bucket: "public", objectKey: String(data.object_key) });
  await syncProductMediaColumns(supabase, params.productId);
  return { deleted: true };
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

  const media = await listProductMedia(supabase, params.productId);
  const objectKeys = media
    .filter((item) => item.mediaType === "image" || item.mediaType === "video")
    .map((item) => item.objectKey)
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
      await removeFile({ bucket: "public", objectKey });
      filesRemoved += 1;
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
