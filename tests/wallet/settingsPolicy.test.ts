/**
 * IBXpress – Réglages du portefeuille (migration 69) : tests des RÈGLES.
 *
 * Ces règles évitent deux dérives :
 *   * un administrateur ne doit pas pouvoir ouvrir une simulation sans limite, ni
 *     prendre plus que le vendeur en commission ;
 *   * un champ non modifié ne doit JAMAIS être remis à zéro par erreur.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_WALLET_SETTINGS,
  FEE_POLICY,
  SANDBOX_POLICY,
  validateWalletSettings,
} from "../../app/lib/wallet/settingsPolicy";

test("une modification valide est acceptée et normalisée", () => {
  const result = validateWalletSettings(
    { sandboxEnabled: true, maxDeposit: 50_000, platformFeePercent: 5 },
    DEFAULT_WALLET_SETTINGS,
  );

  assert.equal(result.ok, true);
  assert.equal(result.value?.sandboxEnabled, true);
  assert.equal(result.value?.maxDeposit, 50_000);
  assert.equal(result.value?.platformFeePercent, 5);
  // Champs absents du patch : valeurs courantes conservées, jamais remises à 0.
  assert.equal(result.value?.maxWithdrawal, DEFAULT_WALLET_SETTINGS.maxWithdrawal);
  assert.equal(result.value?.maxDailyTotal, DEFAULT_WALLET_SETTINGS.maxDailyTotal);
});

test("la commission ne peut pas dépasser la moitié d'une vente", () => {
  const tooHigh = validateWalletSettings({ platformFeePercent: FEE_POLICY.MAX + 1 }, DEFAULT_WALLET_SETTINGS);
  assert.equal(tooHigh.ok, false);
  assert.match(tooHigh.errors[0], /Commission/);

  const negative = validateWalletSettings({ platformFeePercent: -1 }, DEFAULT_WALLET_SETTINGS);
  assert.equal(negative.ok, false);
});

test("un plafond hors bornes est refusé (pas de simulation sans limite)", () => {
  const tooSmall = validateWalletSettings(
    { maxDeposit: SANDBOX_POLICY.MIN_LIMIT - 1 },
    DEFAULT_WALLET_SETTINGS,
  );
  assert.equal(tooSmall.ok, false);

  const tooBig = validateWalletSettings(
    { maxWithdrawal: SANDBOX_POLICY.MAX_LIMIT + 1 },
    DEFAULT_WALLET_SETTINGS,
  );
  assert.equal(tooBig.ok, false);
});

test("le plafond quotidien doit couvrir au moins une opération", () => {
  const inconsistent = validateWalletSettings(
    { maxDeposit: 100_000, maxDailyTotal: 50_000 },
    DEFAULT_WALLET_SETTINGS,
  );

  assert.equal(inconsistent.ok, false);
  assert.match(inconsistent.errors.join(" "), /quotidien/i);
});

test("une seule valeur invalide fait échouer TOUTE la modification", () => {
  const result = validateWalletSettings(
    { sandboxEnabled: true, maxDeposit: 100_000, platformFeePercent: 10, maxWithdrawal: "abc" },
    DEFAULT_WALLET_SETTINGS,
  );

  // Aucun enregistrement partiel : les réglages restent cohérents.
  assert.equal(result.ok, false);
  assert.equal(result.value, null);
});
