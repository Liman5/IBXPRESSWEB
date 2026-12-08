/**
 * IBXpress – Administration : visuel de la page INTERNATIONALE.
 *
 * POST /api/admin/international/asset   { dataUrl: "data:image/png;base64,…" }
 *   → { url }   (fichier réellement écrit dans le stockage public)
 *
 * POURQUOI CETTE ROUTE : le téléversement direct navigateur → stockage exigeait
 * une autorisation supplémentaire (`scope`) et échouait (400/403). Ici, le
 * navigateur réduit l'image puis l'envoie en base64 : le SERVEUR l'écrit dans le
 * bucket public et renvoie une URL normale — que l'app mobile affiche à coup sûr
 * (contrairement aux data URL, que `expo-image` n'affiche pas).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { requireAdmin } from "../../../../lib/supabaseServer";
import { putObject } from "../../../../lib/storage/r2Client";
import { publicUrlFor } from "../../../../lib/storage/service";

/** Bucket PUBLIC du stockage (visuels affichés publiquement). */
const PUBLIC_BUCKET = "public";

export const dynamic = "force-dynamic";

const MAX_BYTES = 3 * 1024 * 1024;
const ALLOWED = ["image/png", "image/jpeg", "image/webp"];

export async function POST(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const payload = await readJsonBody(request);

    const dataUrl = typeof payload.dataUrl === "string" ? payload.dataUrl : "";
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) return jsonError(400, "Image invalide : formats acceptés PNG, JPEG, WebP.");

    const mimeType = match[1];
    if (!ALLOWED.includes(mimeType)) return jsonError(400, "Format d'image non accepté.");

    const bytes = Buffer.from(match[2], "base64");
    if (bytes.length === 0) return jsonError(400, "Image vide.");
    if (bytes.length > MAX_BYTES) return jsonError(413, "Image trop lourde (3 Mo maximum).");

    const extension = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
    const objectKey = `international/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;

    await putObject({
      bucket: PUBLIC_BUCKET,
      objectKey,
      body: new Uint8Array(bytes),
      mimeType,
    });

    const rawUrl = publicUrlFor(PUBLIC_BUCKET as never, objectKey);
    if (!rawUrl) return jsonError(500, "Adresse publique du stockage indisponible.");

    /*
     * URL ABSOLUE OBLIGATOIRE : si la configuration ne contient que le domaine
     * (« pub-xxxx.r2.dev »), l'URL obtenue n'a pas de schéma et le navigateur
     * répond `net::ERR_INVALID_URL`. On force donc https:// et on nettoie les
     * doubles slashs.
     */
    const url = `https://${rawUrl.replace(/^https?:\/\//i, "").replace(/\/{2,}/g, "/")}`;

    return jsonOk({ url, objectKey, sizeBytes: bytes.length });
  } catch (error) {
    return handleApiError(error);
  }
}
