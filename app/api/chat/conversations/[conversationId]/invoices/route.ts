/**
 * IBXpress – Chat : factures d'une conversation.
 *
 * GET  /api/chat/conversations/{id}/invoices
 *   → factures du fil avec leur ÉTAT COURANT (le fil peut avoir été rechargé
 *     depuis longtemps : l'état d'une facture ne se déduit jamais d'un ancien
 *     message).
 *
 * POST /api/chat/conversations/{id}/invoices
 *   { items: [{ productId, quantity }], deliveryFee?, additionalFee?,
 *     discount?, description?, currency?, expiresInHours? }
 *   → le VENDEUR envoie une facture. Les prix unitaires sont relus dans le
 *     catalogue : aucun montant n'est accepté depuis le client.
 *
 * Accès : participants uniquement, et seule la partie vendeur peut créer.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../../lib/supabaseServer";
import { createInvoice, listInvoices } from "../../../../../lib/chat/invoiceService";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ conversationId: string }>;
}

function asAmount(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { conversationId } = await context.params;
    const supabase = createServiceClient();

    const invoices = await listInvoices(supabase, conversationId, user.id);
    return jsonOk({ invoices });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { conversationId } = await context.params;
    const payload = await readJsonBody(request);

    const items = Array.isArray(payload.items) ? payload.items : null;
    if (!items || items.length === 0) {
      return jsonError(400, "Ajoutez au moins un produit à la facture.");
    }

    const supabase = createServiceClient();
    const invoice = await createInvoice(supabase, conversationId, user.id, {
      items: items as { productId: string; quantity: number }[],
      deliveryFee: asAmount(payload.deliveryFee),
      additionalFee: asAmount(payload.additionalFee),
      discount: asAmount(payload.discount),
      description: typeof payload.description === "string" ? payload.description : null,
      currency: typeof payload.currency === "string" ? payload.currency : null,
      expiresInHours: Number.isFinite(Number(payload.expiresInHours))
        ? Number(payload.expiresInHours)
        : null,
      /**
       * « Espèces à la livraison » : le vendeur indique que le montant sera
       * encaissé à la remise. La commande créée à la confirmation suivra alors
       * le parcours du paiement à la livraison (`cod_pending`).
       */
      paymentMethod: payload.paymentMethod === "cash_on_delivery" ? "cash_on_delivery" : null,
    });

    return jsonOk({ invoice }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
