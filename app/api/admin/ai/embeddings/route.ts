/**
 * IBXpress – Administration : INDEX VECTORIEL (lot 7).
 *
 * GET  /api/admin/ai/embeddings
 *   → état de l'index : combien de produits RÉELS sont indexables, combien le
 *     sont déjà, avec quel fournisseur, quel modèle et quelle dimension.
 *
 * POST /api/admin/ai/embeddings   { limit? }
 *   → indexe un LOT de produits réels (vecteurs produits par le fournisseur).
 *
 * Réservé à la permission `ai.settings` : indexer consomme du budget IA.
 * Aucune donnée inventée : seuls des produits existants sont indexés, et l'état
 * `missingTable` dit clairement si la migration 78 a été exécutée.
 */

import { indexProducts, loadEmbeddingStatus } from "../../../../lib/ai/embeddings";
import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, getAdminContext } from "../../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

async function requireEmbeddingAccess(request: Request): Promise<{ userId: string }> {
  const context = await getAdminContext(request);
  if (!context) throw new HttpError(403, "Accès réservé à l'administration IBXpress.");
  if (!context.permissions.includes("ai.settings")) {
    throw new HttpError(403, "Votre niveau d'accès ne permet pas de gérer l'index de recherche.");
  }
  return { userId: context.user.id };
}

export async function GET(request: Request): Promise<Response> {
  try {
    await requireEmbeddingAccess(request);
    const status = await loadEmbeddingStatus(createServiceClient());

    return jsonOk({
      ...status,
      notice: status.missingTable
        ? "Exécutez prisma/sql/78_ai_embeddings.sql pour activer l'index vectoriel."
        : "L'index ne contient que des produits RÉELS du catalogue. Tant qu'il est vide, la recherche par mots-clés reste la seule utilisée.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const { userId } = await requireEmbeddingAccess(request);
    const body = await readJsonBody(request);
    const rawLimit = Number(body.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.trunc(rawLimit), 100) : 25;

    const result = await indexProducts({
      supabase: createServiceClient(),
      limit,
      userId,
    });

    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
