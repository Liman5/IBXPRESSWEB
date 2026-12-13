import { jsPDF } from "jspdf";
import type { ChatInvoiceView } from "./types";

export function renderPaymentReceipt(
  view: ChatInvoiceView,
  transaction: { reference: string; amount: number | string; created_at: string },
  orderId: string,
  sellerName?: string | null,
): { filename: string; pdf: ArrayBuffer } {
  const doc = new jsPDF();
  const reference = String(transaction.reference);
  const filename = "recu-ibxpress-" + reference.replace(/[^a-zA-Z0-9-]/g, "") + ".pdf";
  const money = (value: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(value)
    .replace(/[\u202f\u00a0]/g, " ") + " " + (view.currency === "XOF" ? "FCFA" : view.currency);

  doc.setFont("helvetica", "bold").setFontSize(22).setTextColor(200, 70, 10);
  doc.text("IBX", 18, 22);
  const wordmarkWidth = doc.getTextWidth("IBX");
  doc.setTextColor(20, 24, 34);
  doc.text("press", 18 + wordmarkWidth, 22);
  doc.setFontSize(17);
  doc.text("Reçu de paiement", 18, 37);
  doc.setFont("helvetica", "normal").setFontSize(10);
  doc.text([
    "Reçu " + reference,
    "Facture " + view.invoice_id,
    "Commande " + (view.order_reference ?? String(orderId)),
    "Date du paiement " + new Date(String(transaction.created_at)).toISOString().replace("T", " ").slice(0, 19) + " UTC",
    "Vendeur " + String(sellerName ?? "Boutique IBXpress").slice(0, 90),
    "Acheteur " + String(view.delivery_address?.contact_name ?? "Client IBXpress").slice(0, 90),
    "Mode de paiement Wallet IBXpress",
  ], 18, 48);

  let y = 87;
  for (const item of view.items ?? []) {
    if (y > 252) { doc.addPage(); y = 20; }
    doc.setDrawColor(230, 230, 230).line(18, y - 5, 192, y - 5);
    const label = doc.splitTextToSize(item.quantity + " × " + item.name, 105) as string[];
    doc.text(label, 18, y);
    doc.text(money(item.quantity * item.unit_price), 192, y, { align: "right" });
    y += Math.max(11, label.length * 4 + 5);
  }
  if (y > 245) { doc.addPage(); y = 20; }
  doc.text(["Livraison " + money(view.delivery_fee), "Autres frais " + money(view.additional_fee), "Remise " + money(view.discount)], 18, y);
  doc.setFont("helvetica", "bold").setFontSize(13);
  doc.text("Payé par Wallet " + money(Number(transaction.amount)), 18, y + 20);
  if (view.payment_method === "cash_on_delivery") {
    doc.setFont("helvetica", "normal").setFontSize(10);
    doc.text("Frais de livraison hors paiement Wallet " + money(view.delivery_fee), 18, y + 27);
  }
  const pdf = doc.output("arraybuffer");
  return { filename, pdf };
}
