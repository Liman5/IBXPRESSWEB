/**
 * IBXpress – Administration : BLOG (liste + création).
 *
 * GET  /api/admin/blog/posts        → tous les articles (brouillons compris)
 * POST /api/admin/blog/posts        → crée un article (brouillon ou publié)
 *
 * L'écriture se fait côté serveur (service role) après `requireAdmin` : aucune
 * clé anonyme ne peut publier un article. Le visuel, lui, a déjà été déposé dans
 * R2 (`blog/` du bucket public) via `/api/storage/uploads` (scope `blog_image`),
 * réservé à l'administration.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../lib/supabaseServer";
import { createPost, listPostsForAdmin } from "../../../../lib/blog/service";
import { validatePostInput } from "../../../../lib/blog/validation";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const supabase = createServiceClient();
    const result = await listPostsForAdmin(supabase);
    return jsonOk({ posts: result.posts, available: result.available });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const admin = await requireAdmin(request);
    const payload = await readJsonBody(request);

    const validation = validatePostInput(payload);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Article invalide.", validation.errors);
    }

    const supabase = createServiceClient();
    const post = await createPost(supabase, { input: validation.value, userId: admin.id });

    return jsonOk({ post }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
