/**
 * IBXpress – Médias d'un produit (§7, §8).
 *
 * GET    : liste des médias enregistrés (images + vidéo).
 * POST   : enregistre un média APRÈS vérification réelle du fichier dans R2.
 *          { objectKey, mediaType: "image" | "video", durationSeconds? }
 * DELETE : supprime un média (?mediaId=…) — ligne en base puis fichier du bucket.
 *
 * Le vendeur est déduit de la session. La clé d'objet doit appartenir au produit
 * (`products/{productId}/images|videos/…`) : impossible d'enregistrer le fichier
 * d'un autre vendeur en modifiant l'identifiant.
 */

import { getQueryParam, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import { createServiceClient, requireSeller } from "../../../../../lib/supabaseServer";
import {
  deleteProductMedia,
  listProductMedia,
  loadOwnedProduct,
  registerProductMedia,
} from "../../../../../lib/products/productMediaService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ productId: string }>;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { productId } = await context.params;
    if (!UUID_RE.test(productId)) return jsonError(400, "Identifiant de produit invalide.");

    const { sellerId } = await requireSeller(request);
    const supabase = createServiceClient();
    await loadOwnedProduct(supabase, { productId, sellerId });

    const media = await listProductMedia(supabase, productId);
    return jsonOk({ media });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { productId } = await context.params;
    if (!UUID_RE.test(productId)) return jsonError(400, "Identifiant de produit invalide.");

    const { sellerId } = await requireSeller(request);
    const payload = await readJsonBody(request);

    const objectKey = typeof payload.objectKey === "string" ? payload.objectKey : "";
    if (!objectKey) return jsonError(400, "Fichier manquant.");

    const thumbnailObjectKey =
      typeof payload.thumbnailObjectKey === "string" ? payload.thumbnailObjectKey : null;

    const mediaType = payload.mediaType === "video" ? "video" : "image";
    const durationSeconds =
      payload.durationSeconds === null || payload.durationSeconds === undefined
        ? null
        : Number(payload.durationSeconds);

    const supabase = createServiceClient();
    await loadOwnedProduct(supabase, { productId, sellerId });

    const media = await registerProductMedia(supabase, {
      productId,
      sellerId,
      objectKey,
      thumbnailObjectKey,
      mediaType,
      durationSeconds,
    });

    return jsonOk({ media, mediaList: await listProductMedia(supabase, productId) }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { productId } = await context.params;
    if (!UUID_RE.test(productId)) return jsonError(400, "Identifiant de produit invalide.");

    const mediaId = getQueryParam(request, "mediaId");
    if (!mediaId || !UUID_RE.test(mediaId)) return jsonError(400, "Identifiant de média invalide.");

    const { sellerId } = await requireSeller(request);
    const supabase = createServiceClient();

    const result = await deleteProductMedia(supabase, { productId, sellerId, mediaId });
    return jsonOk({ deleted: result.deleted, mediaList: await listProductMedia(supabase, productId) });
  } catch (error) {
    return handleApiError(error);
  }
}
