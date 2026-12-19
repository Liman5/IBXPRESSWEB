import { getAdminContext } from "@/app/lib/supabaseServer";
import { handleApiError, jsonError } from "@/app/lib/http";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const context = await getAdminContext(request);
    if (!context) return jsonError(403, "Accès réservé au personnel habilité.");
    return Response.json(
      { id: context.user.id },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return handleApiError(e);
  }
}
