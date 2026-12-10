/**
 * IBXpress – COMMENTAIRES D'UNE PRÉSENTATION PRODUIT
 *
 * GET  /api/live/presentations/{productId}/comments?before=<iso>&limit=20
 * POST /api/live/presentations/{productId}/comments   { body, parentId? }
 *
 * RÈGLES
 *   * lecture publique des commentaires `visible` uniquement ;
 *   * écriture réservée à un compte connecté (aucun anonyme) ;
 *   * limitation de débit PARTAGÉE (`consume_rate_limit`, fail-open) ;
 *   * le vendeur est identifié par le propriétaire du produit ;
 *   * notification au vendeur à chaque commentaire d'acheteur, sans exposer le
 *     contenu du message dans les données techniques.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../../lib/supabaseServer";
import {
  clientIpFromRequest,
  consumeRateLimit,
  rateLimitKey,
} from "../../../../../lib/live/rateLimit";
import { notifySellerNewPresentationComment } from "../../../../../lib/live/presentationNotify";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const MAX_BODY = 600;

interface RouteContext {
  params: Promise<{ productId: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { productId } = await context.params;
    if (!UUID_RE.test(productId)) return jsonError(400, "Présentation inconnue.");

    const url = new URL(request.url);
    const limitRaw = Number(url.searchParams.get("limit") ?? "20");
    const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? limitRaw : 20, 1), 50);
    const before = url.searchParams.get("before");

    const supabase = createServiceClient();

    let query = supabase
      .from("live_presentation_comments")
      .select("id, parent_id, author_id, author_role, body, created_at")
      .eq("product_id", productId)
      .eq("status", "visible")
      .order("created_at", { ascending: false })
      .limit(limit);

    if (before) query = query.lt("created_at", before);

    const { data, error } = await query;
    if (error) {
      /* Table absente (migration non appliquée) : flux vide, jamais d'erreur. */
      return jsonOk({
        items: [],
        hasMore: false,
        notice: "Les commentaires ne sont pas encore activés.",
      });
    }

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    const authorIds = [...new Set(rows.map((row) => String(row.author_id)))];

    const names = new Map<string, string>();
    if (authorIds.length > 0) {
      const { data: authors } = await supabase
        .from("profiles")
        .select("id, full_name")
        .in("id", authorIds);
      for (const author of (authors ?? []) as Array<Record<string, unknown>>) {
        names.set(String(author.id), String(author.full_name ?? "Utilisateur"));
      }
    }

    return jsonOk({
      items: rows.map((row) => ({
        id: String(row.id),
        parentId: (row.parent_id as string | null) ?? null,
        authorName: names.get(String(row.author_id)) ?? "Utilisateur",
        authorRole: String(row.author_role ?? "buyer"),
        body: String(row.body ?? ""),
        createdAt: String(row.created_at ?? ""),
      })),
      hasMore: rows.length === limit,
    });
  } catch (error) {
    return handleApiError(error);
  }
}


export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { productId } = await context.params;
    if (!UUID_RE.test(productId)) return jsonError(400, "Présentation inconnue.");

    const payload = await readJsonBody(request);
    const body = String(payload.body ?? "").trim();
    if (body.length < 1) return jsonError(400, "Votre commentaire est vide.");
    if (body.length > MAX_BODY) return jsonError(400, `Maximum ${MAX_BODY} caractères.`);

    const parentId = typeof payload.parentId === "string" ? payload.parentId.trim() : "";
    if (parentId && !UUID_RE.test(parentId)) return jsonError(400, "Réponse invalide.");

    const supabase = createServiceClient();

    /* Anti-spam PARTAGÉ (base) : par compte ET par adresse IP. */
    const [userAllowed, ipAllowed] = await Promise.all([
      consumeRateLimit(supabase, rateLimitKey("lpc:user", user.id), 5, 60_000),
      consumeRateLimit(supabase, rateLimitKey("lpc:ip", clientIpFromRequest(request)), 15, 60_000),
    ]);
    if (!userAllowed || !ipAllowed) {
      return jsonError(429, "Trop de commentaires envoyés. Patientez un instant.");
    }

    const { data: product, error: productError } = await supabase
      .from("products")
      .select("id, seller_id, is_active")
      .eq("id", productId)
      .maybeSingle();

    if (productError) throw new Error(`Produit illisible : ${productError.message}`);
    if (!product || (product as Record<string, unknown>).is_active !== true) {
      return jsonError(404, "Cette présentation n'est plus disponible.");
    }

    const sellerId = String((product as Record<string, unknown>).seller_id);
    const isSeller = user.id === sellerId;

    const { data: inserted, error } = await supabase
      .from("live_presentation_comments")
      .insert({
        product_id: productId,
        seller_id: sellerId,
        author_id: user.id,
        author_role: isSeller ? "seller" : "buyer",
        parent_id: parentId || null,
        body,
      })
      .select("id, created_at")
      .maybeSingle();

    if (error) {
      if (error.code === "42P01") {
        return jsonError(503, "Les commentaires ne sont pas encore activés.");
      }
      throw new Error(`Commentaire non enregistré : ${error.message}`);
    }

    /* Notification au vendeur : identifiants seulement, jamais le texte. */
    if (!isSeller) {
      await notifySellerNewPresentationComment(supabase, {
        sellerId,
        productId,
        commentId: String((inserted as Record<string, unknown>)?.id ?? ""),
        authorId: user.id,
      });
    }

    return jsonOk({ ok: true, id: (inserted as Record<string, unknown>)?.id ?? null }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
