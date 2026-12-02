/**
 * IBXpress – IBX AI : ENVOI DES PHOTOS LOCALES AU STOCKAGE (R2).
 *
 * POST /api/ibx-ai/attachments
 *   { files: [{ mimeType, dataBase64 }] }   (1 à 4 images)
 *   → { urls: ["https://…/products/{sellerId}/images/….jpg", …] }
 *
 * QUAND CETTE ROUTE EST-ELLE APPELÉE ?
 *   UNIQUEMENT AU MOMENT DE LA CONFIRMATION d'une création/modification de fiche.
 *   Tant que le vendeur compose son brouillon (ajout, retrait, remplacement de
 *   photos), les fichiers restent LOCAUX sur son appareil : aucun octet n'est
 *   écrit dans R2. Puis, à l'approbation, le client envoie ici les seules photos
 *   conservées, reçoit leurs URLs publiques et les transmet à
 *   `/api/ibx-ai/actions` — Supabase n'enregistre que ces références URL.
 *
 * Rien n'est stocké en base (aucun binaire, aucun base64) et aucune URL n'est
 * inventée : ce sont de vrais fichiers du stockage IBXpress.
 *
 * SÉCURITÉ
 *   * identité = session serveur ; rôle vendeur exigé ;
 *   * type MIME imposé ET vérifié par la signature binaire du fichier ;
 *   * taille bornée par image (5,6 Mo de base64 ≈ 4 Mo) ;
 *   * le dossier de destination est déduit de la SESSION (`sellerId`), donc un
 *     vendeur ne peut jamais écrire dans l'espace d'un autre.
 */

import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../lib/http";
import { loadIbxAiSession } from "../../../lib/ibx-ai/context/session";
import { assertIbxAiEnabled } from "../../../lib/ibx-ai/flags";
import { assertIbxAiOperational } from "../../../lib/ibx-ai/settings";
import { requireSellerContext } from "../../../lib/ibx-ai/tools/guards";
import {
  isRealImageOfMime,
  isVisionMime,
  VISION_MAX_BASE64,
  VISION_MIN_BASE64,
} from "../../../lib/ibx-ai/vision";
import { STORAGE_SCOPES, uploadFile } from "../../../lib/storage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** 4 images par message : assez pour une fiche, sans saturer la conversation. */
const MAX_FILES = 4;

export async function POST(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const session = await loadIbxAiSession(request);
    await assertIbxAiOperational(session.supabase, "write");

    /* Réservé aux vendeurs : un acheteur n'a pas de fiche produit à illustrer. */
    const sellerId = requireSellerContext(session);

    const body = await readJsonBody(request);
    const files = Array.isArray(body.files) ? body.files : [];
    if (files.length === 0) throw new HttpError(400, "Aucune image reçue.");
    if (files.length > MAX_FILES) {
      throw new HttpError(400, `${MAX_FILES} images maximum par message.`);
    }

    const urls: string[] = [];

    for (const entry of files) {
      const file = entry as { mimeType?: unknown; dataBase64?: unknown };
      const mimeType = file.mimeType;
      const dataBase64 = typeof file.dataBase64 === "string" ? file.dataBase64 : "";

      if (!isVisionMime(mimeType)) {
        throw new HttpError(400, "Format non accepté : JPEG, PNG ou WebP uniquement.");
      }
      if (dataBase64.length < VISION_MIN_BASE64) {
        throw new HttpError(400, "Fichier vide ou illisible.");
      }
      if (dataBase64.length > VISION_MAX_BASE64) {
        throw new HttpError(413, "Image trop lourde (4 Mo maximum par image).", {
          code: "image_too_large",
        });
      }
      /* Le type annoncé doit correspondre au CONTENU réel du fichier. */
      if (!isRealImageOfMime(dataBase64, mimeType)) {
        throw new HttpError(400, "Le fichier ne correspond pas à une image valide.");
      }

      const bytes = Buffer.from(dataBase64, "base64");

      const stored = await uploadFile({
        scope: STORAGE_SCOPES.PRODUCT_IMAGE,
        /* Dossier déduit de la SESSION : jamais d'un identifiant fourni. */
        resourceId: sellerId,
        body: bytes,
        mimeType,
        sizeBytes: bytes.byteLength,
      });

      /* Sans URL publique, le fichier n'est pas exploitable : on refuse. */
      if (!stored.publicUrl) {
        throw new HttpError(502, "L'image n'a pas pu être publiée dans le stockage.");
      }
      urls.push(stored.publicUrl);
    }

    return jsonOk({ urls });
  } catch (error) {
    return handleApiError(error);
  }
}
