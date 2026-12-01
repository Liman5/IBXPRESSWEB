/**
 * IBXpress – IBX AI : PRÉPARATION DE LA PUBLICATION APRÈS ANALYSE D'IMAGE.
 *
 * POST /api/ibx-ai/vision/publish
 *   { draft: { title, description, category }, price, stock, conversationId? }
 *
 * Cette route ne relance AUCUNE analyse (donc aucun coût fournisseur) : elle
 * valide la fiche proposée avec les règles marketplace existantes, puis PRÉPARE
 * l'action `products.publish`.
 *
 * L'exécution reste soumise à une approbation explicite (`/api/ibx-ai/actions`),
 * qui revalide les droits et le contenu.
 */

import { HttpError, handleApiError, jsonOk, readJsonBody } from "../../../../lib/http";
import { prepareAction } from "../../../../lib/ibx-ai/actions/actionsService";
import { loadIbxAiSession } from "../../../../lib/ibx-ai/context/session";
import { assertIbxAiEnabled } from "../../../../lib/ibx-ai/flags";
import { assertIbxAiOperational } from "../../../../lib/ibx-ai/settings";
import { requireSellerContext } from "../../../../lib/ibx-ai/tools/guards";
import { planAllowsTool } from "../../../../lib/ibx-ai/tools/pricing";
import { validateProductInput } from "../../../../lib/products/productValidation";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    assertIbxAiEnabled();

    const session = await loadIbxAiSession(request);
    await assertIbxAiOperational(session.supabase, "write");

    const sellerId = requireSellerContext(session);

    if (!session.access.hasAccess) {
      throw new HttpError(403, "Votre abonnement IBX AI n'est pas actif.", {
        code: "no_subscription",
      });
    }

    const publishPricing = session.pricing.get("products.publish");
    if (!publishPricing || !publishPricing.isEnabled) {
      throw new HttpError(403, "La publication assistée est désactivée.", {
        code: "tool_disabled",
      });
    }
    if (!planAllowsTool(publishPricing, session.plan, session.planOrder)) {
      throw new HttpError(403, "Votre plan IBX AI n'inclut pas la publication.", {
        code: "plan_required",
        required: publishPricing.minPlanCode,
      });
    }

    const body = await readJsonBody(request);
    const draft = (body.draft ?? {}) as Record<string, unknown>;

    const payload = {
      name: typeof draft.title === "string" ? draft.title : "",
      description: typeof draft.description === "string" ? draft.description : null,
      category: typeof draft.category === "string" ? draft.category : null,
      price: body.price === undefined || body.price === null ? null : Number(body.price),
      stock: body.stock === undefined || body.stock === null ? 0 : Number(body.stock),
      seller_id: sellerId,
    };

    /* Validation marketplace EXISTANTE : rien n'est contourné. */
    const validation = validateProductInput(payload);
    if (!validation.ok || !validation.value) {
      throw new HttpError(
        422,
        "La fiche n'est pas encore valide : complétez les informations manquantes.",
        validation.errors,
      );
    }

    const action = await prepareAction(session, {
      conversationId: typeof body.conversationId === "string" ? body.conversationId : null,
      tool: "products.publish",
      targetType: "product",
      targetId: null,
      payload: { ...validation.value, seller_id: sellerId },
      summary: `Publier « ${payload.name} » à ${Math.trunc(Number(payload.price ?? 0))} FCFA`,
      creditEstimate: publishPricing.credits,
    });

    return jsonOk({
      action,
      message: "Publication préparée. Confirmez-la pour qu'elle soit exécutée.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
