/**
 * IBXpress – IBX AI Core : la FAÇADE (orchestrateur), avec un client simulé.
 *
 * Ces tests traversent tout l'enchaînement — réglages, routage, budget, journal —
 * SANS réseau, SANS clé réelle et SANS base réelle. Ils vérifient la promesse
 * centrale : rien ne part chez un fournisseur quand c'est interdit, et le motif
 * est toujours lisible.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { AI_TASKS } from "../../app/lib/ai/constants";
import { runAiTask } from "../../app/lib/ai/facade";
import type { AiServiceClient } from "../../app/lib/ai/types";

type Row = Record<string, unknown>;

interface Stub {
  client: AiServiceClient;
  /** Lignes réellement insérées dans `ai_usage_events`. */
  inserts: Row[];
}

/**
 * Client minimal : une « table » est un tableau de lignes. Toute requête résout
 * `{ data, count, error: null }`, et les écritures sont capturées.
 */
function stubClient(tables: Record<string, Row[]>): Stub {
  const inserts: Row[] = [];

  function query(table: string): Row {
    const rows = tables[table] ?? [];
    const chain: Record<string, unknown> = {};
    const passthrough = () => chain;

    Object.assign(chain, {
      select: passthrough,
      eq: passthrough,
      gte: passthrough,
      lte: passthrough,
      order: passthrough,
      limit: passthrough,
      update: passthrough,
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      single: async () => ({ data: rows[0] ?? null, error: null }),
      insert: async (row: Row) => {
        inserts.push(row);
        return { error: null };
      },
      upsert: async () => ({ error: null }),
      then: (resolve: (value: unknown) => unknown) =>
        resolve({ data: rows, count: rows.length, error: null }),
    });

    return chain;
  }

  return {
    client: { from: (table: string) => query(table) } as unknown as AiServiceClient,
    inserts,
  };
}

const SETTINGS_ENABLED: Row = {
  enabled: true,
  disabled_tasks: [],
  enabled_providers: [],
  daily_budget_usd: null,
  monthly_budget_usd: null,
  user_daily_request_limit: 0,
  routing: {},
};

const TODAY_VIEW_ROW: Row = {
  day: new Date().toISOString(),
  provider: "deepseek",
  model: "deepseek-chat",
  task: "translation",
  requests: 5,
  ok_count: 5,
  not_ok_count: 0,
  cache_hits: 0,
  tokens_in: 1_000,
  tokens_out: 500,
  images: 0,
  cost_estimate_usd: 5,
  unknown_cost_calls: 0,
};

const DEEPSEEK_PRICE: Row = {
  provider: "deepseek",
  model: "deepseek-chat",
  input_per_1k_usd: 0.001,
  output_per_1k_usd: 0.002,
  per_image_usd: null,
  is_active: true,
};

const PROVIDER_KEYS = ["DEEPSEEK_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"];

/** Environnement sans aucune clé de fournisseur (le temps d'un test). */
async function withoutProviderKeys<T>(run: () => Promise<T>): Promise<T> {
  const saved = PROVIDER_KEYS.map((key) => [key, process.env[key]] as const);
  for (const key of PROVIDER_KEYS) delete process.env[key];
  try {
    return await run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/** Environnement avec une clé DeepSeek factice : AUCUN appel réseau ne doit partir. */
async function withFakeDeepseekKey<T>(run: () => Promise<T>): Promise<T> {
  const saved = PROVIDER_KEYS.map((key) => [key, process.env[key]] as const);
  for (const key of PROVIDER_KEYS) delete process.env[key];
  process.env.DEEPSEEK_API_KEY = "cle-de-test-jamais-utilisee";
  try {
    return await run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

describe("façade : ce qui ne part jamais", () => {
  it("un texte vide ne déclenche aucun appel", async () => {
    const stub = stubClient({ ai_settings: [SETTINGS_ENABLED] });

    const result = await runAiTask({
      task: AI_TASKS.TRANSLATION,
      text: "   ",
      system: "système",
      supabase: stub.client,
    });

    assert.equal(result.ok, false);
    assert.equal(result.status, "skipped");
    assert.equal(result.provider, null);
    assert.match(result.reason, /vide/i);
    assert.equal(stub.inserts.length, 1, "la tentative est tout de même consignée");
  });

  it("l'IA coupée refuse, avec un motif lisible", async () => {
    const stub = stubClient({ ai_settings: [{ ...SETTINGS_ENABLED, enabled: false }] });

    const result = await runAiTask({
      task: AI_TASKS.TRANSLATION,
      text: "Bonjour",
      system: "système",
      supabase: stub.client,
    });

    assert.equal(result.status, "skipped");
    assert.match(result.reason, /désactivée/i);
    assert.equal(stub.inserts[0]?.status, "skipped");
  });

  it("sans aucune clé, le motif nomme les variables attendues", async () => {
    await withoutProviderKeys(async () => {
      const stub = stubClient({ ai_settings: [SETTINGS_ENABLED] });

      const result = await runAiTask({
        task: AI_TASKS.TRANSLATION,
        text: "Bonjour",
        system: "système",
        supabase: stub.client,
      });

      assert.equal(result.status, "skipped");
      assert.match(result.reason, /Aucun fournisseur IA n'est configuré/i);
      assert.match(result.reason, /DEEPSEEK_API_KEY/);
    });
  });

  it("une fonction sans fournisseur capable est refusée AVANT tout appel", async () => {
    await withFakeDeepseekKey(async () => {
      const stub = stubClient({ ai_settings: [SETTINGS_ENABLED] });

      const result = await runAiTask({
        task: AI_TASKS.IMAGE_ENHANCE,
        text: "photo du produit",
        system: "système",
        supabase: stub.client,
      });

      assert.equal(result.status, "skipped");
      assert.match(result.reason, /ne sait traiter/i);
      assert.equal(stub.inserts[0]?.task, AI_TASKS.IMAGE_ENHANCE);
    });
  });

  it("le budget refuse AVANT tout appel, et le refus est journalisé comme tel", async () => {
    await withFakeDeepseekKey(async () => {
      const stub = stubClient({
        ai_settings: [{ ...SETTINGS_ENABLED, daily_budget_usd: 0.01 }],
        v_ai_usage_daily: [TODAY_VIEW_ROW],
        ai_provider_prices: [DEEPSEEK_PRICE],
      });

      const result = await runAiTask({
        task: AI_TASKS.TRANSLATION,
        text: "Bonjour, livrez-vous à Abidjan ?",
        system: "système",
        supabase: stub.client,
      });

      assert.equal(result.ok, false);
      assert.equal(result.status, "refused", "un refus n'est pas un échec technique");
      assert.equal(result.text, null);
      assert.match(result.reason, /Plafond de dépense IA du jour/i);
      assert.equal(stub.inserts[0]?.status, "refused");
      assert.equal(stub.inserts[0]?.cost_estimate_usd, null, "aucun coût inventé");
    });
  });

  it("un texte trop long est refusé, sans être tronqué en silence", async () => {
    const stub = stubClient({ ai_settings: [SETTINGS_ENABLED] });

    const result = await runAiTask({
      task: AI_TASKS.TRANSLATION,
      text: "a".repeat(6_100),
      system: "système",
      supabase: stub.client,
    });

    assert.equal(result.status, "skipped");
    assert.match(result.reason, /longueur maximale/i);
  });
});

