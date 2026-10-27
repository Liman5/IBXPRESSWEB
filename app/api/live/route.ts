/**
 * IBXpress – Live shopping : liste publique + demarrage.
 *
 * GET  /api/live   : lives en cours (accessible sans compte).
 * POST /api/live   : demarre un live. Le vendeur vient de la SESSION, la
 *                    verification « vendeur verifie » est faite en base.
 */

import { handleApiError, jsonOk, readJsonBody } from "../../lib/http";
import { createServiceClient, requireUser } from "../../lib/supabaseServer";
import { listLiveSessions, startLive } from "../../lib/live/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  try {
    const supabase = createServiceClient();
    const lives = await listLiveSessions(supabase, { status: "live", limit: 50 });
    return jsonOk({ lives });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    const payload = await readJsonBody(request);

    const supabase = createServiceClient();
    const result = await startLive(supabase, { userId: user.id, title: payload.title });

    // 200 si le live etait deja ouvert (reprise), 201 s'il vient d'etre cree.
    return jsonOk(
      { live: result.live, resumed: result.resumed },
      result.resumed ? 200 : 201,
    );
  } catch (error) {
    return handleApiError(error);
  }
}
