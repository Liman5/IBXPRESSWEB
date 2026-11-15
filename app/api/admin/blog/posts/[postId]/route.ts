/**
 * IBXpress – Administration : BLOG (un article).
 *
 * PATCH  /api/admin/blog/posts/{postId}   → met à jour / publie / dépublie
 * DELETE /api/admin/blog/posts/{postId}   → supprime l'article
 *
 * La mise à jour est PARTIELLE côté validation (seuls les champs envoyés sont
 * complétés par l'article existant), mais l'enregistrement écrit toujours
 * l'article complet : aucune colonne ne peut rester incohérente.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import { createServiceClient, requireAdmin } from "../../../../../lib/supabaseServer";
import { deletePost, listPostsForAdmin, updatePost } from "../../../../../lib/blog/service";
import { validatePostInput } from "../../../../../lib/blog/validation";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

interface RouteContext {
  params: Promise<{ postId: string }>;
}

export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAdmin(request);
    const { postId } = await context.params;
    if (!UUID_RE.test(postId)) return jsonError(400, "Identifiant d'article invalide.");

    const supabase = createServiceClient();

    /* L'article existant sert de référence pour les champs non transmis. */
    const existing = await listPostsForAdmin(supabase);
    const current = existing.posts.find((post) => post.id === postId);
    if (!current) return jsonError(404, "Article introuvable.");

    const payload = await readJsonBody(request);
    const validation = validatePostInput(payload, { partial: true, current });
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Article invalide.", validation.errors);
    }

    const post = await updatePost(supabase, {
      postId,
      input: validation.value,
      wasPublished: current.status === "published",
    });

    return jsonOk({ post });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request, context: RouteContext): Promise<Response> {
  try {
    await requireAdmin(request);
    const { postId } = await context.params;
    if (!UUID_RE.test(postId)) return jsonError(400, "Identifiant d'article invalide.");

    const supabase = createServiceClient();
    const removed = await deletePost(supabase, postId);

    return jsonOk({ deleted: true, slug: removed.slug });
  } catch (error) {
    return handleApiError(error);
  }
}
