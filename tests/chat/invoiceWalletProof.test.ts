import { renderPaymentReceipt } from "../../app/lib/chat/paymentReceipt";
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadInvoiceWalletProof, mapInvoiceRow } from "../../app/lib/chat/invoiceService";
import type { ServiceClient } from "../../app/lib/delivery/missionService";

const invoice = {
  buyer_id: "buyer", currency: "XOF", order_id: "order",
  total_amount: 12_000, delivery_fee: 2_000, wallet_transaction_id: "tx",
};
const order = {
  id: "order", user_id: "buyer", status: "pending", payment_status: "paid",
  cod_expected_amount: null, wallet_transaction_id: "tx",
};
const transaction = {
  id: "tx", order_id: "order", created_by: "buyer", status: "posted",
  tx_type: "purchase", currency: "XOF", amount: 12_000,
};

function client(orderRow: Record<string, unknown>, txRow: Record<string, unknown>): ServiceClient {
  return {
    from(table: string) {
      const row = table === "orders" ? orderRow : txRow;
      const matches = new Map<string, unknown>();
      const query = {
        select: () => query,
        eq(key: string, value: unknown) { matches.set(key, value); return query; },
        async maybeSingle() {
          return { data: [...matches].every(([key, value]) => row[key] === value) ? row : null, error: null };
        },
      };
      return query;
    },
  } as unknown as ServiceClient;
}

test("une ancienne confirmation ne vaut pas preuve de paiement", async () => {
  assert.equal(await loadInvoiceWalletProof(client(order, transaction), { ...invoice, wallet_transaction_id: null }), null);
});

test("la preuve Wallet correspond à la commande, au client, au montant et à la devise", async () => {
  assert.ok(await loadInvoiceWalletProof(client(order, transaction), invoice));
  for (const invalid of [
    { order_id: "another" }, { created_by: "other-buyer" }, { currency: "EUR" },
    { status: "reversed" }, { amount: 11_000 }, { tx_type: "deposit" },
  ]) {
    assert.equal(await loadInvoiceWalletProof(client(order, { ...transaction, ...invalid }), invoice), null);
  }
});

test("une facture mixte ne prouve que la part débitée et conserve les frais de remise exacts", async () => {
  const mixed = { ...invoice, payment_method: "cash_on_delivery" };
  const cod = { ...order, payment_status: "cod_pending", cod_expected_amount: 2_000 };
  const debit = { ...transaction, amount: 10_000 };
  assert.ok(await loadInvoiceWalletProof(client(cod, debit), mixed));
  assert.equal(await loadInvoiceWalletProof(client({ ...cod, cod_expected_amount: 3_000 }, debit), mixed), null);
  assert.equal(await loadInvoiceWalletProof(client(cod, transaction), mixed), null);
});

test("le rendu du reçu génère un PDF paginé avec la part réellement réglée", () => {
  const view = mapInvoiceRow({
    ...invoice, id: "iv-mixed", payment_method: "cash_on_delivery",
    items: Array.from({ length: 40 }, (_, index) => ({ product_id: "id-" + index, name: "Article " + index, quantity: 1, unit_price: 250 })),
  });
  const { filename, pdf } = renderPaymentReceipt(view, { reference: "TX-123", amount: 10_000, created_at: "2026-12-13T11:07:00Z" }, "order", "Boutique");
  const content = Buffer.from(pdf).toString("latin1");
  assert.equal(filename, "recu-ibxpress-TX-123.pdf");
  assert.ok(content.startsWith("%PDF-"));
  assert.ok(content.includes("10 000 FCFA"));
  assert.ok(content.includes("2 000 FCFA"));
  assert.match(content, /\/Count [2-9]/);
});
