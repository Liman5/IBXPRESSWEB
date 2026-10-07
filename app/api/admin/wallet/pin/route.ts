/**
 * IBXpress – Administration : DÉSACTIVATION du code PIN d'un utilisateur.
 *
 * POST /api/admin/wallet/pin  { userId, reason }
 *
 * SORTIE DE SECOURS : changer son code PIN exige un code reçu par e-mail. Si
 * l'utilisateur n'a plus accès à sa boîte (ou si l'envoi d'e-mails n'est pas
 * configuré), il ne peut plus rien changer — un administrateur peut alors lever
 * la protection, avec un MOTIF ÉCRIT obligatoire, consigné.
 *
 * Aucun administrateur ne peut lire un code PIN : cette route DÉSACTIVE, elle ne
 * révèle jamais rien (le hachage est inutilisable, il n'y a rien à lire).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import { adminDisablePin } from "../../../../lib/wallet/pinService";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function POST(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const body = await readJsonBody(request);
    const supabase = createServiceClient();

    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    if (!UUID_RE.test(userId)) {
      return jsonError(400, "Identifiant d'utilisateur invalide.");
    }

    if (userId === admin.id) {
      return jsonError(
        400,
        "Pour retirer votre propre code PIN, utilisez votre portefeuille : une désactivation administrative de soi-même n'a pas de sens.",
      );
    }

    const result = await adminDisablePin(supabase, {
      userId,
      actorId: admin.id,
      reason: body.reason,
    });

    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
