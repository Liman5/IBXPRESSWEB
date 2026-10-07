/**
 * IBXpress – IBX AI Core : écriture des RÉGLAGES (client simulé).
 *
 * Ces tests protègent une règle de SÉCURITÉ et une règle d'HONNÊTETÉ :
 *   * une écriture sans effet ne doit JAMAIS être annoncée comme réussie (sinon
 *     l'administration croit avoir coupé l'IA alors qu'elle tourne encore) ;
 *   * deux réglages équivalents doivent être reconnus comme identiques même si la
 *     base renvoie les clés JSON dans un autre ordre (sinon fausse alerte).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  settingsFingerprint,
  updateAiSettings,
} from "../../app/lib/ai/settingsService";
import { defaultAiSettings } from "../../app/lib/ai/settingsPolicy";
import type { AiServiceClient, AiSettings } from "../../app/lib/ai/types";

type Row = Record<string, unknown>;

const PLAIN_ROW: Row = {
  id: 1,
  enabled: false,
  disabled_tasks: [],
  enabled_providers: [],
  daily_budget_usd: null,
  monthly_budget_usd: null,
  user_daily_request_limit: 0,
  routing: {},
  updated_by: null,
  updated_at: null,
};

/**
 * Client simulé : `row` est la ligne unique de `ai_settings`.
 * `applyWrites: false` simule une écriture SANS EFFET (droits, ligne ignorée).
 */
function fakeClient(options: { row?: Row | null; applyWrites?: boolean; readError?: Row } = {}) {
  let row = options.row === undefined ? { ...PLAIN_ROW } : options.row;

  const chain: Record<string, unknown> = {};
  const passthrough = () => chain;

  Object.assign(chain, {
    select: passthrough,
    eq: passthrough,
    maybeSingle: async () => ({ data: row, error: options.readError ?? null }),
    upsert: async (payload: Row) => {
      if (options.readError) return { error: options.readError };
      if (options.applyWrites !== false) row = { ...payload };
      return { error: null };
    },
  });

  return {
    client: { from: () => chain } as unknown as AiServiceClient,
    row: () => row,
  };
}

describe("écriture des réglages", () => {
  it("un enregistrement réellement appliqué est confirmé", async () => {
    const fake = fakeClient();

    const result = await updateAiSettings(fake.client, "admin-1", { enabled: true });

    assert.equal(result.ok, true, result.errors.join(" "));
    assert.equal(result.value?.enabled, true);
    assert.equal(fake.row()?.enabled, true, "la ligne a bien été écrite");
  });

  it("une écriture SANS EFFET n'est jamais annoncée comme réussie", async () => {
    // La base accepte la requête mais ne conserve rien : le pire des cas, car
    // l'interface afficherait « IA coupée » alors que l'IA tourne toujours.
    const fake = fakeClient({ applyWrites: false });

    const result = await updateAiSettings(fake.client, "admin-1", { enabled: true });

    assert.equal(result.ok, false);
    assert.equal(result.value, null);
    assert.match(result.errors.join(" "), /n'a pas été confirmé/);
    assert.equal(fake.row()?.enabled, false);
  });

  it("table absente : on indique la migration à exécuter", async () => {
    const fake = fakeClient({ row: null, readError: { code: "42P01", message: "does not exist" } });

    const result = await updateAiSettings(fake.client, "admin-1", { enabled: true });

    assert.equal(result.ok, false);
    assert.equal(result.missingTable, true);
    assert.match(result.errors.join(" "), /77_ai_core\.sql/);
  });

  it("un plafond invalide fait échouer la modification ENTIÈRE", async () => {
    const fake = fakeClient();

    const result = await updateAiSettings(fake.client, "admin-1", {
      enabled: true,
      dailyBudgetUsd: -5,
    });

    assert.equal(result.ok, false);
    assert.equal(fake.row()?.enabled, false, "aucun réglage à moitié appliqué");
  });
});

describe("empreinte des réglages", () => {
  const base: AiSettings = {
    ...defaultAiSettings({ enabled: true }),
    routing: {
      search: { provider: "deepseek" },
      translation: { provider: "gemini", model: "gemini-3.8-flash" },
    },
  };

  it("deux réglages équivalents ont la même empreinte, quel que soit l'ordre", () => {
    const reordered: AiSettings = {
      ...base,
      disabledTasks: [],
      routing: {
        translation: { provider: "gemini", model: "gemini-3.8-flash" },
        search: { provider: "deepseek" },
      },
    };

    assert.equal(settingsFingerprint(base), settingsFingerprint(reordered));
  });

  it("un interrupteur différent donne une empreinte différente", () => {
    assert.notEqual(
      settingsFingerprint(base),
      settingsFingerprint({ ...base, enabled: false }),
    );
  });
});
