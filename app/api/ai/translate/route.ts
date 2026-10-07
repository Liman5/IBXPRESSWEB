/**
 * IBXpress – IA : traduction a la demande (premiere fonction de l'AI Core).
 *
 * GET  /api/ai/translate
 *   → langues proposees (bouton « Traduire »).
 *
 * POST /api/ai/translate   { text, target, source? }
 *   → traduction, ou `status` + `reason` quand rien n'a pu etre fait.
 *
 * POURQUOI ICI ET PAS DANS L'APPLICATION
 *   Le mobile et le navigateur n'appellent JAMAIS un fournisseur d'IA : les cles
 *   restent sur le serveur, et c'est l'AI Core qui choisit le modele, verifie le
 *   budget et journalise l'appel. Cette route ne fait que recevoir la demande et
 *   renvoyer la reponse.
 *
 * La traduction est DEMANDEE, jamais automatique : un 200 ne signifie donc pas
 * « traduit » — `status` et `reason` disent ce qui s'est reellement passe.
 */

import { AI_LANGUAGES } from "../../../lib/ai/constants";
import { translateText } from "../../../lib/ai/translations";
import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../lib/http";
import { createServiceClient, requireUser } from "../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return jsonOk({ languages: AI_LANGUAGES });
}

export async function POST(request: Request): Promise<Response> {
  try {
    // L'identite vient TOUJOURS de la session : jamais du corps de la requete.
    const user = await requireUser(request);
    const body = await readJsonBody(request);

    const text = typeof body.text === "string" ? body.text : "";
    if (text.trim().length === 0) throw new HttpError(400, "Indiquez le texte à traduire.");

    const result = await translateText({
      supabase: createServiceClient(),
      text,
      target: typeof body.target === "string" ? body.target : "",
      source: typeof body.source === "string" && body.source.trim().length > 0 ? body.source : null,
      userId: user.id,
      surface: body.surface === "mobile" ? "mobile" : "web",
    });

    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
