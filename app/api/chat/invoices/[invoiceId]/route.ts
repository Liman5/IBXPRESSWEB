/** Règlement Wallet, prise en charge et annulation des factures du chat. */

import { handleApiError, jsonError, jsonOk, readJsonBody } from "../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../lib/supabaseServer";
import {
  cancelInvoice,
  confirmInvoicePayment,
  payInvoiceWithWallet,
} from "../../../../lib/chat/invoiceService";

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

    if (action === "wallet") {
      const result = await payInvoiceWithWallet(supabase, invoiceId, user.id, {
        addressId: typeof payload.addressId === "string" ? payload.addressId : null,
        address: payload.address ?? null,
      });
      return jsonOk(result);
    }

    if (action === "declare") {
      return jsonError(409, "Le règlement d’une facture se fait depuis le Wallet IBXpress.");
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
