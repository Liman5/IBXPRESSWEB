/**
 * TEST RÉEL — MÉMOIRE DE CONVERSATION (« ce produit » sans le nommer).
 *
 *   node ./node_modules/tsx/dist/cli.mjs scripts/_test-context.mts http://localhost:3800
 *
 * 1. le vendeur demande ses produits (les cartes sont affichées par l'interface,
 *    pas recopiées par le modèle) ;
 * 2. il dit « change le prix de ce produit » SANS le nommer.
 * Attendu : l'assistant retrouve le produit évoqué et prépare la modification,
 * au lieu de redemander « de quel produit parlez-vous ? ».
 */

import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

const baseUrl = process.argv[2] ?? "http://localhost:3800";

function loadEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return env;
}

const env = loadEnv();
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const results: Array<[string, boolean, string]> = [];
function check(label: string, ok: boolean, detail = ""): void {
  results.push([label, ok, detail]);
  console.log(`${ok ? "OK   " : "ECHEC"} ${label}${detail ? ` → ${detail}` : ""}`);
}

const stamp = Date.now();
const password = `Test-${stamp}-Aa1!`;
const email = `ibx-ai-ctx-${stamp}@example.invalid`;

const { data: created, error } = await admin.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
});
if (error || !created.user) throw new Error(error?.message ?? "création impossible");
const userId = created.user.id;

let sellerId = "";
let productId = "";

function call(path: string, token: string, body: unknown): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

async function turn(token: string, message: string, conversationId?: string) {
  const response = await call("/api/ibx-ai/chat", token, { message, conversationId });
  const text = await response.text();
  const events = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line) as Record<string, any>;
      } catch {
        return { type: "unparsable" };
      }
    });
  const done = events.find((event) => event.type === "done") as Record<string, any> | undefined;
  return {
    status: response.status,
    conversationId: done?.conversationId as string | undefined,
    reply: String(done?.reply ?? ""),
    action: (done?.action ?? null) as Record<string, any> | null,
  };
}

try {
  const { data: shop } = await admin
    .from("seller_profiles")
    .insert({ user_id: userId, shop_name: `Boutique Contexte ${stamp}` })
    .select("id")
    .maybeSingle();
  sellerId = String((shop as { id: string }).id);

  const { data: product } = await admin
    .from("products")
    .insert({
      seller_id: sellerId,
      name: "Sac cuir contexte",
      description: "Sac en cuir véritable, coutures renforcées.",
      category: "Electronics",
      price: 7500,
      stock: 4,
      is_active: true,
    })
    .select("id")
    .maybeSingle();
  productId = String((product as { id: string }).id);

  const { data: session } = await admin.auth.signInWithPassword({ email, password });
  const token = String(session?.session?.access_token ?? "");

  await fetch(`${baseUrl}/api/ibx-ai/permissions`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      assistantEnabled: true,
      grants: { publish_product: true, update_product: true },
    }),
  });

  /* 1) Les produits du vendeur (cartes affichées, pas recopiées). */
  const first = await turn(token, "Quels sont mes produits ?");
  check("1. tour 1 répondu", first.status === 200, first.reply.slice(0, 80));

  /* 2) « ce produit » SANS le nommer. */
  const second = await turn(token, "Change le prix de ce produit à 9000 FCFA.", first.conversationId);
  const payload = (second.action?.payload ?? {}) as Record<string, unknown>;

  check("2. une action est préparée (aucune question redondante)", Boolean(second.action?.id), second.reply.slice(0, 110));
  check("2. le bon produit est retrouvé par la mémoire", payload.productId === productId, `${String(payload.productId ?? "aucun")}`);
  check("2. le prix demandé est bien celui du brouillon", Number(payload.price) === 9000, `${String(payload.price ?? "aucun")}`);
} catch (error) {
  check("exécution sans exception", false, error instanceof Error ? error.message : String(error));
} finally {
  if (sellerId) await admin.from("products").delete().eq("seller_id", sellerId);
  await admin.from("ibx_ai_actions").delete().eq("user_id", userId);
  await admin.from("ibx_ai_conversations").delete().eq("user_id", userId);
  await admin.from("seller_profiles").delete().eq("user_id", userId);
  await admin.auth.admin.deleteUser(userId);

  const passed = results.filter(([, ok]) => ok).length;
  console.log(`\nBILAN : ${passed}/${results.length} réussis`);
  process.exit(passed === results.length ? 0 : 1);
}
