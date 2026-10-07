/**
 * IBXpress – Règles du portefeuille : tests (soldes, retraits, risque, idempotence).
 *
 * Le cœur de la protection utilisateur : un retrait ne doit JAMAIS dépasser le
 * disponible CALCULÉ, et une clé d'idempotence doit empêcher un double mouvement.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  assessWithdrawalRisk,
  buildIdempotencyKey,
  cleanReason,
  computeBalances,
  formatAmount,
  isValidIdempotencyKey,
  maskDestination,
  validateTopupAmount,
  validateWithdrawalRequest,
  walletFundingCheck,
} from "../../app/lib/wallet/rules";
import { CUSTOMER_WITHDRAWAL_REFUSED, isWithdrawableWallet } from "../../app/lib/wallet/constants";

test("les soldes sont déduits des écritures, par état de compte", () => {
  const balances = computeBalances([
    { direction: "credit", amount: 10000, kind: "available" },
    { direction: "debit", amount: 2000, kind: "available" },
    { direction: "credit", amount: 50000, kind: "pending" },
    { direction: "credit", amount: 30000, kind: "hold" },
    { direction: "credit", amount: 5000, kind: "dispute" },
  ]);

  assert.equal(balances.available, 8000);
  assert.equal(balances.pending, 50000);
  assert.equal(balances.onHold, 30000);
  assert.equal(balances.inDispute, 5000);
  assert.equal(balances.total, 93000, "total = somme des états, sans double comptage");
});

test("un compte vidé par un retrait payé revient à zéro, sans négatif", () => {
  const balances = computeBalances([
    { direction: "credit", amount: 100000, kind: "available" },
    { direction: "debit", amount: 100000, kind: "available" },
  ]);

  assert.equal(balances.available, 0);
  assert.equal(balances.total, 0);
});

test("un retrait supérieur au disponible calculé est refusé", () => {
  const result = validateWithdrawalRequest({
    amount: 200000,
    method: "mobile_money",
    destinationHint: "90000000",
    availableBalance: 150000,
  });

  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /insuffisant/i);
});

test("un retrait sous le minimum, ou sans destination, est refusé", () => {
  const tooSmall = validateWithdrawalRequest({
    amount: 100,
    method: "mobile_money",
    destinationHint: "90000000",
    availableBalance: 50000,
  });
  assert.equal(tooSmall.ok, false);
  assert.match(tooSmall.errors.join(" "), /minimum/i);

  const noDestination = validateWithdrawalRequest({
    amount: 5000,
    method: "mobile_money",
    destinationHint: "",
    availableBalance: 50000,
  });
  assert.equal(noDestination.ok, false);
  assert.match(noDestination.errors.join(" "), /Renseignez/i);

  const unknownMethod = validateWithdrawalRequest({
    amount: 5000,
    method: "crypto",
    destinationHint: "90000000",
    availableBalance: 50000,
  });
  assert.equal(unknownMethod.ok, false);
});

test("après trois échecs récents, une nouvelle demande est refusée", () => {
  const result = validateWithdrawalRequest({
    amount: 5000,
    method: "mobile_money",
    destinationHint: "90000000",
    availableBalance: 50000,
    recentFailedCount: 3,
  });

  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /en échec/i);
});

test("un retrait normal est accepté", () => {
  const result = validateWithdrawalRequest({
    amount: 25000,
    method: "mobile_money",
    destinationHint: "90000000",
    availableBalance: 40000,
  });

  assert.equal(result.ok, true);
  assert.equal(result.amount, 25000);
});

test("le risque est faible par défaut, et monte avec les signaux", () => {
  const low = assessWithdrawalRisk({ amount: 10000 });
  assert.equal(low.level, "low");
  assert.equal(low.decision, "auto");
  assert.equal(low.score, 0);

  const review = assessWithdrawalRisk({ amount: 10000, newDestination: true });
  assert.equal(review.level, "medium");
  assert.equal(review.decision, "review");
  assert.match(review.reasons.join(" "), /Nouvelle destination/);

  const blocked = assessWithdrawalRisk({
    amount: 300000,
    newDestination: true,
    payoutDetailsRecentlyChanged: true,
    newAccount: true,
  });
  assert.equal(blocked.level, "high");
  assert.equal(blocked.decision, "block");
  assert.ok(blocked.score >= 70);
});

test("une clé d'idempotence est stable, lisible et vérifiable", () => {
  const key = buildIdempotencyKey("WD", "user-123", 1, new Date("2026-09-29T10:00:00Z"));

  assert.equal(key, "WD-user123-20260929-1");
  assert.equal(isValidIdempotencyKey(key), true);
  assert.equal(isValidIdempotencyKey("n'importe quoi"), false);
});

test("un motif trop court est refusé, et les destinations sont masquées", () => {
  assert.equal(cleanReason("ok"), null);
  assert.equal(cleanReason("remboursement litige"), "remboursement litige");

  assert.equal(maskDestination("+22890000000"), "••••0000");
  assert.equal(maskDestination("1234"), "••••1234");
});

/* ───────── Portefeuille CLIENT vs VENDEUR : qui peut retirer ? ───────── */

test("un portefeuille client ne permet JAMAIS de retrait", () => {
  // Le solde client paie des commandes et sert aux remboursements de litige :
  // l'argent reste sur IBXpress. Seuls les gains sortent.
  assert.equal(isWithdrawableWallet("customer"), false);
  assert.equal(isWithdrawableWallet("platform"), false);
  assert.equal(isWithdrawableWallet("fee"), false);
});

test("vendeur et livreur peuvent retirer leurs gains", () => {
  assert.equal(isWithdrawableWallet("seller"), true);
  assert.equal(isWithdrawableWallet("courier"), true);
});

test("un type inconnu ne devient pas retirable par accident", () => {
  assert.equal(isWithdrawableWallet(""), false);
  assert.equal(isWithdrawableWallet(null), false);
  assert.equal(isWithdrawableWallet(undefined), false);
  assert.equal(isWithdrawableWallet("Customer"), false, "la casse ne contourne pas la règle");
});

test("le refus adressé au client explique POURQUOI et comment récupérer son argent", () => {
  assert.match(CUSTOMER_WITHDRAWAL_REFUSED, /achats/i);
  assert.match(CUSTOMER_WITHDRAWAL_REFUSED, /rembours/i);
  assert.match(CUSTOMER_WITHDRAWAL_REFUSED, /vendeur/i);
});

test("une recharge hors bornes est refusée", () => {
  assert.equal(validateTopupAmount(10).ok, false);
  assert.equal(validateTopupAmount(50000).ok, true);
  assert.equal(validateTopupAmount(9_999_999).ok, false);
});

test("les montants s'affichent en FCFA sans décimale", () => {
  const label = formatAmount(12000, "XOF");
  assert.match(label, /12\s?000/);
  assert.match(label, /FCFA/);
  assert.ok(!label.includes(",00"));
});

/* ───────── Payer une commande avec le solde : suffisant ? combien manque ? ───────── */

test("le solde suffisant est reconnu, et le reste est exact", () => {
  const check = walletFundingCheck(50_000, 12_000);

  assert.equal(check.sufficient, true);
  assert.equal(check.shortfall, 0, "rien ne manque");
  assert.equal(check.available, 50_000);
  assert.equal(check.needed, 12_000);
});

test("le solde insuffisant dit EXACTEMENT ce qui manque", () => {
  const check = walletFundingCheck(9_000, 12_000);

  assert.equal(check.sufficient, false);
  assert.equal(check.shortfall, 3_000, "il manque 3 000 FCFA, ni plus ni moins");
});

test("un solde exactement au montant suffit", () => {
  assert.equal(walletFundingCheck(12_000, 12_000).sufficient, true);
});

test("un panier vide ne se règle pas avec le solde", () => {
  // Sans montant à payer, il n'y a rien à débiter : on n'invite pas au paiement.
  assert.equal(walletFundingCheck(50_000, 0).sufficient, false);
});

test("un solde inconnu (non connecté) ne fait jamais croire à un paiement possible", () => {
  const check = walletFundingCheck(Number.NaN, 5_000);

  assert.equal(check.sufficient, false);
  assert.equal(check.available, 0);
  assert.equal(check.shortfall, 5_000, "tout le montant manque");
});
