/**
 * TEST RÉEL DE LA VISION (vendeur de test complet).
 *   node ./node_modules/tsx/dist/cli.mjs scripts/_test-vision.mts http://localhost:3600
 *
 * Vérifie : refus sans session, refus MIME, quota/plan, appel fournisseur réel
 * et — surtout — que les crédits sont RENDUS lorsque l'analyse échoue.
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
const email = `ibx-ai-vision-${stamp}@example.invalid`;
const password = `Test-${stamp}-Aa1!`;

const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const { data: created, error: createError } = await admin.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
});
if (createError || !created.user) throw new Error(createError?.message ?? "création impossible");

const userId = created.user.id;

async function balance(): Promise<number> {
  const { data } = await admin.rpc("ibx_ai_credit_balance", { p_user: userId });
  const row = (Array.isArray(data) ? data[0] : data) as { available?: number } | undefined;
  return Number(row?.available ?? 0);
}

try {
  /* Vendeur + abonnement Essentiel + 10 crédits. */
  const { data: seller } = await admin
    .from("seller_profiles")
    .insert({ user_id: userId, shop_name: `Test IA ${stamp}` })
    .select("id")
    .maybeSingle();

  const { data: plan } = await admin
    .from("ibx_ai_plans")
    .select("id")
    .eq("code", "essentiel")
    .maybeSingle();

  await admin.from("ibx_ai_subscriptions").insert({
    user_id: userId,
    plan_id: plan?.id,
    status: "active",
    current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    source: "admin",
  });

  await admin.rpc("ibx_ai_credit_grant", {
    p_user: userId,
    p_credits: 10,
    p_origin: "admin",
    p_idempotency_key: `vision-test-${stamp}`,
  });

  const { data: signIn } = await admin.auth.signInWithPassword({ email, password });
  const token = signIn?.session?.access_token ?? "";
  const auth = { Authorization: `Bearer ${token}` };

  check("fiche vendeur créée", Boolean(seller?.id));
  const initial = await balance();
  check(
    "crédits disponibles (dotation du plan + attribution)",
    initial >= 10,
    `solde=${initial}`,
  );

  /* 1) Sans session : 401. */
  const anonymous = await fetch(`${baseUrl}/api/ibx-ai/vision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  check("sans session : refusé", anonymous.status === 401, `statut=${anonymous.status}`);

  /* 2) Type MIME interdit : 400 (avant tout appel fournisseur). */
  const badMime = await fetch(`${baseUrl}/api/ibx-ai/vision`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ mimeType: "application/pdf", dataBase64: PNG_1PX }),
  });
  check("type MIME refusé", badMime.status === 400, `statut=${badMime.status}`);

  /* 2b) Contenu falsifié : type image mais octets arbitraires → refusé. */
  const fakeImage = await fetch(`${baseUrl}/api/ibx-ai/vision`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({
      mimeType: "image/png",
      dataBase64: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    }),
  });
  check("contenu d'image falsifié refusé", fakeImage.status === 400, `statut=${fakeImage.status}`);

  /* 3) Image réelle : analyse par le fournisseur (peut échouer si saturé). */
  const before = await balance();
  const analysis = await fetch(`${baseUrl}/api/ibx-ai/vision`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ mimeType: "image/png", dataBase64: PNG_1PX }),
  });
  const payload = (await analysis.json().catch(() => null)) as Record<string, unknown> | null;
  const after = await balance();

  const succeeded = analysis.status === 200;
  console.log(
    `     analyse : statut=${analysis.status} · ${String(
      payload?.error ?? (payload?.data as Record<string, unknown> | undefined)?.notice ?? "",
    ).slice(0, 90)}`,
  );

  check(
    "réponse honnête (brouillon ou erreur explicite)",
    succeeded || analysis.status === 422 || analysis.status === 502,
    `statut=${analysis.status}`,
  );

  if (succeeded) {
    check("crédits consommés après une analyse réussie", after < before, `${before} → ${after}`);
    const draft = (payload?.data as Record<string, unknown> | undefined)?.draft as
      | Record<string, unknown>
      | undefined;
    check("brouillon sans prix ni stock inventés", Boolean(draft) && !("price" in (draft ?? {})));
  } else {
    check("crédits RENDUS après un échec d'analyse", after === before, `${before} → ${after}`);
  }
} finally {
  for (const table of [
    "ibx_ai_credit_entries",
    "ibx_ai_credit_grants",
    "ibx_ai_credit_wallets",
    "ibx_ai_subscriptions",
    "ibx_ai_action_events",
    "ibx_ai_actions",
  ]) {
    await admin.from(table).delete().eq("user_id", userId);
  }
  await admin.from("seller_profiles").delete().eq("user_id", userId);
  await admin.auth.admin.deleteUser(userId).catch(() => undefined);
  console.log("\nCompte de test supprimé.");
}

const failed = results.filter(([, ok]) => !ok);
console.log(`\nRésultat : ${results.length - failed.length}/${results.length} vérifications OK.`);
process.exit(failed.length === 0 ? 0 : 1);
