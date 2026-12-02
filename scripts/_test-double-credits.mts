/**
 * TEST RÉEL — PAS DE DOUBLE DOTATION DE CRÉDITS APRÈS UN ACHAT.
 *
 *   node ./node_modules/tsx/dist/cli.mjs scripts/_test-double-credits.mts
 *
 * Reproduit exactement ce que fait la fonction d'achat (migration 123) :
 * un lot `origin = purchase` avec `plan_code` et `period_key`, puis la dotation
 * mensuelle demandée au chargement de l'écran. Avant correction, un second lot
 * identique était versé (2 500 → 5 000). Le test vérifie qu'il n'y en a qu'un.
 */

import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

import {
  ensureMonthlyGrant,
  getBalance,
  grantCredits,
} from "../app/lib/ibx-ai/credits/creditsService";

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
const email = `ibx-ai-credits-${stamp}@example.invalid`;
const periodKey = new Date().toISOString().slice(0, 7);

const { data: created, error } = await admin.auth.admin.createUser({
  email,
  password: `Test-${stamp}-Aa1!`,
  email_confirm: true,
});
if (error || !created.user) throw new Error(error?.message ?? "création impossible");
const userId = created.user.id;

try {
  const supabase = admin;

  /* 1) Ce que fait l'ACHAT : un lot « purchase » pour le forfait Business. */
  await grantCredits(supabase, {
    userId,
    credits: 2500,
    origin: "purchase",
    idempotencyKey: `purchase:test-${stamp}`,
    planCode: "business",
    periodKey,
    note: "Forfait Business (test)",
  });

  const afterPurchase = await getBalance(supabase, userId);
  check("1. achat : 2 500 crédits versés", afterPurchase.available === 2500, `${afterPurchase.available}`);

  /* 2) Ce que fait l'OUVERTURE de l'écran : dotation mensuelle du plan. */
  const grant = await ensureMonthlyGrant(supabase, {
    userId,
    planCode: "business",
    monthlyCredits: 2500,
  });
  check("2. la dotation mensuelle ne verse RIEN de plus", grant.granted === false, `granted=${grant.granted}`);

  const afterOpen = await getBalance(supabase, userId);
  check(
    "2. solde inchangé après ouverture de l'écran (pas de 5 000)",
    afterOpen.available === 2500,
    `${afterOpen.available}`,
  );

  /* 3) Un autre forfait reste possible dans le même mois (cas d'un upgrade). */
  await grantCredits(supabase, {
    userId,
    credits: 900,
    origin: "purchase",
    idempotencyKey: `purchase:pro-${stamp}`,
    planCode: "pro",
    periodKey,
    note: "Forfait Pro (test)",
  });
  const pro = await ensureMonthlyGrant(supabase, { userId, planCode: "pro", monthlyCredits: 900 });
  const afterPro = await getBalance(supabase, userId);
  check("3. un autre forfait n'est pas bloqué", pro.granted === false && afterPro.available === 3400, `${afterPro.available}`);
} catch (error) {
  check("exécution sans exception", false, error instanceof Error ? error.message : String(error));
} finally {
  await admin.from("ibx_ai_credit_grants").delete().eq("user_id", userId);
  await admin.from("ibx_ai_credit_entries").delete().eq("user_id", userId);
  await admin.from("ibx_ai_credit_wallets").delete().eq("user_id", userId);
  await admin.auth.admin.deleteUser(userId);

  const passed = results.filter(([, ok]) => ok).length;
  console.log(`\nBILAN : ${passed}/${results.length} réussis`);
  process.exit(passed === results.length ? 0 : 1);
}
