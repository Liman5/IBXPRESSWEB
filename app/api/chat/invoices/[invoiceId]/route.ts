/**
 * IBXpress – Chat : état d'une facture (paiement PASSIF).
 *
 * POST /api/chat/invoices/{id}
 *   { action: "declare", paymentMethod, note? }  → le CLIENT annonce son paiement
 *   { action: "confirm" }                        → le VENDEUR confirme la
 *                                                  réception : facture payée +
 *                                                  commande réelle créée
 *   { action: "cancel" }                         → annulation (l'un ou l'autre)
 *
 * Aucun prestataire de paiement n'est appelé : « payé » est une confirmation
 * humaine, tracée avec son horodatage. Le côté de l'appelant est déduit de la
 * conversation, jamais du corps de la requête.
 */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import {
  cancelInvoice,
  confirmInvoicePayment,
  declareInvoicePayment,
} from "../../../../lib/chat/invoiceService";
import { CHAT_PAYMENT_METHODS } from "../../../../lib/chat/types";
import type { ChatPaymentMethod } from "../../../../lib/chat/types";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ invoiceId: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { invoiceId } = await context.params;
    const payload = await readJsonBody(request);
    const supabase = createServiceClient();

    const action = typeof payload.action === "string" ? payload.action : "";

    if (action === "declare") {
      const method = typeof payload.paymentMethod === "string" ? payload.paymentMethod : "";
      if (!CHAT_PAYMENT_METHODS.includes(method as ChatPaymentMethod)) {
        return jsonError(400, "Choisissez un moyen de paiement.");
      }

      // L'adresse de livraison est EXIGÉE ici (route serveur) : l'interface peut
      // oublier de la demander, le serveur ne l'oublie jamais.
      const invoice = await declareInvoicePayment(supabase, invoiceId, user.id, {
        paymentMethod: method as ChatPaymentMethod,
        note: typeof payload.note === "string" ? payload.note : null,
        addressId: typeof payload.addressId === "string" ? payload.addressId : null,
        address: payload.address ?? null,
        /**
         * Montant payé DANS LA DEVISE DE L'ACHETEUR : la facture est libellée en
         * FCFA, le client lit sa conversion et paie ce montant-là. Le service
         * convertit puis reconnaît l'équivalence (tolérance d'arrondi).
         */
        paidAmount: Number.isFinite(Number(payload.paidAmount)) && payload.paidAmount !== null
          ? Number(payload.paidAmount)
          : null,
        paidCurrency: typeof payload.paidCurrency === "string" ? payload.paidCurrency : null,
      });

      return jsonOk({ invoice });
    }

    if (action === "confirm") {
      const result = await confirmInvoicePayment(supabase, invoiceId, user.id);
      return jsonOk(result);
    }

    if (action === "cancel") {
      const invoice = await cancelInvoice(supabase, invoiceId, user.id);
      return jsonOk({ invoice });
    }

    return jsonError(400, "Action inconnue sur la facture.");
  } catch (error) {
    return handleApiError(error);
  }
}
