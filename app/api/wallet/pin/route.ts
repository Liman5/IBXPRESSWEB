/**
 * IBXpress – Code PIN du portefeuille : activation, changement, désactivation.
 *
 * GET    /api/wallet/pin  → état (activé ? verrouillé ?) — jamais le code
 * POST   /api/wallet/pin  { newPin, currentPin? } → activer / changer
 * DELETE /api/wallet/pin  { pin }                 → désactiver
 *
 * Le PIN est VOLONTAIRE : activé, il est exigé à chaque retrait et à chaque
 * transfert. Le format (4 à 6 chiffres, pas de 1111 ni de 1234) est validé ici ;
 * le hachage (scrypt) et le verrouillage anti-force brute sont côté serveur/base.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { describePinState } from "../../../lib/wallet/pin";
import { disablePin, getPinState, setPin } from "../../../lib/wallet/pinService";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const supabase = createServiceClient();
    const state = await getPinState(supabase, user.id);

    return jsonOk({ pin: state, message: describePinState(state) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const body = await readJsonBody(request);
    const supabase = createServiceClient();

    const current = await getPinState(supabase, user.id);
    const result = await setPin(supabase, {
      userId: user.id,
      newPin: body.newPin,
      currentPin: body.currentPin,
      /** Code reçu par e-mail : exigé pour CHANGER un PIN existant. */
      emailCode: body.emailCode,
      hasExisting: current.enabled,
    });

    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const body = await readJsonBody(request);
    const supabase = createServiceClient();

    const current = await getPinState(supabase, user.id);
    if (!current.enabled) {
      return jsonError(409, "Aucun code PIN n'est activé sur ce portefeuille.");
    }

    const result = await disablePin(supabase, {
      userId: user.id,
      pin: body.pin,
      /** Désactiver exige aussi un code reçu par e-mail. */
      emailCode: body.emailCode,
    });
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
