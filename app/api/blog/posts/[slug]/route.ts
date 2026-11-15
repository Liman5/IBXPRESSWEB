/**
 * IBXpress – Blog : un article PUBLIÉ, par son adresse (public).
 *
 * GET /api/blog/posts/{slug}
 *
 * Le compteur de lectures est incrémenté au passage, en best-effort : un échec
 * de mesure ne doit jamais empêcher la lecture de l'article.
 */

import { handleApiError, jsonError, jsonOk } from "../../../../lib/http";
import { createServiceClient } from "../../../../lib/supabaseServer";
import { getPublishedPostBySlug, incrementPostViews } from "../../../../lib/blog/service";
import { isValidSlug } from "../../../../lib/blog/validation";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ slug: string }>;
}

export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  try {
    const { slug } = await context.params;
    if (!isValidSlug(slug)) return jsonError(400, "Adresse d'article invalide.");

    const supabase = createServiceClient();
    const post = await getPublishedPostBySlug(supabase, slug);
    if (!post) return jsonError(404, "Article introuvable.");

    void incrementPostViews(supabase, post);

    return jsonOk({ post });
  } catch (error) {
    return handleApiError(error);
  }
}
