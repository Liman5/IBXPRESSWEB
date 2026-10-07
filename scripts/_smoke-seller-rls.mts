/**
 * Vérification en LECTURE SEULE du chemin RLS utilisé par le tableau de bord
 * vendeur (`app/lib/orders/sellerStatsClient.js`) : c'est ce chemin qui
 * échouait en « infinite recursion detected in policy for relation "orders" ».
 *
 * Le script ouvre une SESSION RÉELLE pour le compte vendeur (lien magique créé
 * avec la clé service_role, jamais partagé) puis exécute EXACTEMENT les trois
 * requêtes du tableau de bord, avec les politiques RLS appliquées.
 *
 * Usage : npx tsx scripts/_smoke-seller-rls.mts [emailDuVendeur]
 */

import { readFileSync } from "node:fs";

interface Env {
  url: string;
  anonKey: string;
  serviceKey: string;
}

function loadEnv(): Env {
  const content = readFileSync(".env.local", "utf8");
  const values = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    values.set(line.slice(0, separator), line.slice(separator + 1));
  }

  const url = values.get("NEXT_PUBLIC_SUPABASE_URL") ?? "";
  const anonKey = values.get("NEXT_PUBLIC_SUPABASE_ANON_KEY") ?? "";
  const serviceKey = values.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !anonKey || !serviceKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL / ANON_KEY / SERVICE_ROLE_KEY absents de .env.local");
  }
  return { url, anonKey, serviceKey };
}

async function adminJson(
  env: Env,
  path: string,
  init: { method: string; body?: unknown },
): Promise<Record<string, unknown>> {
  const response = await fetch(`${env.url}${path}`, {
    method: init.method,
    headers: {
      apikey: env.serviceKey,
      Authorization: `Bearer ${env.serviceKey}`,
      "Content-Type": "application/json",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  return (await response.json()) as Record<string, unknown>;
}

/** Lecture REST avec la session utilisateur : c'est ici que RLS s'applique. */
async function userQuery(
  env: Env,
  accessToken: string,
  query: string,
): Promise<{ ok: boolean; rows: unknown[]; error: string | null }> {
  const response = await fetch(`${env.url}/rest/v1/${query}`, {
    headers: { apikey: env.anonKey, Authorization: `Bearer ${accessToken}` },
  });
  const text = await response.text();
  if (!response.ok) return { ok: false, rows: [], error: text };
  return { ok: true, rows: JSON.parse(text) as unknown[], error: null };
}

async function main(): Promise<void> {
  const env = loadEnv();
  const email = process.argv[2] ?? "limanseidoucairos9@gmail.com";

  const link = await adminJson(env, "/auth/v1/admin/generate_link", {
    method: "POST",
    body: { type: "magiclink", email },
  });
  const hashedToken = typeof link.hashed_token === "string" ? link.hashed_token : "";
  if (!hashedToken) throw new Error(`Lien magique impossible pour ${email}.`);

  const session = await adminJson(env, "/auth/v1/verify", {
    method: "POST",
    body: { type: "magiclink", token_hash: hashedToken },
  });
  const accessToken = typeof session.access_token === "string" ? session.access_token : "";
  if (!accessToken) throw new Error("Session impossible à ouvrir.");
  const userId = String((session.user as Record<string, unknown> | undefined)?.id ?? "");

  const report: Record<string, unknown> = { email, userId, anomalies: [] as string[] };
  const anomalies = report.anomalies as string[];

  // 1) La boutique du vendeur (RLS `seller_profiles`).
  const shops = await userQuery(env, accessToken, `seller_profiles?select=id,shop_name&user_id=eq.${userId}`);
  if (!shops.ok) anomalies.push(`seller_profiles : ${shops.error}`);
  const sellerId = String((shops.rows[0] as Record<string, unknown> | undefined)?.id ?? "");
  report.boutique = shops.rows[0] ?? null;

  // 2) Ses lignes de commande (RLS `order_items_read`).
  const items = sellerId
    ? await userQuery(
        env,
        accessToken,
        `order_items?select=order_id,seller_id,product_name,quantity,total_price&seller_id=eq.${sellerId}`,
      )
    : { ok: true, rows: [], error: null };
  if (!items.ok) anomalies.push(`order_items : ${items.error}`);
  report.lignesDeCommande = items.rows.length;

  // 3) Les commandes correspondantes (RLS `orders_seller_read`).
  const orderIds = [...new Set(items.rows.map((row) => String((row as Record<string, unknown>).order_id)))];
  const orders =
    orderIds.length > 0
      ? await userQuery(
          env,
          accessToken,
          `orders?select=id,status,total_amount,created_at&id=in.(${orderIds.join(",")})`,
        )
      : { ok: true, rows: [], error: null };
  if (!orders.ok) anomalies.push(`orders : ${orders.error}`);
  report.commandesVisiblesParLeVendeur = orders.rows;

  report.verdict =
    anomalies.length === 0
      ? "OK : le vendeur voit ses commandes (le tableau de bord est fonctionnel)."
      : "ANOMALIE : appliquer prisma/sql/43_fix_orders_rls_recursion.sql dans Supabase.";

  console.log(JSON.stringify(report, null, 2));
}

void main();
