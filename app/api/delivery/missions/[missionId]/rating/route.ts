/**
 * GET  /api/delivery/missions/{missionId}/rating — état de la note (acheteur)
 * POST /api/delivery/missions/{missionId}/rating — noter le livreur (acheteur)
 *
 * Sécurité : session obligatoire, propriété de la mission et statut `delivered`
 * vérifiés par le SERVICE (pas seulement par l'interface).
 */

import { NextRequest } from "next/server";
import { HttpError } from "../../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../../lib/supabaseServer";
import { loadDriverRating, submitDriverRating } from "../../../../../lib/delivery/driverRatingService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }> | { missionId: string };
}

async function resolveMissionId(context: RouteContext): Promise<string> {
  const params = await context.params;
  const missionId = String(params?.missionId ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(missionId)) throw new HttpError(400, "Identifiant de mission invalide.");
  return missionId;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const user = await requireUser(request);
    const missionId = await resolveMissionId(context);
    const supabase = createServiceClient();

    const view = await loadDriverRating(supabase, { missionId, userId: user.id });
    return Response.json(view, { status: 200 });
  } catch (error) {
    if (error instanceof HttpError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "Note indisponible." }, { status: 500 });
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const user = await requireUser(request);
    const missionId = await resolveMissionId(context);
    const supabase = createServiceClient();

    let payload: unknown = null;
    try {
      payload = await request.json();
    } catch {
      return Response.json({ error: "Requête illisible." }, { status: 400 });
    }

    const body = payload as { rating?: unknown; comment?: unknown } | null;
    const rating = Number(body?.rating);
    const comment = typeof body?.comment === "string" ? body.comment : null;

    const view = await submitDriverRating(supabase, { missionId, userId: user.id, rating, comment });
    return Response.json(view, { status: 201 });
  } catch (error) {
    if (error instanceof HttpError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "Note non enregistrée." }, { status: 500 });
  }
}
