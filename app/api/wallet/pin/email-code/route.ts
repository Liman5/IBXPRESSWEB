/**
 * IBXpress – Code de vérification par e-mail (changement / désactivation du PIN).
 *
 * POST /api/wallet/pin/email-code  {} → envoie un code à 6 chiffres à l'adresse du
 * compte. Aucun paramètre : l'e-mail vient de la SESSION, jamais du navigateur
 * (sinon n'importe qui pourrait faire envoyer un code à l'adresse qu'il choisit).
 */

import { handleApiError, jsonError, jsonOk } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import { getPinState, sendPinChangeCode } from "../../../../lib/wallet/pinService";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();

    const state = await getPinState(supabase, user.id);
    if (!state.enabled) {
      return jsonError(
        409,
        "Aucun code PIN n'est activé : il n'y a rien à vérifier par e-mail.",
      );
    }
    if (state.locked) {
      return jsonError(
        429,
        `Trop d'essais sur votre code PIN. Réessayez après ${
          state.lockedUntil ? new Date(state.lockedUntil).toLocaleTimeString("fr-FR") : "15 minutes"
        }.`,
      );
    }

    // Nom affiché dans l'e-mail : lu dans le profil, jamais fourni par le client.
    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle();

    const result = await sendPinChangeCode(supabase, {
      userId: user.id,
      email: user.email,
      fullName: (profile?.full_name as string | null) ?? null,
    });

    if (!result.ok) return jsonError(503, result.message);
    return jsonOk({ sent: true, message: result.message });
  } catch (error) {
    return handleApiError(error);
  }
}
