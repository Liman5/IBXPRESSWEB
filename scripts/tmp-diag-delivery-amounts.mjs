/** Diagnostic TEMPORAIRE (lecture seule) : état des livraisons des commandes récentes. */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = {};
for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/.exec(line);
  if (m) env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, "");
}
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const { data: orders } = await db
  .from("orders")
  .select("id, status, payment_status, total_amount, currency, created_at")
  .order("created_at", { ascending: false })
  .limit(6);

for (const o of orders ?? []) {
  const { data: deliveries } = await db
    .from("order_deliveries")
    .select("seller_id, mode, amount, currency, price_kind, status, selected_zone_id")
    .eq("order_id", o.id);
  const { data: items } = await db
    .from("order_items")
    .select("unit_price, quantity, seller_id")
    .eq("order_id", o.id);

  const products = (items ?? []).reduce(
    (t, i) => t + Number(i.unit_price) * Number(i.quantity),
    0,
  );
  console.log(
    `${o.id.slice(0, 8)} | ${o.status}/${o.payment_status} | total=${o.total_amount} | articles=${products}`,
  );
  for (const d of deliveries ?? []) {
    console.log(
      `   livraison: mode=${d.mode} amount=${d.amount} kind=${d.price_kind} zone=${d.selected_zone_id ? "oui" : "non"} statut=${d.status}`,
    );
  }
  if ((deliveries ?? []).length === 0) console.log("   livraison: AUCUNE");
}
