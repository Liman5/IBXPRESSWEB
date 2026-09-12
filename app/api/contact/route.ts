/**
 * IBXpress – formulaire de contact.
 *
 * `POST /api/contact` enregistre RÉELLEMENT le message (table
 * `public.contact_messages`, migration 30). La page web affichait auparavant
 * « Message envoyé ! » sans rien enregistrer : ce n'est plus le cas pour les
 * appelants qui utilisent cette route.
 *
 * `GET /api/contact` (administration) permet de lister les messages avec leur
 * statut de traitement.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../lib/http";
import { createServiceClient, requireAdmin, requireUser } from "../../lib/supabaseServer";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed.slice(0, max);
}

export async function POST(request: Request): Promise<Response> {
  try {
    const payload = await readJsonBody(request);

    const fullName = text(payload.fullName, 120);
    const email = text(payload.email, 160);
    const subject = text(payload.subject, 160);
    const message = text(payload.message, 4000);
    const source = payload.source === "mobile" ? "mobile" : "web";

    const errors: string[] = [];
    if (!fullName) errors.push("Le nom complet est requis.");
    if (!email || !EMAIL_RE.test(email)) errors.push("Adresse e-mail invalide.");
    if (!subject) errors.push("L'objet est requis.");
    if (!message || message.length < 10) errors.push("Le message doit contenir au moins 10 caractères.");

    if (errors.length > 0) return jsonError(400, "Formulaire incomplet.", errors);

    // La session est facultative : un visiteur non connecté peut écrire.
    let userId: string | null = null;
    try {
      const user = await requireUser(request);
      userId = user.id;
    } catch {
      userId = null;
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("contact_messages")
      .insert({
        user_id: userId,
        full_name: fullName,
        email,
        subject,
        message,
        source,
        status: "new",
      })
      .select("id")
      .maybeSingle();

    if (error) return jsonError(500, `Message non enregistré : ${error.message}`);

    return jsonOk({ messageId: data?.id ?? null, received: true }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();

    const { data, error } = await supabase
      .from("contact_messages")
      .select("id, full_name, email, subject, message, source, status, created_at")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) return jsonError(500, `Lecture impossible : ${error.message}`);

    return jsonOk({ messages: data ?? [] });
  } catch (error) {
    return handleApiError(error);
  }
}
