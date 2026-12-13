import { renderPaymentReceipt } from "../../../../../lib/chat/paymentReceipt";
import { loadInvoiceAccess, loadInvoiceWalletProof, mapInvoiceRow } from "../../../../../lib/chat/invoiceService";
import { handleApiError, jsonError, jsonOk } from "../../../../../lib/http";
import { createServiceClient, requireUser } from "../../../../../lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ invoiceId: string }> }) {
  try {
    const user = await requireUser(request);
    const { invoiceId } = await context.params;
    const supabase = createServiceClient();
    const { invoice, side } = await loadInvoiceAccess(supabase, invoiceId, user.id);
    if (side !== "buyer") return jsonError(403, "Ce reçu est réservé à l’acheteur.");
    const proof = await loadInvoiceWalletProof(supabase, invoice);
    if (!proof) return jsonError(409, "Aucun paiement vérifié pour cette facture.");
    const view = mapInvoiceRow(invoice);
    const { data: seller } = await supabase.from("seller_profiles").select("shop_name").eq("id", view.seller_id).maybeSingle();
    const { filename, pdf } = renderPaymentReceipt(view, proof.transaction, String(proof.order.id), seller?.shop_name);
    if (new URL(request.url).searchParams.get("format") === "base64") {
      const response = jsonOk({ filename, pdf: Buffer.from(pdf).toString("base64") });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    return new Response(pdf, { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="' + filename + '"',
      "Cache-Control": "private, no-store",
    } });
  } catch (error) {
    return handleApiError(error);
  }
}
