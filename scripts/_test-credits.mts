/**
 * TEST RÉEL DES CRÉDITS (compte de test isolé, supprimé à la fin).
 *   node ./node_modules/tsx/dist/cli.mjs scripts/_test-credits.mts
 *
 * Scénarios : attribution, réservation, consommation, libération, idempotence,
 * concurrence, expiration, isolation (RLS).
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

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
const emailA = `ibx-ai-test-${stamp}@example.invalid`;
const emailB = `ibx-ai-test-b-${stamp}@example.invalid`;

async function balance(userId: string): Promise<{ available: number; reserved: number }> {
  const { data, error } = await admin.rpc("ibx_ai_credit_balance", { p_user: userId });
  if (error) throw new Error(`balance : ${error.message}`);
  const row = (Array.isArray(data) ? data[0] : data) as { available: number; reserved: number };
  return { available: Number(row?.available ?? 0), reserved: Number(row?.reserved ?? 0) };
}

function anonClient(accessToken: string): SupabaseClient {
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

async function scenariosCredits(userA: string, userB: string): Promise<void> {
  /* 1) Attribution de 100 crédits. */
  await admin.rpc("ibx_ai_credit_grant", {
    p_user: userA,
    p_credits: 100,
    p_origin: "admin",
    p_idempotency_key: `test-grant-${stamp}`,
    p_note: "Test automatisé",
  });
  check("attribution de 100 crédits", (await balance(userA)).available === 100);

  /* 2) Rejeu de la MÊME attribution : aucun doublon. */
  await admin.rpc("ibx_ai_credit_grant", {
    p_user: userA,
    p_credits: 100,
    p_origin: "admin",
    p_idempotency_key: `test-grant-${stamp}`,
    p_note: "Rejeu",
  });
  check("rejeu d'attribution (idempotence)", (await balance(userA)).available === 100);

  /* 3) Réservation de 20 puis consommation. */
  await admin.rpc("ibx_ai_credit_reserve", { p_user: userA, p_credits: 20, p_tool: "test.tool" });
  const reserved = await balance(userA);
  check(
    "réservation de 20",
    reserved.available === 80 && reserved.reserved === 20,
    `dispo=${reserved.available} réservé=${reserved.reserved}`,
  );

  await admin.rpc("ibx_ai_credit_commit", { p_user: userA, p_credits: 20, p_tool: "test.tool" });
  const committed = await balance(userA);
  check(
    "consommation de 20",
    committed.available === 80 && committed.reserved === 0,
    `dispo=${committed.available} réservé=${committed.reserved}`,
  );

  /* 4) Réservation puis libération : aucun crédit consommé. */
  await admin.rpc("ibx_ai_credit_reserve", { p_user: userA, p_credits: 20, p_tool: "test.tool" });
  await admin.rpc("ibx_ai_credit_release", { p_user: userA, p_credits: 20, p_tool: "test.tool" });
  const released = await balance(userA);
  check(
    "libération après échec",
    released.available === 80 && released.reserved === 0,
    `dispo=${released.available} réservé=${released.reserved}`,
  );

  /* 5) Réservation au-delà du solde : refusée. */
  const overdraft = await admin.rpc("ibx_ai_credit_reserve", {
    p_user: userA,
    p_credits: 500,
    p_tool: "test.tool",
  });
  check(
    "réservation au-delà du solde refusée",
    Boolean(overdraft.error) && /INSUFFISANTS/.test(overdraft.error?.message ?? ""),
    overdraft.error?.message?.slice(0, 55) ?? "",
  );

  /* 6) Concurrence : deux réservations de 50 sur 80 disponibles. */
  const [first, second] = await Promise.all([
    admin.rpc("ibx_ai_credit_reserve", { p_user: userA, p_credits: 50, p_tool: "concurrent" }),
    admin.rpc("ibx_ai_credit_reserve", { p_user: userA, p_credits: 50, p_tool: "concurrent" }),
  ]);
  const successes = [first, second].filter((call) => !call.error).length;
  const concurrent = await balance(userA);
  check(
    "concurrence : une seule réservation réussit",
    successes === 1 && concurrent.reserved === 50 && concurrent.available === 30,
    `succès=${successes} dispo=${concurrent.available} réservé=${concurrent.reserved}`,
  );

  await admin.rpc("ibx_ai_credit_release", { p_user: userA, p_credits: 50, p_tool: "concurrent" });
  check("solde restauré après libération", (await balance(userA)).available === 80);

  /* 7) Expiration : un lot périmé ne compte pas. */
  await admin.rpc("ibx_ai_credit_grant", {
    p_user: userB,
    p_credits: 40,
    p_origin: "promo",
    p_expires_at: new Date(Date.now() - 60_000).toISOString(),
    p_idempotency_key: `test-expired-${stamp}`,
  });
  check("lot expiré ignoré", (await balance(userB)).available === 0);

  await admin.rpc("ibx_ai_credit_expire", { p_user: userB });
  check("purge d'expiration sans erreur", (await balance(userB)).available === 0);

  await admin.rpc("ibx_ai_credit_grant", {
    p_user: userB,
    p_credits: 15,
    p_origin: "bonus",
    p_idempotency_key: `test-bonus-${stamp}`,
  });
  check("nouvelle attribution créditée", (await balance(userB)).available === 15);
}


async function scenariosIsolation(userA: string, userB: string): Promise<void> {
  const { data: signIn, error: signInError } = await admin.auth.signInWithPassword({
    email: emailA,
    password,
  });
  const accessToken = signIn?.session?.access_token;

  if (!accessToken) {
    check("session de test obtenue", false, signInError?.message ?? "connexion impossible");
    return;
  }

  const asUser = anonClient(accessToken);

  const { data: ownRows } = await asUser.from("ibx_ai_credit_grants").select("id, user_id");
  check(
    "RLS : lecture des lots limitée à son compte",
    (ownRows ?? []).length > 0 && (ownRows ?? []).every((row) => row.user_id === userA),
    `${(ownRows ?? []).length} ligne(s)`,
  );

  const { data: otherRows } = await asUser
    .from("ibx_ai_credit_grants")
    .select("id")
    .eq("user_id", userB);
  check("RLS : lots d'un autre compte invisibles", (otherRows ?? []).length === 0);

  /* Aucune policy d'écriture : l'ajout direct doit être refusé. */
  const { error: writeError } = await asUser
    .from("ibx_ai_credit_grants")
    .insert({ user_id: userA, origin: "admin", credits: 9999, remaining: 9999 });
  check("RLS : attribution directe refusée", Boolean(writeError), writeError?.code ?? "");

  /* La fonction de crédit n'est pas exécutable par le client. */
  const { error: rpcError } = await asUser.rpc("ibx_ai_credit_grant", {
    p_user: userA,
    p_credits: 500,
    p_origin: "admin",
  });
  check("fonction de crédit fermée au client", Boolean(rpcError), rpcError?.code ?? "");

  /* Lecture du solde d'un AUTRE compte via la fonction : refusée ou vide. */
  const { error: otherBalanceError } = await asUser.rpc("ibx_ai_credit_balance", { p_user: userB });
  check(
    "solde d'un autre compte inaccessible",
    Boolean(otherBalanceError),
    otherBalanceError?.code ?? "aucune erreur",
  );
}

async function main(): Promise<void> {
  const createdA = await admin.auth.admin.createUser({
    email: emailA,
    password,
    email_confirm: true,
  });
  const createdB = await admin.auth.admin.createUser({
    email: emailB,
    password,
    email_confirm: true,
  });

  if (!createdA.data.user || !createdB.data.user) {
    throw new Error(
      `Création des comptes de test impossible : ${createdA.error?.message ?? createdB.error?.message}`,
    );
  }

  const userA = createdA.data.user.id;
  const userB = createdB.data.user.id;
  console.log(`Comptes de test : A=${userA.slice(0, 8)} B=${userB.slice(0, 8)}\n`);

  try {
    await scenariosCredits(userA, userB);
    console.log("");
    await scenariosIsolation(userA, userB);
  } finally {
    await admin.from("ibx_ai_credit_entries").delete().in("user_id", [userA, userB]);
    await admin.from("ibx_ai_credit_grants").delete().in("user_id", [userA, userB]);
    await admin.from("ibx_ai_credit_wallets").delete().in("user_id", [userA, userB]);
    await admin.auth.admin.deleteUser(userA).catch(() => undefined);
    await admin.auth.admin.deleteUser(userB).catch(() => undefined);
    console.log("\nComptes de test supprimés.");
  }

  const failed = results.filter(([, ok]) => !ok);
  console.log(`\nRésultat : ${results.length - failed.length}/${results.length} vérifications OK.`);
  process.exit(failed.length === 0 ? 0 : 1);
}

await main();

