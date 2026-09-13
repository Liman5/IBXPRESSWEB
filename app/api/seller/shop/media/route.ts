/**
 * IBXpress – Médias publics de la boutique (§9).
 *
 * POST /api/seller/shop/media
 *   { kind: "banner" | "logo" | "gallery", objectKey, replaceIndex? }
 *
 * Enregistre dans `seller_shop_settings` une bannière, un logo ou une photo de
 * galerie stockés dans le bucket PUBLIC `IBXpress Storage`
 * (`shops/{sellerId}/banners|logos|gallery/…`).
 *
 * Le vendeur est déduit de la session et la clé d'objet doit appartenir à son
 * dossier : un vendeur ne peut pas publier le fichier d'un autre.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireSeller } from "../../../../lib/supabaseServer";
import { STORAGE_SCOPES, objectKeyBelongsTo, verifyUploadedFile } from "../../../../lib/storage";
import { loadShopSettings } from "../../../../lib/seller/shopService";

export const dynamic = "force-dynamic";

const KINDS = {
  banner: STORAGE_SCOPES.SHOP_BANNER,
  logo: STORAGE_SCOPES.SHOP_LOGO,
  gallery: STORAGE_SCOPES.SHOP_GALLERY,
} as const;

type ShopMediaKind = keyof typeof KINDS;

export async function POST(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const payload = await readJsonBody(request);

    const kind = typeof payload.kind === "string" ? (payload.kind as ShopMediaKind) : "banner";
    if (!Object.prototype.hasOwnProperty.call(KINDS, kind)) {
      return jsonError(400, "Type de média de boutique inconnu (banner, logo ou gallery).");
    }

    const objectKey = typeof payload.objectKey === "string" ? payload.objectKey : "";
    if (!objectKey) return jsonError(400, "Fichier manquant.");

    const scope = KINDS[kind];
    if (!objectKeyBelongsTo(objectKey, { scope, resourceId: sellerId })) {
      return jsonError(400, "Ce fichier n'appartient pas à votre boutique.");
    }

    // Vérification réelle dans le stockage (taille/type lus depuis R2).
    const stored = await verifyUploadedFile({ bucket: "public", objectKey });

    const supabase = createServiceClient();
    const shop = await loadShopSettings(supabase, sellerId);

    const update: Record<string, unknown> = {};

    if (kind === "banner") {
      update.banner_url = stored.publicUrl;
    } else if (kind === "logo") {
      update.logo_url = stored.publicUrl;
    }

    if (kind === "gallery") {
      const index = Number(payload.replaceIndex);
      const photos = [...shop.shopPhotos];
      if (Number.isInteger(index) && index >= 0 && index < 6) {
        photos[index] = stored.publicUrl ?? "";
      } else {
        // Première place libre, sinon on refuse (6 photos maximum).
        const free = photos.findIndex((item) => !item || item.length === 0);
        if (free === -1) {
          if (photos.length >= 6) {
            return jsonError(400, "Six photos maximum : remplacez une photo existante.");
          }
          photos.push(stored.publicUrl ?? "");
        } else {
          photos[free] = stored.publicUrl ?? "";
        }
      }
      update.shop_photos = photos.filter((item) => item && item.length > 0);
    }

    if (Object.keys(update).length === 0) {
      return jsonError(400, "Aucune modification à appliquer.");
    }

    const { error } = await supabase
      .from("seller_shop_settings")
      .update(update)
      .eq("seller_id", sellerId);

    if (error) return jsonError(500, `Enregistrement impossible : ${error.message}`);

    const refreshed = await loadShopSettings(supabase, sellerId);
    return jsonOk({ kind, publicUrl: stored.publicUrl, shop: refreshed }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
