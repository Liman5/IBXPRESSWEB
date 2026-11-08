/**
 * IBXpress – Stockage : relais serveur pour les pièces jointes de CHAT.
 *
 * POST /api/storage/relay
 *   En-têtes : Authorization, Content-Type, x-ibx-scope, x-ibx-conversation-id,
 *              x-ibx-name (facultatif)
 *   Corps    : les OCTETS du fichier
 *   → { ok, data: { objectKey, mimeType, sizeBytes } }
 *
 * POURQUOI CETTE ROUTE EXISTE (cause mesurée, pas supposée) :
 * le chat stocke ses images et PDF dans le bucket PRIVÉ. Ce bucket n'envoie
 * aucune en-tête CORS (préflight `OPTIONS` → 403 sans
 * `Access-Control-Allow-Origin`), alors que le bucket public, lui, répond
 * correctement. Conséquence : le NAVIGATEUR bloque l'envoi direct (PUT) vers le
 * bucket privé, alors que l'application mobile — qui n'applique pas le CORS —
 * y arrive. La photo échouait donc uniquement sur le site.
 *
 * Le relais fait transiter le fichier par Next.js, qui l'écrit dans R2 avec les
 * droits du serveur : plus de CORS, donc plus de blocage. Il reste un CHEMIN DE
 * SECOURS (le direct reste utilisé quand il fonctionne) et il est borné :
 *   - scope limité aux pièces jointes de chat ;
 *   - 4 Mo maximum (limite de corps d'une fonction Vercel) ;
 *   - appartenance à la conversation vérifiée, comme partout ailleurs.
 *
 * Si la règle CORS du bucket privé est ajoutée dans Cloudflare, l'envoi direct
 * reprend la main automatiquement : aucun code à changer.
 */

import { HttpError, handleApiError, jsonError, jsonOk } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { STORAGE_SCOPES, isKnownScope, uploadFile } from "../../../lib/storage";
import { loadConversationAccess } from "../../../lib/chat/service";

export const dynamic = "force-dynamic";

/** Limite de corps d'une fonction Vercel : au-delà, l'envoi direct est requis. */
export const RELAY_MAX_BYTES = 4 * 1024 * 1024;

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const scope = (request.headers.get("x-ibx-scope") ?? "").trim();
    if (!isKnownScope(scope)) return jsonError(400, "Type de fichier non géré.");
    if (scope !== STORAGE_SCOPES.CHAT_ATTACHMENT) {
      return jsonError(400, "Ce relais ne concerne que les pièces jointes de conversation.");
    }

    const conversationId = (request.headers.get("x-ibx-conversation-id") ?? "").trim();
    if (!conversationId) return jsonError(400, "Conversation concernée manquante.");

    // Mêmes droits que l'envoi direct : seuls les participants du fil.
    await loadConversationAccess(supabase, conversationId, user.id);

    const mimeType = (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (!mimeType) return jsonError(400, "Type de fichier manquant.");

    const declared = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > RELAY_MAX_BYTES) {
      throw new HttpError(
        413,
        "Fichier trop lourd pour le relais (4 Mo). Réduisez l'image ou utilisez l'application mobile.",
      );
    }

    const body = new Uint8Array(await request.arrayBuffer());
    if (body.byteLength === 0) return jsonError(400, "Fichier vide.");

    const stored = await uploadFile({
      scope: STORAGE_SCOPES.CHAT_ATTACHMENT,
      resourceId: conversationId,
      body,
      mimeType,
      sizeBytes: body.byteLength,
      originalName: request.headers.get("x-ibx-name") ?? null,
    });

    return jsonOk({
      objectKey: stored.objectKey,
      mimeType: stored.mimeType,
      sizeBytes: stored.sizeBytes,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
