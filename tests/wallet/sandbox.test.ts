/**
 * IBXpress – Mode SIMULATION et commission : tests.
 *
 * Ces règles évitent deux dérives :
 *   * une simulation laissée active en production ne doit pas être une fabrique à
 *     argent illimitée (plafonds) ;
 *   * une commission ne doit jamais absorber la totalité d'une vente.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  SANDBOX_LIMITS,
  isSandboxEnabled,
  normalizeSandboxSettings,
  sandboxIdempotencyKey,
  validateSandboxAmount,
} from "../../app/lib/wallet/sandbox";
import { computePlatformFee, platformFeePercent } from "../../app/lib/wallet/orderWalletService";

/* ───────────────────────────── Mode simulation ──────────────────────────── */

test("la simulation n'est active que si la variable serveur le dit", () => {
  const previous = process.env.IBX_WALLET_SANDBOX;

  delete process.env.IBX_WALLET_SANDBOX;
  assert.equal(isSandboxEnabled(), false, "absente : la simulation est coupée");

  process.env.IBX_WALLET_SANDBOX = "0";
  assert.equal(isSandboxEnabled(), false, "à 0 : coupée");

  process.env.IBX_WALLET_SANDBOX = "1";
  assert.equal(isSandboxEnabled(), true, "à 1 : active");

  // Nettoyage : les autres tests ne doivent pas hériter de cet état.
  if (previous === undefined) delete process.env.IBX_WALLET_SANDBOX;
  else process.env.IBX_WALLET_SANDBOX = previous;
});

test("un dépôt simulé est plafonné par opération", () => {
  const tooBig = validateSandboxAmount({
    amount: SANDBOX_LIMITS.MAX_DEPOSIT + 1,
    kind: "deposit",
    todayTotal: 0,
  });

  assert.equal(tooBig.ok, false);
  assert.match(tooBig.message, /maximum/i);

  const ok = validateSandboxAmount({
    amount: SANDBOX_LIMITS.MAX_DEPOSIT,
    kind: "deposit",
    todayTotal: 0,
  });
  assert.equal(ok.ok, true);
});

test("le total simulé d'une journée est plafonné", () => {
  const result = validateSandboxAmount({
    amount: 200_000,
    kind: "deposit",
    todayTotal: SANDBOX_LIMITS.MAX_DAILY_TOTAL - 100_000,
  });

  assert.equal(result.ok, false);
  assert.match(result.message, /quotidien/i);
});

test("un montant nul ou négatif est refusé, en dépôt comme en retrait", () => {
  for (const kind of ["deposit", "withdrawal"] as const) {
    assert.equal(validateSandboxAmount({ amount: 0, kind, todayTotal: 0 }).ok, false);
    assert.equal(validateSandboxAmount({ amount: -10, kind, todayTotal: 0 }).ok, false);
    assert.equal(validateSandboxAmount({ amount: 1000, kind, todayTotal: 0 }).ok, true);
  }
});

test("les références simulées sont identifiables et uniques", () => {
  const first = sandboxIdempotencyKey("user-456", 1);
  const second = sandboxIdempotencyKey("user-456", 2);

  assert.match(first, /^SIM-user456-\d{8}-1$/);
  assert.notEqual(first, second);
  // Le préfixe SIM- est ce qui permet de retrouver (et purger) la simulation.
  assert.ok(first.startsWith("SIM-"));
});

/* ─────────────── Réglages pilotés par l'ADMINISTRATION (migration 69) ─────────────── */

test("sans table de réglages, la variable serveur reste le repli", () => {
  const off = normalizeSandboxSettings(null, false);
  assert.equal(off.enabled, false, "aucune source active : simulation coupée");
  assert.equal(off.maxDeposit, SANDBOX_LIMITS.MAX_DEPOSIT, "plafonds de repli conservés");

  const on = normalizeSandboxSettings(null, true);
  assert.equal(on.enabled, true, "la variable d'environnement conserve son effet");
});

test("l'interrupteur de l'administration fait foi, même contre la variable serveur", () => {
  // Variable à 1 mais l'admin a COUPÉ la simulation : elle doit être coupée.
  const stopped = normalizeSandboxSettings({ sandbox_enabled: false }, true);
  assert.equal(stopped.enabled, false);

  // Variable absente mais l'admin a ACTIVÉ : elle doit être active.
  const started = normalizeSandboxSettings(
    { sandbox_enabled: true, sandbox_max_deposit: 25_000, sandbox_max_daily_total: 100_000 },
    false,
  );
  assert.equal(started.enabled, true);
  assert.equal(started.maxDeposit, 25_000, "les plafonds enregistrés s'appliquent");
  assert.equal(started.maxDailyTotal, 100_000);
});

test("un plafond aberrant est ignoré : la borne sûre est conservée", () => {
  const settings = normalizeSandboxSettings(
    { sandbox_enabled: true, sandbox_max_deposit: 0, sandbox_max_withdrawal: -5 },
    false,
  );

  // 0 et -5 ne doivent JAMAIS ouvrir une simulation sans limite.
  assert.equal(settings.maxDeposit, SANDBOX_LIMITS.MAX_DEPOSIT);
  assert.equal(settings.maxWithdrawal, SANDBOX_LIMITS.MAX_WITHDRAWAL);
});

test("les plafonds fournis par l'administration remplacent les constantes", () => {
  const check = validateSandboxAmount({
    amount: 80_000,
    kind: "deposit",
    todayTotal: 0,
    limits: { maxDeposit: 100_000, maxWithdrawal: 100_000, maxDailyTotal: 500_000 },
  });

  assert.equal(check.ok, true, "80 000 passe sous le plafond fixé à 100 000");

  const tooBig = validateSandboxAmount({
    amount: 150_000,
    kind: "deposit",
    todayTotal: 0,
    limits: { maxDeposit: 100_000 },
  });

  assert.equal(tooBig.ok, false);
});

/* ─────────────────────────────── Commission ─────────────────────────────── */

test("sans configuration, la commission est nulle", () => {
  const previous = process.env.IBX_WALLET_PLATFORM_FEE_PERCENT;

  delete process.env.IBX_WALLET_PLATFORM_FEE_PERCENT;
  assert.equal(platformFeePercent(), 0);
  assert.equal(computePlatformFee(10_000), 0);

  if (previous === undefined) delete process.env.IBX_WALLET_PLATFORM_FEE_PERCENT;
  else process.env.IBX_WALLET_PLATFORM_FEE_PERCENT = previous;
});

test("une commission configurée s'applique au pourcentage, arrondie au franc XOF", () => {
  const previous = process.env.IBX_WALLET_PLATFORM_FEE_PERCENT;

  process.env.IBX_WALLET_PLATFORM_FEE_PERCENT = "10";
  assert.equal(platformFeePercent(), 10);
  assert.equal(computePlatformFee(10_000), 1000);
  assert.equal(computePlatformFee(9999), 1000);
  assert.equal(computePlatformFee(9995), 1000);
  assert.equal(computePlatformFee(9994), 999);

  if (previous === undefined) delete process.env.IBX_WALLET_PLATFORM_FEE_PERCENT;
  else process.env.IBX_WALLET_PLATFORM_FEE_PERCENT = previous;
});

test("la commission ne peut jamais absorber la totalité d'une vente", () => {
  const previous = process.env.IBX_WALLET_PLATFORM_FEE_PERCENT;

  // Valeur volontairement absurde : elle est bornée, donc ignorée.
  process.env.IBX_WALLET_PLATFORM_FEE_PERCENT = "500";
  assert.equal(platformFeePercent(), 0, "au-delà de 50 %, la valeur est refusée");

  if (previous === undefined) delete process.env.IBX_WALLET_PLATFORM_FEE_PERCENT;
  else process.env.IBX_WALLET_PLATFORM_FEE_PERCENT = previous;
});
