/**
 * Diagnostic LECTURE SEULE : paiement des commandes par le SOLDE IBX.
 *
 * Répond aux trois questions que pose un échec de paiement :
 *   1. les dernières commandes ont-elles été réglées, et par quel moyen ?
 *   2. le débit a-t-il réellement eu lieu (transaction du registre) ?
 *   3. le VENDEUR a-t-il quelque chose en attente dans son portefeuille ?
 *
 * Il vérifie aussi que la fonction `wallet_charge_order` existe en l'appelant avec
 * un identifiant INEXISTANT : si la fonction manque, PostgREST le dit ; si elle
 * existe, l'erreur de clé étrangère la nomme — dans les deux cas, aucun montant
 * n'est débité et aucune donnée n'est créée.
 *
 * Usage : npx tsx scripts/_diag-wallet-payment.mts
 */

import { readFileSync } from "node:fs";

for (const rawLine of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const line = rawLine.trim();
  if (line.length === 0 || line.startsWith("#")) continue;
  const at = line.indexOf("=");
  if (at <= 0) continue;
  if (!process.env[line.slice(0, at)]) process.env[line.slice(0, at)] = line.slice(at + 1);
}

const { createServiceClient } = await import("../app/lib/supabaseServer");
const db = createServiceClient();

console.log("── 1. Fonction de débit du registre ───────────────────────────────\n");

const ghost = "00000000-0000-0000-0000-0000000000ff";
const probe = await db.rpc("wallet_charge_order", {
  p_order_id: ghost,
  p_buyer_id: ghost,
  p_seller_id: ghost,
  p_amount: 1,
  p_platform_fee: 0,
  p_idempotency_key: `DIAG-${Date.now()}`,
  p_currency: "XOF",
});

if (probe.error) {
  const message = String(probe.error.message ?? "");
  if (/could not find the function|does not exist/i.test(message)) {
    console.log("✗ wallet_charge_order ABSENTE → exécutez prisma/sql/65_wallet_ledger.sql");
    console.log(`  (${message})`);
  } else {
    console.log("✓ wallet_charge_order existe (elle a échoué comme prévu sur un identifiant inconnu)");
    console.log(`  message réel : ${message}`);
  }
} else {
  console.log("✓ wallet_charge_order exécutée sans erreur (cas improbable avec un identifiant fictif)");
}

console.log("\n── 2. Dernières commandes ─────────────────────────────────────────\n");

const ordersRes = await db
  .from("orders")
  .select("id, user_id, status, payment_status, payment_method, wallet_transaction_id, total_amount, currency, created_at")
  .order("created_at", { ascending: false })
  .limit(8);

if (ordersRes.error) {
  console.log(`✗ orders illisible : ${ordersRes.error.message}`);
} else {
  for (const row of ordersRes.data ?? []) {
    const order = row as Record<string, unknown>;
    console.log(
      `• ${String(order.id).slice(0, 8)} · ${new Date(String(order.created_at)).toLocaleString("fr-FR")}`
      + ` · ${Number(order.total_amount).toLocaleString("fr-FR")} ${order.currency}`
      + ` · paiement=${order.payment_status} / ${order.payment_method ?? "—"}`
      + ` · registre=${order.wallet_transaction_id ? String(order.wallet_transaction_id).slice(0, 8) : "AUCUN"}`,
    );

    const items = await db.from("order_items").select("seller_id").eq("order_id", String(order.id));
    const sellers = [...new Set(((items.data ?? []) as { seller_id?: unknown }[])
      .map((item) => (item.seller_id ? String(item.seller_id) : ""))
      .filter((value) => value.length > 0))];
    console.log(`    vendeurs de la commande : ${sellers.length > 0 ? sellers.map((s) => s.slice(0, 8)).join(", ") : "AUCUN (order_items.seller_id vide !)"}`);

    const wallets = await db
      .from("wallets")
      .select("id, wallet_type, owner_id, currency")
      .in("owner_id", [String(order.user_id), ...sellers]);

    for (const walletRow of wallets.data ?? []) {
      const wallet = walletRow as Record<string, unknown>;
      const summary = await db.rpc("wallet_summary", { p_wallet_id: String(wallet.id) });
      const balances = (Array.isArray(summary.data) ? summary.data[0] : summary.data) as
        | Record<string, unknown>
        | null;
      console.log(
        `    portefeuille ${wallet.wallet_type} (${String(wallet.owner_id).slice(0, 8)}) :`
        + ` disponible=${Number(balances?.available ?? 0).toLocaleString("fr-FR")}`
        + ` en attente=${Number(balances?.pending ?? 0).toLocaleString("fr-FR")}`
        + ` bloqué=${Number(balances?.on_hold ?? 0).toLocaleString("fr-FR")}`,
      );
    }
  }
}

console.log("\n── 3. Dernières transactions du registre ──────────────────────────\n");

const txRes = await db
  .from("ledger_transactions")
  .select("id, tx_type, idempotency_key, created_at")
  .order("created_at", { ascending: false })
  .limit(8);

if (txRes.error) {
  console.log(`✗ ledger_transactions illisible : ${txRes.error.message}`);
} else if ((txRes.data ?? []).length === 0) {
  console.log("(aucune transaction : aucun débit n'a jamais abouti)");
} else {
  for (const row of txRes.data ?? []) {
    const tx = row as Record<string, unknown>;
    console.log(
      `• ${new Date(String(tx.created_at)).toLocaleString("fr-FR")} · ${tx.tx_type}`
      + ` · clé=${tx.idempotency_key}`,
    );
  }
}

console.log("");
