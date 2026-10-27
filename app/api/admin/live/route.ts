/**
 * IBXpress – Administration : surveillance des lives.
 *
 * GET /api/admin/live
 *   - lives en cours avec le nombre reel de spectateurs connectes ;
 *   - derniers lives termines ou coupes.
 *
 * Reserve aux administrateurs (table `admins` / role historique).
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../lib/supabaseServer";
import { listLivesForAdmin } from "../../../lib/live/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();
    const overview = await listLivesForAdmin(supabase);
    return jsonOk(overview);
  } catch (error) {
    return handleApiError(error);
  }
}
