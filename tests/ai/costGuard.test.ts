/**
 * IBXpress – IBX AI Core : garde-fou de budget.
 *
 * Ce que ces tests protegent : le REFUS AVANT CONSOMMATION. Un plafond atteint
 * doit arreter l'appel, pas le constater apres coup.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  checkAiBudget,
  formatUsd,
  startOfDayIso,
  startOfMonthIso,
} from "../../app/lib/ai/costGuard";

function settings(overrides: Partial<{
  dailyBudgetUsd: number | null;
  monthlyBudgetUsd: number | null;
  userDailyRequestLimit: number;
}> = {}) {
  return {
    dailyBudgetUsd: null,
    monthlyBudgetUsd: null,
    userDailyRequestLimit: 0,
    ...overrides,
  };
}

describe("garde-fou de budget", () => {
  it("sans limite fixee, l'appel passe", () => {
    const check = checkAiBudget({
      settings: settings(),
      spent: { todayUsd: 99, monthUsd: 999, todayRequests: 1_000 },
      projectedCostUsd: 5,
      hasUser: true,
    });

    assert.equal(check.allowed, true);
    assert.equal(check.remainingUsd, null);
  });

  it("le plafond du jour atteint refuse l'appel", () => {
    const check = checkAiBudget({
      settings: settings({ dailyBudgetUsd: 1 }),
      spent: { todayUsd: 1, monthUsd: 1, todayRequests: 3 },
      projectedCostUsd: 0,
      hasUser: true,
    });

    assert.equal(check.allowed, false);
    assert.match(check.reason, /Plafond de dépense IA du jour atteint/i);
  });

  it("un appel qui DEPASSERAIT le plafond du jour est refuse AVANT d'etre lance", () => {
    const check = checkAiBudget({
      settings: settings({ dailyBudgetUsd: 1 }),
      spent: { todayUsd: 0.9, monthUsd: 0.9, todayRequests: 2 },
      projectedCostUsd: 0.2,
      hasUser: true,
    });

    assert.equal(check.allowed, false);
    assert.match(check.reason, /dépasserait le plafond du jour/i);
  });

  it("le plafond du mois atteint refuse l'appel", () => {
    const check = checkAiBudget({
      settings: settings({ monthlyBudgetUsd: 50 }),
      spent: { todayUsd: 0.1, monthUsd: 50, todayRequests: 3 },
      projectedCostUsd: null,
      hasUser: true,
    });

    assert.equal(check.allowed, false);
    assert.match(check.reason, /Plafond de dépense IA du mois atteint/i);
  });

  it("un appel qui depasserait le plafond du mois est refuse", () => {
    const check = checkAiBudget({
      settings: settings({ monthlyBudgetUsd: 10 }),
      spent: { todayUsd: 0.5, monthUsd: 9.9, todayRequests: 3 },
      projectedCostUsd: 0.5,
      hasUser: true,
    });

    assert.equal(check.allowed, false);
    assert.match(check.reason, /dépasserait le plafond du mois/i);
  });

  it("le quota par personne est verifie en premier", () => {
    const check = checkAiBudget({
      settings: settings({ userDailyRequestLimit: 3, dailyBudgetUsd: 100 }),
      spent: { todayUsd: 0, monthUsd: 0, todayRequests: 3 },
      projectedCostUsd: 0,
      hasUser: true,
    });

    assert.equal(check.allowed, false);
    assert.match(check.reason, /Quota quotidien d'IA atteint/i);
  });

  it("sans personne identifiee, aucun quota individuel n'est applique", () => {
    const check = checkAiBudget({
      settings: settings({ userDailyRequestLimit: 1 }),
      spent: { todayUsd: 0, monthUsd: 0, todayRequests: 999 },
      projectedCostUsd: 0,
      hasUser: false,
    });

    assert.equal(check.allowed, true);
  });

  it("un cout INCONNU (null) ne fait pas croire a une depense nulle, et n'arrete pas tout", () => {
    const check = checkAiBudget({
      settings: settings({ dailyBudgetUsd: 1 }),
      spent: { todayUsd: null, monthUsd: null, todayRequests: 0 },
      projectedCostUsd: null,
      hasUser: true,
    });

    assert.equal(check.allowed, true);
    assert.equal(check.spentTodayUsd, null, "l'inconnu reste inconnu");
  });

  it("la marge restante est la plus contraignante des deux (jour / mois)", () => {
    const check = checkAiBudget({
      settings: settings({ dailyBudgetUsd: 2, monthlyBudgetUsd: 100 }),
      spent: { todayUsd: 1.5, monthUsd: 10, todayRequests: 0 },
      projectedCostUsd: 0,
      hasUser: true,
    });

    assert.equal(check.allowed, true);
    assert.equal(check.remainingUsd, 0.5);
  });

  it("les reseaux de securite : dates de fenetre et formatage", () => {
    const now = new Date("2026-10-05T13:45:00.000Z");
    assert.match(startOfDayIso(now), /^\d{4}-\d{2}-\d{2}T/);
    assert.match(startOfMonthIso(now), /^\d{4}-\d{2}-01T/);

    assert.equal(formatUsd(null), "—");
    assert.equal(formatUsd(undefined), "—");
    assert.match(formatUsd(1.2345), /1,2345/);
  });
});
