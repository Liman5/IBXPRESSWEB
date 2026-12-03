/**
 * TEST RÉEL — AGENT : recherche tolérante, historique d'actions, vision.
 *
 *   node ./node_modules/tsx/dist/cli.mjs scripts/_test-agent.mts http://localhost:3800
 */

import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

console.log("TEST AGENT — démarrage");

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

/** PNG 1×1 valide (signature binaire réelle). */
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";

const stamp = Date.now();
const password = `Test-${stamp}-Aa1!`;
const email = `ibx-ai-agent-${stamp}@example.invalid`;

const { data: created, error } = await admin.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
});
if (error || !created.user) throw new Error(error?.message ?? "création impossible");
const userId = created.user.id;
console.log("→ compte de test créé");

let sellerId = "";

async function turn(token: string, message: string, extra: Record<string, unknown> = {}) {
  const response = await fetch(`${baseUrl}/api/ibx-ai/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, ...extra }),
  });
  const raw = await response.text();
  const events = raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line) as Record<string, unknown>;
      } catch {
        return { type: "unparsable" };
      }
    });
  const done = events.find((event) => event.type === "done") as Record<string, any> | undefined;
  return {
    status: response.status,
    events,
    reply: String(done?.reply ?? ""),
    payload: (done?.payload ?? null) as Record<string, any> | null,
    action: (done?.action ?? null) as Record<string, any> | null,
    conversationId: done?.conversationId as string | undefined,
  };
}

try {
  const { data: shop } = await admin
    .from("seller_profiles")
    .insert({ user_id: userId, shop_name: `Boutique Agent ${stamp}` })
    .select("id")
    .maybeSingle();
  sellerId = String((shop as { id: string }).id);

  for (const product of [
    { name: "Meuble Salon", category: "Home & Furniture", price: 20000, stock: 5 },
    { name: "iPhone 13", category: "Electronics", price: 350000, stock: 2 },
  ]) {
    await admin.from("products").insert({
      seller_id: sellerId,
      description: `${product.name} en bon état.`,
      is_active: true,
      ...product,
    });
  }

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

  /* 1) Recherche tolérante : « mes meubles » doit trouver « Meuble Salon ». */
  const search = await turn(token, "Montre-moi mes meubles.");
  const items = Array.isArray(search.payload?.items) ? search.payload.items : [];
  const names = items.map((item: Record<string, unknown>) => String(item.name ?? ""));
  check(
    "1. « mes meubles » trouve le produit",
    names.some((name) => name.toLowerCase().includes("meuble")),
    names.join(", ") || "aucun",
  );

  /* 2) Modification de stock préparée puis réellement exécutée. */
  const update = await turn(token, "Ajoute 5 unités au stock du meuble.", {
    conversationId: search.conversationId,
  });
  const payload = (update.action?.payload ?? {}) as Record<string, unknown>;
  check("2. brouillon de stock préparé", Number(payload.stock_add) === 5, `stock_add=${String(payload.stock_add)}`);

  const approve = await fetch(`${baseUrl}/api/ibx-ai/actions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      action: "approve",
      actionId: update.action?.id,
      hash: update.action?.payloadHash,
    }),
  });
  const approvePayload = (await approve.json()) as Record<string, any>;
  check("2. action exécutée", approve.status === 200, approvePayload?.error ?? approvePayload?.data?.message ?? "");

  const { data: afterStock } = await admin
    .from("products")
    .select("stock")
    .eq("seller_id", sellerId)
    .eq("name", "Meuble Salon")
    .maybeSingle();
  const stock = Number((afterStock as { stock?: number } | null)?.stock);
  check("2. stock réellement augmenté (5 → 10)", stock === 10, String(stock));

  /* 3) Historique RÉEL des actions. */
  const history = await turn(token, "Qu'est-ce que tu viens de modifier ?", {
    conversationId: update.conversationId,
  });
  const historyItems = Array.isArray(history.payload?.items) ? history.payload.items : [];
  const executed = historyItems.find((item: Record<string, any>) => item.status === "executed");
  check("3. historique consulté (actions.recent)", historyItems.length > 0, `${historyItems.length} action(s)`);
  check(
    "3. la modification exécutée est retrouvée",
    Boolean(executed) && String(executed?.summary ?? "").toLowerCase().includes("meuble"),
    String(executed?.summary ?? "aucune"),
  );

  /* 4) Vision : le CONTENU de l'image est réellement transmis. */
  const vision = await turn(token, "Voici mon produit, que vois-tu ?", {
    images: [{ mimeType: "image/png", dataBase64: PNG }],
    localImages: 1,
    conversationId: history.conversationId,
  });
  const sawVisionStatus = vision.events.some(
    (event) => (event as Record<string, unknown>).type === "status" && (event as Record<string, unknown>).step === "vision",
  );
  check("4. étape d'analyse d'image déclenchée", sawVisionStatus, `statut=${vision.status}`);
  check("4. réponse non vide", vision.reply.trim().length > 0, vision.reply.slice(0, 90));

  const analysed = typeof vision.payload?.vision?.description === "string";
  check(
    "4. analyse conservée OU échec annoncé honnêtement",
    analysed || /image|photo|analys/i.test(vision.reply),
    analysed ? "description enregistrée" : "échec fournisseur annoncé",
  );

  /* 5) Image falsifiée : refusée explicitement (pas d'analyse inventée). */
  /*
   * 5) Type ANNONCÉ ≠ CONTENU RÉEL : refusé explicitement (une image PNG
   *    déclarée JPEG ne doit pas être analysée à l'aveugle).
   */
  const bad = await fetch(`${baseUrl}/api/ibx-ai/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      message: "test",
      images: [{ mimeType: "image/jpeg", dataBase64: PNG }],
    }),
  });
  check("5. image dont le type ment est refusée", bad.status === 400, `statut=${bad.status}`);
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
  /* `exitCode` plutôt que `exit()` : laisse stdout se vider complètement. */
  process.exitCode = passed === results.length ? 0 : 1;
}
