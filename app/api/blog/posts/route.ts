/**
 * IBXpress – Blog : liste des articles PUBLIÉS (public).
 *
 * GET /api/blog/posts?limit=24&category=Marketing&q=livraison
 *
 * Aucune authentification : un visiteur doit pouvoir lire le blog. Seuls les
 * articles `published` sortent d'ici (la RLS publique applique la même règle).
 * Si la migration 105 n'est pas exécutée, la réponse est une liste vide avec
 * `available: false` — la page affiche un état explicite, pas une erreur.
 */

import { handleApiError, jsonOk } from "../../../lib/http";
import { createServiceClient } from "../../../lib/supabaseServer";
import { listPublishedPosts } from "../../../lib/blog/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const limit = Number(url.searchParams.get("limit") ?? "24");
    const category = url.searchParams.get("category");
    const q = url.searchParams.get("q");

    const supabase = createServiceClient();
    const result = await listPublishedPosts(supabase, { limit, category, q });

    return jsonOk({ posts: result.posts, available: result.available });
  } catch (error) {
    return handleApiError(error);
  }
}
