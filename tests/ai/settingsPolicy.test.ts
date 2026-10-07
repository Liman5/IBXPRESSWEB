/**
 * IBXpress – IBX AI Core : règles des réglages IA.
 *
 * Deux principes testés ici : un champ absent CONSERVE sa valeur (on n'invente
 * aucun réglage), et une valeur douteuse fait échouer la modification ENTIÈRE.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  AI_BUDGET_POLICY,
  aiSettingsFromEnv,
  defaultAiSettings,
  validateAiSettings,
  validatePriceEntries,
} from "../../app/lib/ai/settingsPolicy";

describe("réglages de départ", () => {
  it("l'IA démarre ÉTEINTE, sans plafond et sans routage imposé", () => {
    const settings = defaultAiSettings();

    assert.equal(settings.enabled, false);
    assert.deepEqual(settings.disabledTasks, []);
    assert.deepEqual(settings.enabledProviders, []);
    assert.equal(settings.dailyBudgetUsd, null);
    assert.equal(settings.monthlyBudgetUsd, null);
    assert.equal(settings.userDailyRequestLimit, 0);
    assert.deepEqual(settings.routing, {});
  });
});

describe("repli par variables d'environnement", () => {
  it("sans variable, l'IA reste coupée", () => {
    assert.equal(aiSettingsFromEnv({}).enabled, false);
  });

  it("IBX_AI_ENABLED accepte les écritures habituelles", () => {
    assert.equal(aiSettingsFromEnv({ IBX_AI_ENABLED: "1" }).enabled, true);
    assert.equal(aiSettingsFromEnv({ IBX_AI_ENABLED: " true " }).enabled, true);
    assert.equal(aiSettingsFromEnv({ IBX_AI_ENABLED: "oui" }).enabled, true);
    assert.equal(aiSettingsFromEnv({ IBX_AI_ENABLED: "0" }).enabled, false);
    assert.equal(aiSettingsFromEnv({ IBX_AI_ENABLED: "peut-être" }).enabled, false);
  });

  it("un plafond illisible ou nul reste « sans limite », jamais 0 trompeur", () => {
    assert.equal(aiSettingsFromEnv({ IBX_AI_DAILY_BUDGET_USD: "25" }).dailyBudgetUsd, 25);
    assert.equal(aiSettingsFromEnv({ IBX_AI_DAILY_BUDGET_USD: "abc" }).dailyBudgetUsd, null);
    assert.equal(aiSettingsFromEnv({ IBX_AI_DAILY_BUDGET_USD: "0" }).dailyBudgetUsd, null);
    assert.equal(aiSettingsFromEnv({ IBX_AI_DAILY_BUDGET_USD: "-5" }).dailyBudgetUsd, null);
  });

  it("le quota par personne est un entier positif ou zéro", () => {
    assert.equal(aiSettingsFromEnv({ IBX_AI_USER_DAILY_LIMIT: "50" }).userDailyRequestLimit, 50);
    assert.equal(aiSettingsFromEnv({ IBX_AI_USER_DAILY_LIMIT: "-3" }).userDailyRequestLimit, 0);
    assert.equal(aiSettingsFromEnv({ IBX_AI_USER_DAILY_LIMIT: "beaucoup" }).userDailyRequestLimit, 0);
  });
});

describe("validation d'une modification", () => {
  const current = defaultAiSettings({
    enabled: false,
    dailyBudgetUsd: 5,
    monthlyBudgetUsd: 100,
    userDailyRequestLimit: 10,
    routing: { translation: { provider: "deepseek" } },
  });

  it("un champ absent conserve sa valeur actuelle", () => {
    const result = validateAiSettings({ enabled: true }, current);

    assert.equal(result.ok, true);
    assert.equal(result.value?.enabled, true);
    assert.equal(result.value?.dailyBudgetUsd, 5);
    assert.equal(result.value?.monthlyBudgetUsd, 100);
    assert.equal(result.value?.userDailyRequestLimit, 10);
    assert.deepEqual(result.value?.routing, { translation: { provider: "deepseek" } });
  });

  it("un plafond vide signifie « sans limite »", () => {
    const result = validateAiSettings({ dailyBudgetUsd: "" }, current);
    assert.equal(result.ok, true);
    assert.equal(result.value?.dailyBudgetUsd, null);
  });

  it("un plafond invraisemblable est refusé", () => {
    assert.equal(validateAiSettings({ dailyBudgetUsd: "abc" }, current).ok, false);
    assert.equal(validateAiSettings({ dailyBudgetUsd: 0 }, current).ok, false);
    assert.equal(
      validateAiSettings({ dailyBudgetUsd: AI_BUDGET_POLICY.MAX_USD + 1 }, current).ok,
      false,
    );
  });

  it("le quota par personne est borné et entier", () => {
    assert.equal(validateAiSettings({ userDailyRequestLimit: -1 }, current).ok, false);
    assert.equal(validateAiSettings({ userDailyRequestLimit: 1.5 }, current).ok, false);
    assert.equal(
      validateAiSettings(
        { userDailyRequestLimit: AI_BUDGET_POLICY.MAX_DAILY_REQUESTS + 1 },
        current,
      ).ok,
      false,
    );
    assert.equal(validateAiSettings({ userDailyRequestLimit: 0 }, current).ok, true);
  });

  it("une fonction ou un fournisseur inconnu est refusé", () => {
    assert.equal(validateAiSettings({ disabledTasks: ["chat", "nawak"] }, current).ok, false);
    assert.equal(validateAiSettings({ enabledProviders: ["deepseek", "openai"] }, current).ok, true);
    assert.equal(validateAiSettings({ enabledProviders: ["deepseek", "none"] }, current).ok, false);
  });

  it("le routage est validé fonction par fonction", () => {
    const ok = validateAiSettings(
      { routing: { translation: { provider: "gemini", model: "gemini-2.0-flash" } } },
      current,
    );
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.value?.routing.translation, {
      provider: "gemini",
      model: "gemini-2.0-flash",
    });

    assert.equal(validateAiSettings({ routing: { nawak: { provider: "gemini" } } }, current).ok, false);
    assert.equal(
      validateAiSettings({ routing: { translation: { provider: "none" } } }, current).ok,
      false,
    );
    assert.equal(
      validateAiSettings(
        { routing: { translation: { provider: "gemini", model: "x".repeat(200) } } },
        current,
      ).ok,
      false,
    );
  });

  it("une entrée nulle RETIRE le routage d'une fonction", () => {
    const result = validateAiSettings({ routing: { translation: null } }, current);
    assert.equal(result.ok, true);
    assert.deepEqual(result.value?.routing, {});
  });

  it("une erreur empêche l'enregistrement de l'ENSEMBLE", () => {
    const result = validateAiSettings({ enabled: true, userDailyRequestLimit: -2 }, current);
    assert.equal(result.ok, false);
    assert.equal(result.value, null, "aucun réglage à moitié appliqué");
    assert.ok(result.errors.length > 0);
  });
});

describe("validation des prix", () => {
  it("accepte une ligne complète", () => {
    const result = validatePriceEntries([
      { provider: "deepseek", model: "deepseek-chat", inputPer1kUsd: 0.28, outputPer1kUsd: 0.42 },
    ]);

    assert.equal(result.ok, true);
    assert.equal(result.value?.[0]?.model, "deepseek-chat");
    assert.equal(result.value?.[0]?.perImageUsd, null);
    assert.equal(result.value?.[0]?.isActive, true);
  });

  it("refuse une ligne sans AUCUN prix (elle ferait croire à un coût connu)", () => {
    const result = validatePriceEntries([
      { provider: "deepseek", model: "deepseek-chat", inputPer1kUsd: "", outputPer1kUsd: null },
    ]);

    assert.equal(result.ok, false);
    assert.match(result.errors.join(" "), /au moins un prix/i);
  });

  it("refuse un fournisseur inconnu, un modèle vide et un prix négatif", () => {
    assert.equal(validatePriceEntries([{ provider: "mistral", model: "x", perImageUsd: 1 }]).ok, false);
    assert.equal(validatePriceEntries([{ provider: "none", model: "x", perImageUsd: 1 }]).ok, false);
    assert.equal(validatePriceEntries([{ provider: "deepseek", model: "  ", perImageUsd: 1 }]).ok, false);
    assert.equal(
      validatePriceEntries([{ provider: "deepseek", model: "x", inputPer1kUsd: -1 }]).ok,
      false,
    );
  });

  it("refuse une liste qui n'est pas un tableau", () => {
    assert.equal(validatePriceEntries(null).ok, false);
    assert.equal(validatePriceEntries({ provider: "deepseek" }).ok, false);
  });
});

