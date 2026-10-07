/**
 * IBXpress – Chat marketplace : accès aux images d'une conversation.
 *
 * GET /api/chat/attachments?key=chat/{conversationId}/{fichier}.jpg
 *   → { url, expiresInSeconds } : URL SIGNÉE de courte durée (5 min).
 *
 * Les images de chat vivent dans le bucket PRIVÉ du stockage : aucun lien
 * public n'est stocké en base. Le serveur vérifie que l'appelant participe bien
 * à la conversation désignée par la clé avant de signer quoi que ce soit.
 *
 * (Le client demande l'URL puis l'affiche — un `<img src>` direct ne porterait
 * pas le jeton de session.)
 */

import { handleApiError, jsonError, jsonOk } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { signChatAttachment } from "../../../lib/chat/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);

    const url = new URL(request.url);
    const objectKey = (url.searchParams.get("key") ?? "").trim();
    if (objectKey.length === 0) return jsonError(400, "Clé de fichier manquante.");

    const supabase = createServiceClient();
    const signed = await signChatAttachment(supabase, objectKey, user.id);

    return jsonOk(signed);
  } catch (error) {
    return handleApiError(error);
  }
}
