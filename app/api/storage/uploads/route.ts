import {createHash} from "node:crypto";
/**
 * IBXpress – Stockage : autorisation d'upload (§12).
 *
 * POST /api/storage/uploads
 *   { scope, resourceId?, mimeType, sizeBytes }
 *   → { ticket: { bucket, objectKey, uploadUrl, headers, publicUrl, … } }
 *
 * Le client envoie ensuite le fichier DIRECTEMENT au stockage avec `uploadUrl`
 * (PUT) : le contenu ne transite pas par Next.js. Aucune écriture en base n'est
 * faite ici : l'enregistrement est vérifié dans un second appel
 * (`/api/seller/products/{id}/media`, etc.), qui relit la taille réelle du
 * fichier dans R2.
 *
 * SÉCURITÉ : le bucket est imposé par la politique du scope ; le propriétaire est
 * toujours déduit de la session (jamais du corps de la requête).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireDriver, requireSeller, requireUser } from "../../../lib/supabaseServer";
import {
  STORAGE_SCOPES,
  bucketForScope,
  getStorageStatus,
  isKnownScope,
  objectKeyBelongsTo,
  prepareUpload,
  removeFile,
  validateProductVideo,
  type StorageScope,
} from "../../../lib/storage";
import { loadOwnedProduct } from "../../../lib/products/productMediaService";
import { loadConversationAccess } from "../../../lib/chat/service";
import { loadSellerIdForUser } from "../../../lib/delivery/missionService";
import { HttpError } from "../../../lib/http";

export const dynamic = "force-dynamic";

/** Scopes réservés au vendeur, au livreur ou à l'administration. */
const SELLER_SCOPES: StorageScope[] = [
  STORAGE_SCOPES.PRODUCT_IMAGE,
  STORAGE_SCOPES.PRODUCT_VIDEO,
  STORAGE_SCOPES.SHOP_BANNER,
  STORAGE_SCOPES.SHOP_LOGO,
  STORAGE_SCOPES.SHOP_GALLERY,
  STORAGE_SCOPES.SELLER_AVATAR,
  STORAGE_SCOPES.SELLER_DOCUMENT,
];
const DRIVER_SCOPES: StorageScope[] = [
  STORAGE_SCOPES.DRIVER_DOCUMENT,
  STORAGE_SCOPES.ORDER_PROOF,
];

export async function GET(): Promise<Response> {
  // État du stockage : sert au front pour afficher ce qui manque (sans secret).
  return jsonOk({ storage: getStorageStatus() });
}

/**
 * RETIRE un fichier qui vient d'être envoyé (avant tout enregistrement).
 *
 * Sert quand une photo importée est finalement écartée : sans cette route, le
 * fichier resterait dans R2 sans que personne ne le référence — un orphelin
 * facturé. Aucune ligne n'existe en base à ce stade : c'est donc le seul moyen
 * de nettoyer.
 *
 * SÉCURITÉ : le dossier attendu est déduit de la SESSION (`banners/{userId}/…`).
 * Chacun ne peut donc retirer que ses propres fichiers : un vendeur ne peut pas
 * supprimer le visuel d'un autre.
 */
export async function DELETE(request: Request): Promise<Response> {
  try {
    const payload = await readJsonBody(request);
    const scope = payload.scope;

    if (!isKnownScope(scope)) return jsonError(400, "Type de fichier non géré.");

    const objectKey = typeof payload.objectKey === "string" ? payload.objectKey.trim() : "";
    if (!objectKey) return jsonError(400, "Fichier non précisé.");

    const user = await requireUser(request);

    if (!objectKeyBelongsTo(objectKey, { scope, resourceId: user.id })) {
      throw new HttpError(403, "Ce fichier ne vous appartient pas.");
    }

    const removed = await removeFile({ bucket: bucketForScope(scope), objectKey });
    if (removed === false) {
      // Le stockage a refusé : on le dit, on ne prétend pas avoir supprimé.
      return jsonError(503, "Le stockage a refusé la suppression. Réessayez.");
    }

    return jsonOk({ removed: true, message: "Fichier retiré du stockage." });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const payload = await readJsonBody(request);
    const scope = payload.scope;

    if (!isKnownScope(scope)) {
      return jsonError(400, "Type de fichier non géré.");
    }

    const mimeType = typeof payload.mimeType === "string" ? payload.mimeType : "";
    const declaredSize = Number(payload.sizeBytes);
    /*
     * TAILLE INCONNUE (0) : certains appareils n'arrivent pas à mesurer un
     * enregistrement audio avant l'envoi. Pour les pièces jointes de chat, on
     * signe alors avec le PLAFOND du scope : la taille réelle est relue dans R2
     * au moment de créer le message, et la limite du type y est appliquée.
     * Refuser ici bloquait tout vocal sur ces appareils.
     */
    const sizeBytes =
      Number.isFinite(declaredSize) && declaredSize > 0
        ? declaredSize
        : scope === STORAGE_SCOPES.CHAT_ATTACHMENT
          ? 25 * 1024 * 1024
          : declaredSize;

    // Vidéo produit : la limite de 30 secondes est vérifiée AVANT de signer.
    if (scope === STORAGE_SCOPES.PRODUCT_VIDEO) {
      const video = validateProductVideo({
        mimeType,
        sizeBytes,
        durationSeconds: payload.durationSeconds,
      });
      if (!video.ok) return jsonError(400, "Vidéo refusée.", video.errors);
    }

    const supabase = createServiceClient();

    // ── Propriétaire déduit de la SESSION, jamais du corps de la requête ──────
    let voiceKey:string|undefined;
    let resourceId: string;
    let slug: string | null = null;

    if (SELLER_SCOPES.includes(scope)) {
      const seller = await requireSeller(request);

      if (scope === STORAGE_SCOPES.PRODUCT_IMAGE || scope === STORAGE_SCOPES.PRODUCT_VIDEO) {
        const productId = typeof payload.productId === "string" ? payload.productId : "";
        // Le produit doit appartenir au vendeur connecté.
        await loadOwnedProduct(supabase, { productId, sellerId: seller.sellerId });
        resourceId = productId;
      } else {
        // Bannière, logo, galerie, avatar, document vendeur : dossier du vendeur.
        resourceId = seller.sellerId;
      }
    } else if (DRIVER_SCOPES.includes(scope)) {
      const driver = await requireDriver(request);
      resourceId = driver.driverId;
    } else if (scope === STORAGE_SCOPES.PROFILE_AVATAR) {
      // Photo de profil : le dossier est celui de l'utilisateur connecté.
      const user = await requireUser(request);
      resourceId = user.id;
    } else if (scope === STORAGE_SCOPES.CHAT_ATTACHMENT) {
      /**
       * Image d'une conversation : le dossier est celui du FIL
       * (`chat/{conversationId}/…`). Seuls les participants peuvent y déposer une
       * image — l'appartenance est vérifiée ici, comme partout ailleurs.
       */
      const user = await requireUser(request);
      const conversationId = typeof payload.conversationId === "string" ? payload.conversationId.trim() : "";
      if (!conversationId) return jsonError(400, "Conversation concernée manquante.");

      await loadConversationAccess(supabase, conversationId, user.id);

      resourceId = conversationId;
      if(typeof payload.voiceNonce==="string" && /^[a-f0-9-]{36}$/i.test(payload.voiceNonce)&&mimeType.startsWith("audio/")) voiceKey=createHash("sha256").update(user.id+":"+payload.voiceNonce).digest("hex").slice(0,32);
    } else if (scope === STORAGE_SCOPES.DISPUTE_FILE) {
      // Pièces jointes d'un litige : réservées aux PARTIES de la livraison
      // (acheteur, vendeur concerné, livreur assigné) ou à l'administration.
      const user = await requireUser(request);
      const deliveryId = typeof payload.deliveryId === "string" ? payload.deliveryId : "";
      if (!deliveryId) return jsonError(400, "Livraison concernée manquante.");

      const { data: delivery, error: deliveryError } = await supabase
        .from("delivery_orders")
        .select("id, buyer_id, seller_id, driver_id")
        .eq("id", deliveryId)
        .maybeSingle();
      if (deliveryError) {
        return jsonError(500, "Vérification de la livraison impossible.");
      }
      if (!delivery) return jsonError(404, "Livraison introuvable.");

      const sellerId = await loadSellerIdForUser(supabase, user.id);
      let isParty = String(delivery.buyer_id) === user.id;

      if (!isParty && sellerId && String(delivery.seller_id) === sellerId) isParty = true;

      if (!isParty && delivery.driver_id) {
        const { data: driver } = await supabase
          .from("delivery_drivers")
          .select("user_id")
          .eq("id", String(delivery.driver_id))
          .maybeSingle();
        if (driver && String(driver.user_id) === user.id) isParty = true;
      }

      if (!isParty) {
        const admin = await supabase
          .from("admins")
          .select("id, is_active")
          .eq("user_id", user.id)
          .maybeSingle();
        isParty = Boolean(admin.data && admin.data.is_active === true);
      }

      if (!isParty) throw new HttpError(403, "Vous ne faites pas partie de ce litige.");
      resourceId = deliveryId;
    } else if (scope === STORAGE_SCOPES.BANNER_IMAGE) {
      /**
       * Visuel d'une CAMPAGNE PUBLICITAIRE : toute personne connectée peut
       * préparer sa bannière (le paiement et la validation viennent ensuite).
       * Le dossier est celui de la personne : aucun mélange entre comptes.
       */
      const user = await requireUser(request);
      resourceId = user.id;
    } else if (scope === STORAGE_SCOPES.BLOG_IMAGE) {
      /**
       * Visuel d'un ARTICLE DU BLOG : réservé à l'administration. Le fichier part
       * dans `blog/` du bucket PUBLIC (il s'affiche sur `/blog`), mais personne
       * d'autre qu'un administrateur ne peut en déposer.
       */
      const user = await requireUser(request);
      const admin = await supabase
        .from("admins")
        .select("id, is_active")
        .eq("user_id", user.id)
        .maybeSingle();
      if (!admin.data || admin.data.is_active !== true) {
        throw new HttpError(403, "Le blog est réservé à l'administration IBXpress.");
      }
      resourceId = user.id;
    } else {
      // `admin_file` : réservé à l'administration.
      const user = await requireUser(request);
      const admin = await supabase
        .from("admins")
        .select("id, is_active")
        .eq("user_id", user.id)
        .maybeSingle();
      if (!admin.data || admin.data.is_active !== true) {
        throw new HttpError(403, "Réservé à l'administration IBXpress.");
      }
      resourceId = user.id;
    }

    const ticket = await prepareUpload({voiceKey,
      scope,
      resourceId,
      slug,
      mimeType,
      sizeBytes,
    });

    return jsonOk({ ticket }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
