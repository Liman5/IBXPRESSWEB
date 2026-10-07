/**
 * IBXpress – IBX AI Core : agregation de la consommation (Centre de contrôle).
 *
 * Ce que ces tests protegent : des chiffres HONNETES. Un cout inconnu est signale
 * (`incompleteCost`), les jetons et les images ne sont pas mélangés, et
 * « aujourd'hui » est déduit de la MEME source que « ce mois ».
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { summarizeAiUsage } from "../../app/lib/ai/usage";
import type { AiUsageDailyRow } from "../../app/lib/ai/types";

function row(overrides: Partial<AiUsageDailyRow> = {}): AiUsageDailyRow {
  return {
    day: "2026-10-05T00:00:00.000Z",
    provider: "deepseek",
    model: "deepseek-chat",
    task: "translation",
    requests: 1,
    okCount: 1,
    notOkCount: 0,
    cacheHits: 0,
    tokensIn: 100,
    tokensOut: 50,
    images: 0,
    costEstimateUsd: 0.001,
    unknownCostCalls: 0,
    ...overrides,
  };
}

const NOW = new Date("2026-10-05T12:00:00.000Z");

describe("resume de consommation", () => {
  it("sans aucune donnee, tout est a zero et rien n'est invente", () => {
    const summary = summarizeAiUsage({ rows: [], now: NOW });

    assert.equal(summary.estimated, true);
    assert.equal(summary.month.requests, 0);
    assert.equal(summary.month.costUsd, 0);
    assert.equal(summary.month.incompleteCost, false);
    assert.equal(summary.costXof, null);
    assert.equal(summary.avgCostPerRequestUsd, null);
    assert.equal(summary.windowStart, null);
  });

  it("distingue « aujourd'hui » de « ce mois », depuis la meme source", () => {
    const summary = summarizeAiUsage({
      rows: [
        row({ day: "2026-10-01T00:00:00.000Z", requests: 10, okCount: 10, costEstimateUsd: 1 }),
        row({ day: "2026-10-05T00:00:00.000Z", requests: 2, okCount: 2, costEstimateUsd: 0.5 }),
      ],
      now: NOW,
    });

    assert.equal(summary.month.requests, 12);
    assert.equal(summary.month.costUsd, 1.5);
    assert.equal(summary.today.requests, 2);
    assert.equal(summary.today.costUsd, 0.5);
  });

  it("un cout inconnu marque le total comme INCOMPLET, sans le cacher", () => {
    const summary = summarizeAiUsage({
      rows: [
        row({ costEstimateUsd: 1 }),
        row({ costEstimateUsd: null, unknownCostCalls: 3, cacheHits: 0 }),
      ],
      now: NOW,
    });

    assert.equal(summary.month.costUsd, 1, "seul le cout connu est additionne");
    assert.equal(summary.month.unknownCostCalls, 3);
    assert.equal(summary.month.incompleteCost, true);
  });

  it("ne melange jamais jetons et images", () => {
    const summary = summarizeAiUsage({
      rows: [
        row({ tokensIn: 1_000, tokensOut: 200, images: 0, costEstimateUsd: 0.01 }),
        row({ provider: "gemini", task: "image_generate", tokensIn: 0, tokensOut: 0, images: 4, costEstimateUsd: 0.16 }),
      ],
      now: NOW,
    });

    assert.equal(summary.month.tokensIn, 1_000);
    assert.equal(summary.month.tokensOut, 200);
    assert.equal(summary.month.images, 4);
    assert.equal(summary.avgCostPerImageUsd, 0.0425);
  });

  it("ventile par fournisseur et par fonction, du plus consomme au moins", () => {
    const summary = summarizeAiUsage({
      rows: [
        row({ provider: "deepseek", requests: 1, okCount: 1, costEstimateUsd: 0.01 }),
        row({ provider: "openai", task: "listing", requests: 9, okCount: 9, costEstimateUsd: 0.5 }),
      ],
      now: NOW,
    });

    assert.equal(summary.byProvider[0]?.key, "openai");
    assert.equal(summary.byProvider[1]?.key, "deepseek");
    assert.equal(summary.byTask[0]?.key, "listing");
  });

  it("le cout moyen par appel paye ignore les appels servis par le cache", () => {
    const summary = summarizeAiUsage({
      rows: [
        row({ requests: 10, okCount: 10, cacheHits: 5, costEstimateUsd: 1 }),
      ],
      now: NOW,
    });

    // 1 $ pour 10 succes dont 5 servis par le cache = 5 appels payés.
    assert.equal(summary.avgCostPerRequestUsd, 0.2);
  });

  it("convertit en FCFA quand le taux interne est fourni", () => {
    const summary = summarizeAiUsage({
      rows: [row({ costEstimateUsd: 1 })],
      xofPerUsd: 600,
      now: NOW,
    });

    assert.equal(summary.costXof, 600);

    const withoutRate = summarizeAiUsage({ rows: [row()], xofPerUsd: null, now: NOW });
    assert.equal(withoutRate.costXof, null);
  });

  it("compte les personnes par jour (cumul), et separe aujourd'hui du mois", () => {
    const summary = summarizeAiUsage({
      rows: [row()],
      userRows: [
        { day: "2026-10-01T00:00:00.000Z", users: 12 },
        { day: "2026-10-05T00:00:00.000Z", users: 3 },
      ],
      now: NOW,
    });

    assert.equal(summary.usersMonth, 15);
    assert.equal(summary.usersToday, 3);
  });

  it("ordonne les jours du plus ancien au plus recent", () => {
    const summary = summarizeAiUsage({
      rows: [
        row({ day: "2026-10-05T00:00:00.000Z", requests: 2 }),
        row({ day: "2026-10-01T00:00:00.000Z", requests: 1 }),
      ],
      now: NOW,
    });

    assert.deepEqual(
      summary.byDay.map((point) => point.requests),
      [1, 2],
    );
    assert.equal(summary.windowStart, "2026-10-01T00:00:00.000Z");
  });
});
