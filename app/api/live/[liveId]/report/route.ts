/**
 * IBXpress – Live shopping : « Signaler ce live ».
 *
 * POST /api/live/{liveId}/report   { reason, details? }
 * Un compte connecte est preferé (le signalement est alors tracable), mais un
 * visiteur peut aussi signaler : dans ce cas la pression est limitee par IP
 * (5 signalements par heure) pour eviter le sabotage d'un live.
 *
 * Le compteur `reported_count` ALERTE l'administration ; il ne coupe rien
 * automatiquement (pas de censure par robot).
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, getRequestUser } from "../../../../lib/supabaseServer";
import { isUuid, REPORT_REASONS } from "../../../../lib/live/policy";
import { clientIpFromRequest, consumeRateLimit, rateLimitKey } from "../../../../lib/live/rateLimit";
import { reportLive } from "../../../../lib/live/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ liveId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { liveId } = await context.params;
    if (!isUuid(liveId)) return jsonError(400, "Identifiant de live invalide.");

    const user = await getRequestUser(request);
    const ip = clientIpFromRequest(request);
    const supabase = createServiceClient();

    // Compteur PARTAGÉ (base) : 20 signalements/heure par compte, 5/heure par IP
    // anonyme. Fonctionne à l'identique sur Vercel et sur un serveur classique.
    const allowed = await consumeRateLimit(
      supabase,
      rateLimitKey(user ? "live-report-user" : "live-report-ip", user ? user.id : ip),
      user ? 20 : 5,
      60 * 60 * 1000,
    );
    if (!allowed) {
      return jsonError(429, "Trop de signalements envoyés. Réessayez plus tard.");
    }

    const payload = await readJsonBody(request);
    const reason = typeof payload.reason === "string" ? payload.reason : "";
    if (!(REPORT_REASONS as readonly string[]).includes(reason)) {
      return jsonError(400, "Choisissez un motif de signalement.");
    }

    const result = await reportLive(supabase, {
      liveId,
      reporterId: user?.id ?? null,
      reason,
      details: payload.details,
    });

    return jsonOk(result, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
