/**
 * IBXpress – Blog : service serveur.
 *
 * Le blog n'est plus codé en dur : les articles vivent dans `blog_posts`
 * (migration 105) et sont publiés depuis l'administration.
 *
 * LECTURE TOLÉRANTE : tant que la migration n'est pas exécutée, `listPublishedPosts`
 * renvoie une liste vide avec `available: false` — la page publique affiche un
 * état « blog pas encore activé » au lieu d'une erreur 500.
 */

import { HttpError } from "../http";
import type { ServiceClient } from "../delivery/missionService";
import { readingMinutes, type BlogPostInput, type BlogStatus } from "./validation";

type DbRow = Record<string, unknown>;

export interface BlogPostView {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  content: string;
  category: string | null;
  tags: string[];
  coverImageUrl: string | null;
  authorName: string;
  status: BlogStatus;
  views: number;
  readingMinutes: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BlogListResult {
  posts: BlogPostView[];
  /** `false` = table absente (migration 105 non exécutée). */
  available: boolean;
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function nullable(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function num(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function mapPostRow(row: DbRow): BlogPostView {
  const content = str(row.content);
  return {
    id: str(row.id),
    slug: str(row.slug),
    title: str(row.title),
    excerpt: nullable(row.excerpt),
    content,
    category: nullable(row.category),
    tags: Array.isArray(row.tags) ? (row.tags as unknown[]).map((tag) => String(tag)) : [],
    coverImageUrl: nullable(row.cover_image_url),
    authorName: str(row.author_name, "IBXpress"),
    status: str(row.status, "draft") === "published" ? "published" : "draft",
    views: num(row.views),
    readingMinutes: readingMinutes(content),
    publishedAt: nullable(row.published_at),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
  };
}

/** La table manque-t-elle (migration 105 non exécutée) ? */
function isMissingTable(message: string | undefined): boolean {
  return Boolean(message && /blog_posts|does not exist|schema cache/i.test(message));
}

/**
 * Articles PUBLIÉS, du plus récent au plus ancien.
 * `q` filtre sur le titre et le résumé (recherche simple, côté base).
 */
export async function listPublishedPosts(
  supabase: ServiceClient,
  options: { limit?: number; category?: string | null; q?: string | null } = {},
): Promise<BlogListResult> {
  const limit = Math.min(Math.max(Number(options.limit) || 24, 1), 60);

  let query = supabase
    .from("blog_posts")
    .select(
      "id, slug, title, excerpt, content, category, tags, cover_image_url, author_name, status, views, published_at, created_at, updated_at",
    )
    .eq("status", "published")
    .order("published_at", { ascending: false })
    .limit(limit);

  if (options.category) query = query.eq("category", options.category);
  if (options.q) query = query.ilike("title", `%${options.q}%`);

  const { data, error } = await query;
  if (error) {
    if (isMissingTable(error.message)) return { posts: [], available: false };
    throw new HttpError(500, `Articles illisibles : ${error.message}`);
  }

  return { posts: ((data ?? []) as DbRow[]).map(mapPostRow), available: true };
}

/** Un article publié, par son adresse. `null` s'il n'existe pas ou n'est pas publié. */
export async function getPublishedPostBySlug(
  supabase: ServiceClient,
  slug: string,
): Promise<BlogPostView | null> {
  const { data, error } = await supabase
    .from("blog_posts")
    .select("*")
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle();

  if (error) {
    if (isMissingTable(error.message)) return null;
    throw new HttpError(500, `Article illisible : ${error.message}`);
  }
  return data ? mapPostRow(data as DbRow) : null;
}

/**
 * Compteur de lectures : best-effort et JAMAIS bloquant.
 * On relit la valeur puis on incrémente (pas de fonction SQL à créer) ; un échec
 * de mesure ne doit pas empêcher la lecture de l'article.
 */
export async function incrementPostViews(supabase: ServiceClient, post: BlogPostView): Promise<void> {
  const { error } = await supabase
    .from("blog_posts")
    .update({ views: post.views + 1 })
    .eq("id", post.id);

  // Compteur de lectures : best-effort, jamais bloquant pour la lecture.
  if (error) console.warn(`[blog] compteur de lectures non mis à jour : ${error.message}`);
}

/* -------------------------------------------------------------------------------
 * ADMINISTRATION
 *
 * Toutes les écritures passent par le service role après `requireAdmin` : aucune
 * clé anonyme ne peut publier, modifier ou supprimer un article.
 * ----------------------------------------------------------------------------- */

/** Tous les articles (brouillons compris) pour l'écran d'administration. */
export async function listPostsForAdmin(
  supabase: ServiceClient,
  options: { limit?: number } = {},
): Promise<BlogListResult> {
  const limit = Math.min(Math.max(Number(options.limit) || 100, 1), 200);

  const { data, error } = await supabase
    .from("blog_posts")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    if (isMissingTable(error.message)) return { posts: [], available: false };
    throw new HttpError(500, `Articles illisibles : ${error.message}`);
  }

  return { posts: ((data ?? []) as DbRow[]).map(mapPostRow), available: true };
}

/**
 * Création d'un article.
 * `published_at` n'est renseigné qu'à la première publication : republier un
 * article ne le fait pas remonter artificiellement en tête de liste.
 */
export async function createPost(
  supabase: ServiceClient,
  params: { input: BlogPostInput; userId: string },
): Promise<BlogPostView> {
  const { input, userId } = params;

  const { data, error } = await supabase
    .from("blog_posts")
    .insert({
      slug: input.slug,
      title: input.title,
      excerpt: input.excerpt,
      content: input.content,
      category: input.category,
      tags: input.tags,
      cover_image_url: input.coverImageUrl,
      cover_object_key: input.coverObjectKey,
      author_name: input.authorName,
      status: input.status,
      published_at: input.status === "published" ? new Date().toISOString() : null,
      created_by: userId,
    })
    .select("*")
    .single();

  if (error) {
    if (/duplicate key|unique/i.test(error.message)) {
      throw new HttpError(409, "Cette adresse d'article est déjà utilisée : changez le titre ou le slug.");
    }
    if (isMissingTable(error.message)) {
      throw new HttpError(
        503,
        "Le blog n'est pas encore activé : exécutez prisma/sql/105_blog_posts.sql dans Supabase.",
      );
    }
    throw new HttpError(500, `Article non enregistré : ${error.message}`);
  }

  return mapPostRow(data as DbRow);
}

/** Mise à jour (contenu, visuel, statut). Le slug peut être corrigé. */
export async function updatePost(
  supabase: ServiceClient,
  params: { postId: string; input: BlogPostInput; wasPublished: boolean },
): Promise<BlogPostView> {
  const { postId, input, wasPublished } = params;
  const nowPublished = input.status === "published";

  /**
   * `published_at` :
   *  - première publication → maintenant ;
   *  - article déjà publié et toujours publié → **inchangé** (on ne le fait pas
   *    remonter en tête de liste à chaque correction) ;
   *  - repassé en brouillon → `null`.
   * On n'envoie la colonne que si elle doit changer : `undefined` n'est pas une
   * valeur SQL valide.
   */
  const publishPatch =
    !nowPublished
      ? { published_at: null }
      : wasPublished
        ? {}
        : { published_at: new Date().toISOString() };

  const { data, error } = await supabase
    .from("blog_posts")
    .update({
      slug: input.slug,
      title: input.title,
      excerpt: input.excerpt,
      content: input.content,
      category: input.category,
      tags: input.tags,
      cover_image_url: input.coverImageUrl,
      cover_object_key: input.coverObjectKey,
      author_name: input.authorName,
      status: input.status,
      ...publishPatch,
    })
    .eq("id", postId)
    .select("*")
    .maybeSingle();

  if (error) {
    if (/duplicate key|unique/i.test(error.message)) {
      throw new HttpError(409, "Cette adresse d'article est déjà utilisée : changez le titre ou le slug.");
    }
    throw new HttpError(500, `Article non enregistré : ${error.message}`);
  }
  if (!data) throw new HttpError(404, "Article introuvable.");

  return mapPostRow(data as DbRow);
}

/** Suppression définitive (ligne + visuel restent indépendants : R2 n'est pas touché). */
export async function deletePost(supabase: ServiceClient, postId: string): Promise<{ slug: string }> {
  const { data, error } = await supabase
    .from("blog_posts")
    .delete()
    .eq("id", postId)
    .select("slug")
    .maybeSingle();

  if (error) throw new HttpError(500, `Article non supprimé : ${error.message}`);
  if (!data) throw new HttpError(404, "Article introuvable.");
  return { slug: str((data as DbRow).slug) };
}
