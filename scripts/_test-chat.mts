/**
 * TEST RÉEL DU CHAT IBX AI (HTTP, session authentifiée de test).
 *   node ./node_modules/tsx/dist/cli.mjs scripts/_test-chat.mts http://localhost:3600
 */

import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

const baseUrl = process.argv[2] ?? "http://localhost:3600";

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
function check(label: string, ok: boolean, detail = "") {
  results.push([label, ok, detail]);
  console.log(`${ok ? "OK   " : "ECHEC"} ${label}${detail ? ` → ${detail}` : ""}`);
}

const stamp = Date.now();
const password = `Test-${stamp}-Aa1!`;
const emailA = `ibx-ai-chat-${stamp}@example.invalid`;
const emailB = `ibx-ai-chat-b-${stamp}@example.invalid`;

async function createUser(email: string): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(error?.message ?? "création impossible");
  return data.user.id;
}

async function token(email: string): Promise<string> {
  const { data, error } = await admin.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(error?.message ?? "connexion impossible");
  return data.session.access_token;
}

async function call(path: string, accessToken: string, init: RequestInit = {}) {
  return fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${accessToken}`,
    },
  });
}

async function readEvents(response: Response): Promise<Array<Record<string, unknown>>> {
  const text = await response.text();
  return text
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
}

const userA = await createUser(emailA);
const userB = await createUser(emailB);

try {
  const tokenA = await token(emailA);
  const tokenB = await token(emailB);

  /* 1) Accès et dotation automatique du plan gratuit. */
  const creditsRes = await call("/api/ibx-ai/credits", tokenA);
  const creditsPayload = (await creditsRes.json()) as Record<string, any>;
  const before = Number(creditsPayload?.data?.balance?.available ?? 0);
  check(
    "plan actif + crédits disponibles",
    creditsPayload?.data?.access?.hasAccess === true && before > 0,
    `plan=${creditsPayload?.data?.plan?.code ?? "aucun"} · crédits=${before}`,
  );

  /* 2) Message réel au fournisseur. */
  const chat = await call("/api/ibx-ai/chat", tokenA, {
    method: "POST",
    body: JSON.stringify({ message: "Bonjour, que peux-tu faire pour moi ?" }),
  });
  check("chat répond en 200", chat.status === 200, `statut=${chat.status}`);

  const events = await readEvents(chat);
  const done = events.find((event) => event.type === "done") as
    | { reply?: string; conversationId?: string; credits?: number }
    | undefined;

  check("événement final reçu", Boolean(done), events.map((event) => String(event.type)).join(","));
  check(
    "réponse non vide du fournisseur",
    typeof done?.reply === "string" && done.reply.length > 3,
    String(done?.reply ?? "").slice(0, 70),
  );

  const conversationId = String(done?.conversationId ?? "");
  check("conversation créée", conversationId.length > 0, conversationId.slice(0, 8));

  /* 3) Historique, isolation, suppression. */
  if (conversationId) {
    const detail = await call(`/api/ibx-ai/conversations/${conversationId}`, tokenA);
    const detailPayload = (await detail.json()) as Record<string, any>;
    const messages = detailPayload?.data?.messages ?? [];
    check("historique conservé", messages.length >= 2, `${messages.length} message(s)`);

    const foreign = await call(`/api/ibx-ai/conversations/${conversationId}`, tokenB);
    check("conversation d'autrui inaccessible", foreign.status === 404, `statut=${foreign.status}`);

    const listB = await call("/api/ibx-ai/conversations", tokenB);
    const listBPayload = (await listB.json()) as Record<string, any>;
    const leaked = (listBPayload?.data?.conversations ?? []).filter(
      (entry: { id: string }) => entry.id === conversationId,
    );
    check("la liste de B ne contient pas la conversation de A", leaked.length === 0);

    const removed = await call(`/api/ibx-ai/conversations/${conversationId}`, tokenA, {
      method: "DELETE",
    });
    check("suppression par le propriétaire", removed.status === 200, `statut=${removed.status}`);
  }

  /* 4) Crédits consommés. */
  const afterRes = await call("/api/ibx-ai/credits", tokenA);
  const afterPayload = (await afterRes.json()) as Record<string, any>;
  const after = Number(afterPayload?.data?.balance?.available ?? 0);
  check("crédits consommés", after < before, `${before} → ${after}`);
} finally {
  for (const userId of [userA, userB]) {
    await admin.from("ibx_ai_messages").delete().eq("user_id", userId);
    await admin.from("ibx_ai_conversations").delete().eq("user_id", userId);
    await admin.from("ibx_ai_actions").delete().eq("user_id", userId);
    await admin.from("ibx_ai_credit_entries").delete().eq("user_id", userId);
    await admin.from("ibx_ai_credit_grants").delete().eq("user_id", userId);
    await admin.from("ibx_ai_credit_wallets").delete().eq("user_id", userId);
    await admin.from("ibx_ai_subscriptions").delete().eq("user_id", userId);
    await admin.auth.admin.deleteUser(userId).catch(() => undefined);
  }
  console.log("\nComptes de test supprimés.");
}

const failed = results.filter(([, ok]) => !ok);
console.log(`\nRésultat : ${results.length - failed.length}/${results.length} vérifications OK.`);
process.exit(failed.length === 0 ? 0 : 1);

