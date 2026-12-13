/**
 * IBXpress – IBX AI : FICHE PRODUIT INTERACTIVE (Web + Mobile, même backend).
 *
 * GET  /api/ibx-ai/products/{productId}
 *   → fiche complète du produit DU VENDEUR CONNECTÉ : champs, images, variantes.
 *   Aucune écriture, aucune donnée d'un autre vendeur (propriété vérifiée).
 *
 * POST /api/ibx-ai/products/{productId}
 *   body : { tool: "products.publish" | "products.variants", payload, summary }
 *   → PRÉPARE une action (aucune écriture) ; la confirmation passe par
 *     `/api/ibx-ai/actions` (empreinte + expiration déjà en place).
 *
 * Aucun prix ni stock fourni par le client n'est écrit directement : le service
 * d'écriture relit la base et revalide tout au moment de l'exécution.
 */

import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { getOwnedConversation } from "../../../../lib/ibx-ai/conversations";
import { prepareAction } from "../../../../lib/ibx-ai/actions/actionsService";
import { requireSellerContext } from "../../../../lib/ibx-ai/tools/guards";
import { loadIbxAiSession } from "../../../../lib/ibx-ai/context/session";
import { assertIbxAiEnabled } from "../../../../lib/ibx-ai/flags";
import { listProductVariants } from "../../../../lib/ibx-ai/variants";

export const dynamic = "force-dynamic";

const PROPOSABLE = new Set(["products.publish", "products.variants"]);

/**
 * Un identifiant non-UUID ne peut désigner aucun produit : Postgres rejetterait
 * la requête (22P02 → 500). On répond 404, comme pour un produit inexistant.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  context: { params: Promise<{ productId: string }> },
): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const session = await loadIbxAiSession(request);
    const sellerId = requireSellerContext(session);
    const { productId } = await context.params;

    if (!UUID_PATTERN.test(String(productId ?? ""))) {
      throw new HttpError(404, "Produit introuvable sur votre boutique.");
    }

    const { data, error } = await session.supabase
      .from("products")
      .select(
        "id, seller_id, name, description, category, subcategory, price, old_price, image_url, images, stock, sold, is_active, attributes, created_at",
      )
      .eq("id", productId)
      .maybeSingle();

    if (error) throw new HttpError(500, "Lecture du produit impossible.");
    const row = data as (Record<string, unknown> & { seller_id?: string }) | null;
    if (!row || String(row.seller_id ?? "") !== sellerId) {
      throw new HttpError(404, "Produit introuvable sur votre boutique.");
    }

    const variants = await listProductVariants(session.supabase, productId);
    const images = Array.isArray(row.images) ? (row.images as string[]) : [];
    const image: string | null = (row.image_url as string | null) ?? images[0] ?? null;

    return jsonOk({
      product: {
        id: String(row.id),
        name: String(row.name ?? ""),
        description: (row.description as string | null) ?? null,
        category: String(row.category ?? ""),
        subcategory: (row.subcategory as string | null) ?? null,
        price: Number(row.price ?? 0),
        oldPrice: row.old_price === null || row.old_price === undefined ? null : Number(row.old_price),
        stock: Number(row.stock ?? 0),
        sold: Number(row.sold ?? 0),
        isActive: row.is_active !== false,
        image,
        images,
        attributes:
          row.attributes && typeof row.attributes === "object"
            ? (row.attributes as Record<string, unknown>)
            : {},
        url: `/marketplace/product/${String(row.id)}`,
      },
      variants,
      canEdit: true,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ productId: string }> },
): Promise<Response> {
  try {
    assertIbxAiEnabled();
    const session = await loadIbxAiSession(request);
    const sellerId = requireSellerContext(session);
    const { productId } = await context.params;
    const body = await readJsonBody(request);

    if (!UUID_PATTERN.test(String(productId ?? ""))) {
      throw new HttpError(404, "Produit introuvable sur votre boutique.");
    }

    const tool = String(body.tool ?? "");
    if (!PROPOSABLE.has(tool)) {
      throw new HttpError(400, "Type de modification non autorisé depuis la fiche.");
    }

    /* Propriété vérifiée AVANT de préparer quoi que ce soit. */
    const { data } = await session.supabase
      .from("products")
      .select("id, seller_id, name")
      .eq("id", productId)
      .maybeSingle();
    const row = data as { id: string; seller_id: string; name: string } | null;
    if (!row || row.seller_id !== sellerId) {
      throw new HttpError(404, "Produit introuvable sur votre boutique.");
    }

    const payload =
      body.payload && typeof body.payload === "object"
        ? { ...(body.payload as Record<string, unknown>), productId }
        : { productId };

    if(typeof body.conversationId==="string") await getOwnedConversation(session.supabase,session.userId,body.conversationId);
    const action = await prepareAction(session, {
      conversationId: typeof body.conversationId === "string" ? body.conversationId : null,
      tool,
      targetType: "product",
      targetId: productId,
      payload,
      summary: String(body.summary ?? `Modification de « ${row.name} »`).slice(0, 240),
      creditEstimate: session.pricing.get(tool)?.credits ?? 2,
    });

    return jsonOk({ action });
  } catch (error) {
    return handleApiError(error);
  }
}
