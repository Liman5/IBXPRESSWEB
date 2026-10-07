/**
 * IBXpress – Diagnostic de la BASE pour l'IA (LECTURE SEULE).
 *
 * Répond à une question simple : « pourquoi l'interrupteur de l'IA ne tient-il
 * pas ? » — en vérifiant l'état RÉEL de la base, sans rien modifier.
 *
 * Usage :   node scripts/check-ai-db.mjs
 *
 * Aucune écriture (uniquement des SELECT), aucun secret affiché.
 */

import { readFileSync } from "node:fs";

import { createClient } from "@supabase/supabase-js";

function envFromFile(path) {
  const out = {};
  let raw = "";
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return out;
  }
  for (const line of raw.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (match) out[match[1]] = match[2];
  }
  return out;
}

const env = { ...envFromFile(".env.local"), ...envFromFile(".env"), ...process.env };
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.log("URL ou clé service absente de .env.local : impossible de vérifier la base.");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

function isMissing(error) {
  if (!error) return false;
  return (
    error.code === "42P01" || /does not exist|n'existe pas|schema cache/i.test(error.message ?? "")
  );
}

async function check(label, run) {
  try {
    const result = await run();
    if (result.error) {
      if (isMissing(result.error)) {
        return { label, state: "absente", detail: "à créer (migration à exécuter)" };
      }
      return { label, state: "erreur", detail: result.error.message || JSON.stringify(result.error) };
    }
    return { label, state: "présente", detail: result.note ?? "", missingRow: result.missingRow };
  } catch (error) {
    return { label, state: "erreur", detail: String(error?.message ?? error) };
  }
}

console.log("\n① Tables et colonnes de l'IA\n");

const results = [];

results.push(
  await check("ai_settings (migration 77)", async () => {
    const { data, error } = await supabase
      .from("ai_settings")
      .select("id, enabled, disabled_tasks, enabled_providers, user_daily_request_limit, updated_at")
      .eq("id", 1)
      .maybeSingle();

    if (error) return { error };
    if (!data) {
      return {
        error: null,
        missingRow: true,
        note: "TABLE VIDE : la ligne id=1 est absente → l'interrupteur ne peut pas s'enregistrer",
      };
    }
    return {
      error: null,
      note:
        `ligne id=1 → enabled=${data.enabled === true}`
        + ` · fonctions coupées=${(data.disabled_tasks ?? []).length}`
        + ` · fournisseurs autorisés=${(data.enabled_providers ?? []).length}`
        + ` · ROUTAGE=${JSON.stringify(data.routing ?? {})}`
        + ` · modifiée=${data.updated_at ?? "jamais"}`,
    };
  }),
);

results.push(
  await check("ai_provider_prices (migration 77)", async () => {
    // `head: false` volontairement : une requête HEAD renvoie un corps vide, donc
    // un message d'erreur VIDE — impossible de savoir ce qui manque.
    const { data, error, count } = await supabase
      .from("ai_provider_prices")
      .select("provider", { count: "exact" })
      .limit(1);
    if (error) return { error };
    void data;
    return { error: null, note: `${count ?? 0} prix enregistré(s) — 0 = coûts « inconnus »` };
  }),
);

results.push(
  await check("ai_usage_events (migration 77)", async () => {
    const { data, error, count } = await supabase
      .from("ai_usage_events")
      .select("id", { count: "exact" })
      .limit(1);
    if (error) return { error };
    void data;
    return { error: null, note: `${count ?? 0} appel(s) journalisé(s)` };
  }),
);

results.push(
  await check("ai_embeddings (migration 78)", async () => {
    const { data, error, count } = await supabase
      .from("ai_embeddings")
      .select("id", { count: "exact" })
      .limit(1);
    if (error) return { error };
    void data;
    return { error: null, note: `${count ?? 0} produit(s) indexé(s)` };
  }),
);

results.push(
  await check("product_media.ai_generated (migration 79)", async () => {
    const { error } = await supabase.from("product_media").select("ai_generated, ai_disclosure").limit(1);
    if (error) return { error };
    return { error: null, note: "étiquette « image IA » en place" };
  }),
);

results.push(
  await check("product_media.is_ai_proposal (migration 80)", async () => {
    const { error } = await supabase.from("product_media").select("is_ai_proposal").limit(1);
    if (error) return { error };
    return { error: null, note: "propositions IA (non publiées sans accord) en place" };
  }),
);

results.push(
  await check("messages / conversations (migration 52)", async () => {
    const { error } = await supabase.from("messages").select("id").limit(1);
    if (error) return { error };
    return { error: null, note: "chat présent (voir 81 pour le temps réel)" };
  }),
);

for (const item of results) {
  const mark =
    item.state === "présente" ? "OK      " : item.state === "absente" ? "ABSENTE " : "ERREUR  ";
  console.log(`  ${mark} ${item.label.padEnd(42)} ${item.detail}`);
}

console.log("\n② Comptes administrateurs et droits sur l'IA\n");

const adminPermissionsByLevel = {
  owner: ["ai.view", "ai.manage", "ai.settings"],
  admin: ["ai.view", "ai.manage", "ai.settings"],
  operations: ["ai.view"],
  support: ["ai.view"],
  finance: ["ai.view"],
};

const adminsCheck = await check("admins (comptes nommés)", async () => {
  const { data, error } = await supabase.from("admins").select("level, permissions, is_active");
  if (error) return { error };
  const rows = data ?? [];
  const lines = rows.map((row) => {
    const level = String(row.level ?? "?");
    const extra = Array.isArray(row.permissions) ? row.permissions : [];
    const base = adminPermissionsByLevel[level] ?? [];
    const can = new Set([...base, ...extra]);
    const state = row.is_active === true ? "" : " (INACTIF)";
    return `${level}${state} → ${can.has("ai.settings") ? "PEUT couper l'IA" : "ne peut QUE consulter"}`;
  });
  return { error: null, note: rows.length === 0 ? "aucun compte nommé" : lines.join(" | ") };
});
console.log(`  ${adminsCheck.state === "présente" ? "OK      " : "PROBLÈME"} ${adminsCheck.label.padEnd(42)} ${adminsCheck.detail}`);

const legacyCheck = await check("profiles.role = 'admin' (héritage)", async () => {
  const { data, error } = await supabase.from("profiles").select("id, role").eq("role", "admin");
  if (error) return { error };
  return {
    error: null,
    note: `${(data ?? []).length} compte(s) — le niveau « admin » hérité PEUT couper l'IA`,
  };
});
console.log(`  ${legacyCheck.state === "présente" ? "OK      " : "PROBLÈME"} ${legacyCheck.label.padEnd(42)} ${legacyCheck.detail}`);

console.log("\n③ Verdict\n");

const missing = results.filter((item) => item.state !== "présente");
const settingsCheck = results[0];

if (missing.length === 0 && !settingsCheck.missingRow) {
  console.log("  Toutes les migrations IA sont en place : l'interrupteur peut s'enregistrer.");
  console.log("  Si le panneau ne tient toujours pas le réglage, rechargez /admin puis réessayez.");
} else {
  for (const item of missing) {
    console.log(`  À CORRIGER : ${item.label} — ${item.detail}`);
  }
  console.log("\n  Ordre d'exécution dans Supabase (SQL Editor) :");
  console.log("    77_ai_core.sql → 78_ai_embeddings.sql → 79_ai_media_label.sql");
  console.log("    → 80_ai_image_proposals.sql → 81_chat_realtime.sql");

  if (settingsCheck.state !== "présente") {
    console.log("\n  La table ai_settings manque : les réglages viennent alors de l'environnement");
    console.log("  (.env.local : IBX_AI_ENABLED=1) — l'interrupteur de l'admin ne peut donc");
    console.log("  ni activer ni couper réellement l'IA.");
  } else {
    console.log("\n  La table des réglages EXISTE : l'interrupteur de /admin > Centre de contrôle IA");
    console.log("  peut donc enregistrer. Corrigez seulement les migrations manquantes ci-dessus.");
  }
}

if (settingsCheck.missingRow) {
  console.log("\n  La table existe mais la ligne id=1 manque. Correctif (SQL Editor) :");
  console.log("    INSERT INTO public.ai_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;");
}

console.log("");
