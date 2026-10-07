/**
 * IBXpress – Transfert d'argent entre deux personnes.
 *
 * POST /api/wallet/transfers  { to, amount, memo? }
 *   → débite le solde DISPONIBLE de l'appelant et crédite celui du destinataire,
 *     dans la MÊME transaction du registre. Aucune commission, aucun retrait :
 *     l'argent reste sur IBXpress et change seulement de propriétaire.
 *
 * Le destinataire est désigné par son e-mail ou son téléphone. Le compte d'en face
 * n'est JAMAIS renvoyé en clair : seul son nom et un contact masqué sortent d'ici.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";
import { maskRecipient } from "../../../lib/wallet/transferPolicy";
import { transferToUser } from "../../../lib/wallet/transferService";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const body = await readJsonBody(request);
    const supabase = createServiceClient();

    const identifier = typeof body.to === "string" ? body.to.trim() : "";
    if (identifier.length === 0) {
      return jsonError(400, "Indiquez l'e-mail ou le numéro du destinataire.");
    }

    const result = await transferToUser(supabase, {
      fromUserId: user.id,
      identifier,
      amount: Number(body.amount),
      memo: typeof body.memo === "string" ? body.memo : null,
      /** Le PIN est vérifié côté serveur : le client ne peut pas le contourner. */
      pin: body.pin,
    });

    if (!result.ok || !result.recipient) {
      return jsonError(400, result.errors.join(" "), { errors: result.errors });
    }

    return jsonOk({
      amount: result.amount,
      transactionId: result.transactionId,
      availableAfter: result.availableAfter,
      recipient: {
        name: result.recipient.displayName,
        contact: maskRecipient(identifier, identifier.includes("@") ? "email" : "phone"),
      },
      message:
        `Transfert envoyé : ${result.amount.toLocaleString("fr-FR")} FCFA à `
        + `${result.recipient.displayName}. Votre solde disponible est maintenant de `
        + `${result.availableAfter.toLocaleString("fr-FR")} FCFA.`,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
