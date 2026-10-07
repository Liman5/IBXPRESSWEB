/**
 * IBXpress – Vérification du code PIN avant une opération du portefeuille.
 *
 * POST /api/wallet/pin/verify  { pin }
 *
 * L'écran s'en sert pour confirmer le code AVANT d'envoyer un retrait ou un
 * transfert : l'utilisateur reçoit un refus clair sans qu'une demande soit créée.
 * Le serveur revérifie de toute façon le PIN au moment de l'opération : cette
 * route est un CONFORT, jamais une garantie (le client ne décide de rien).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { verifyPinForOperation } from "../../../../lib/wallet/pinService";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const body = await readJsonBody(request);
    const supabase = createServiceClient();

    const result = await verifyPinForOperation(supabase, { userId: user.id, pin: body.pin });

    if (!result.ok) {
      return jsonError(403, result.message, { lockedUntil: result.lockedUntil });
    }

    return jsonOk({ verified: true, message: "Code PIN confirmé." });
  } catch (error) {
    return handleApiError(error);
  }
}
