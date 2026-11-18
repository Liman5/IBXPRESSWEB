/**
 * RATTRAPAGE (une seule fois) : débloque l'argent des missions DÉJÀ réussies.
 *
 *  1. LIVREUR : les rémunérations `pending` passent en `available` (le pont
 *     portefeuille crédite puis rend retirable). Les gains déjà `available` mais
 *     jamais crédités au portefeuille (pont absent à l'époque) sont rattrapés.
 *  2. VENDEUR : `wallet_release_sale` libère la part vendeur EXACTE
 *     (`seller_amount` : produit − commission) des commandes livrées et payées.
 *
 * Tout est idempotent : rejouer ne déplace rien une seconde fois.
 */
import { readFileSync } from "node:fs";

for (const rawLine of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const line = rawLine.trim();
  if (line.length === 0 || line.startsWith("#")) continue;
  const at = line.indexOf("=");
  if (at <= 0) continue;
  const value = line.slice(at + 1).trim().replace(/^['"]|['"]$/g, "");
  if (!process.env[line.slice(0, at)]) process.env[line.slice(0, at)] = value;
}

const { createServiceClient } = await import("../app/lib/supabaseServer");
const { releaseOrderFunds } = await import("../app/lib/wallet/orderWalletService");
const supabase = createServiceClient();

/** Soldes par type de portefeuille et par nature de compte. */
async function balances() {
  const { data: wallets } = await supabase.from("wallets").select("id, wallet_type");
  const { data: accounts } = await supabase
    .from("wallet_accounts")
    .select("id, wallet_id, kind")
    .in("wallet_id", (wallets ?? []).map((w) => w.id));
  const { data: entries } = await supabase
    .from("ledger_entries")
    .select("account_id, direction, amount")
    .in("account_id", (accounts ?? []).map((a) => a.id));

  const totals = new Map();
  for (const entry of entries ?? []) {
    const delta = entry.direction === "credit" ? Number(entry.amount) : -Number(entry.amount);
    totals.set(entry.account_id, (totals.get(entry.account_id) ?? 0) + delta);
  }

  const rows = [];
  for (const account of accounts ?? []) {
    const wallet = (wallets ?? []).find((w) => w.id === account.wallet_id);
    rows.push({
      portefeuille: String(wallet?.wallet_type),
      compte: String(account.kind),
      solde: Math.round((totals.get(account.id) ?? 0) * 100) / 100,
    });
  }
  return rows.filter((row) => row.solde !== 0);
}

const uniqueByKind = (rows) => {
  const map = new Map();
  for (const row of rows) {
    const key = `${row.portefeuille}/${row.compte}`;
    map.set(key, Math.round(((map.get(key) ?? 0) + row.solde) * 100) / 100);
  }
  return [...map].map(([key, solde]) => ({ compte: key, solde }));
};

console.log("=== SOLDES AVANT ===");
console.table(uniqueByKind(await balances()));

/* ─── 1. LIVREURS : rémunérations en attente ─────────────────────────────── */
const { data: payouts } = await supabase
  .from("delivery_payouts")
  .select("delivery_id, driver_id, amount, currency, status");

console.log("\n=== LIVREURS ===");
for (const payout of payouts ?? []) {
  const deliveryId = String(payout.delivery_id);

  if (payout.status === "pending") {
    const { error } = await supabase.rpc("delivery_release_driver_earning", {
      p_delivery_id: deliveryId,
      p_actor_id: null,
      p_hold_hours: 0,
      p_force: false,
      p_note: null,
    });
    console.log(
      `  ${deliveryId.slice(0, 8)} pending → ${error ? `ECHEC ${error.message}` : `libéré ${payout.amount}`}`,
    );
    continue;
  }

  if (payout.status === "available") {
    const { data: credit } = await supabase
      .from("ledger_transactions")
      .select("id")
      .eq("idempotency_key", `COUR-${deliveryId}`)
      .maybeSingle();

    if (!credit) {
      const credited = await supabase.rpc("wallet_credit_courier_earning", {
        p_driver_id: String(payout.driver_id),
        p_delivery_id: deliveryId,
        p_amount: Number(payout.amount),
        p_currency: String(payout.currency ?? "XOF"),
      });
      const released = await supabase.rpc("wallet_release_courier_earning", {
        p_driver_id: String(payout.driver_id),
        p_delivery_id: deliveryId,
        p_currency: String(payout.currency ?? "XOF"),
      });
      console.log(
        `  ${deliveryId.slice(0, 8)} rattrapage crédit : ${credited.error?.message ?? "ok"} / libération : ${released.error?.message ?? "ok"}`,
      );
    } else {
      const { error } = await supabase.rpc("wallet_release_courier_earning", {
        p_driver_id: String(payout.driver_id),
        p_delivery_id: deliveryId,
        p_currency: String(payout.currency ?? "XOF"),
      });
      console.log(`  ${deliveryId.slice(0, 8)} disponible (idempotent) : ${error?.message ?? "ok"}`);
    }
  }
}

/* ─── 2. VENDEURS : part vendeur des commandes livrées et payées ─────────── */
const { data: missions } = await supabase
  .from("delivery_orders")
  .select("id, order_id, seller_id, status, seller_amount, currency")
  .eq("status", "delivered");

console.log("\n=== VENDEURS (part produit) ===");
let releasedTotal = 0;
for (const mission of missions ?? []) {
  if (!mission.seller_amount || Number(mission.seller_amount) <= 0) {
    console.log(`  ${String(mission.order_id).slice(0, 8)} : aucune part vendeur`);
    continue;
  }

  const result = await releaseOrderFunds(supabase, {
    orderId: String(mission.order_id),
    /* `null` : la colonne `ledger_transactions.delivery_id` référence
       `order_deliveries(id)`, pas `delivery_orders(id)`. Passer l'id de mission
       provoquait une violation de clé étrangère (migration 116 à exécuter). */
    deliveryId: null,
    actorId: null,
    sellerId: String(mission.seller_id),
    amount: Number(mission.seller_amount),
  });

  if (result.ok) releasedTotal += result.released;
  console.log(
    `  ${String(mission.order_id).slice(0, 8)} : ${result.ok ? `libéré ${result.released}` : result.errors.join(" ")}`,
  );
}
console.log(`  total libéré aux vendeurs : ${releasedTotal}`);

console.log("\n=== SOLDES APRÈS ===");
console.table(uniqueByKind(await balances()));

/* ─── 3. Contrôle d'idempotence : un second passage ne doit rien déplacer ── */
const { data: relTx } = await supabase
  .from("ledger_transactions")
  .select("tx_type")
  .in("tx_type", ["sale_release", "courier_earning"]);

const counts = new Map();
for (const row of relTx ?? []) {
  counts.set(String(row.tx_type), (counts.get(String(row.tx_type)) ?? 0) + 1);
}
console.log("\n=== TRANSACTIONS ===");
for (const [type, count] of counts) console.log(`  ${type} : ${count}`);

const { data: stillPending } = await supabase
  .from("delivery_payouts")
  .select("delivery_id, amount")
  .eq("status", "pending");
console.log(
  `réincarnations en attente restantes : ${(stillPending ?? []).length} (${(stillPending ?? []).reduce((sum, row) => sum + Number(row.amount), 0)} XOF)`,
);
