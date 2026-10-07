/**
 * IBXpress – Registre double-entrée : tests (le cœur financier).
 *
 * Ces règles protègent l'argent : un déséquilibre, une commission supérieure au
 * montant payé ou une répartition de litige incomplète doivent être REFUSÉS. Si
 * l'un de ces tests tombe, le registre peut créer ou perdre des francs.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  LedgerError,
  assertEntriesBalanced,
  buildDisputeSplitEntries,
  buildPurchaseEntries,
  buildReleaseEntries,
  buildWithdrawalReserveEntries,
  buildWithdrawalReturnEntries,
  isBalanced,
  reverseEntries,
  sumEntries,
} from "../../app/lib/wallet/ledger";

const ACCOUNTS = {
  customerAvailable: "acc-customer",
  sellerPending: "acc-seller-pending",
  sellerAvailable: "acc-seller-available",
  platformFee: "acc-platform-fee",
  platformExternal: "acc-platform-external",
};

test("un achat crédite le vendeur en attente et la commission, à l'équilibre", () => {
  const entries = buildPurchaseEntries({ accounts: ACCOUNTS, amount: 2000, platformFee: 100 });

  assert.equal(entries.length, 3);
  assert.equal(isBalanced(entries), true);
  assert.equal(sumEntries(entries).debits, 2000);
  assert.equal(sumEntries(entries).credits, 2000, "1900 au vendeur + 100 de commission");

  assert.deepEqual(
    entries.map((entry) => [entry.accountId, entry.direction, entry.amount]),
    [
      ["acc-customer", "debit", 2000],
      ["acc-seller-pending", "credit", 1900],
      ["acc-platform-fee", "credit", 100],
    ],
  );
});

test("sans commission, la transaction reste équilibrée avec deux écritures", () => {
  const entries = buildPurchaseEntries({ accounts: ACCOUNTS, amount: 5000, platformFee: 0 });

  assert.equal(entries.length, 2);
  assert.equal(isBalanced(entries), true);
  assert.equal(sumEntries(entries).credits, 5000);
});

test("une transaction déséquilibrée est refusée", () => {
  assert.throws(
    () =>
      assertEntriesBalanced([
        { accountId: "a", direction: "debit", amount: 1000 },
        { accountId: "b", direction: "credit", amount: 900 },
      ]),
    (error: unknown) =>
      error instanceof LedgerError && /déséquilibrée/.test((error as Error).message),
  );
});

test("une écriture de montant nul, négatif ou sans compte est refusée", () => {
  assert.throws(() =>
    assertEntriesBalanced([
      { accountId: "a", direction: "debit", amount: 0 },
      { accountId: "b", direction: "credit", amount: 0 },
    ]),
  );

  assert.throws(() =>
    assertEntriesBalanced([
      { accountId: "a", direction: "debit", amount: -100 },
      { accountId: "b", direction: "credit", amount: -100 },
    ]),
  );

  assert.throws(() =>
    assertEntriesBalanced([
      { accountId: "", direction: "debit", amount: 100 },
      { accountId: "b", direction: "credit", amount: 100 },
    ]),
  );
});

test("une commission supérieure au montant payé est refusée", () => {
  assert.throws(
    () => buildPurchaseEntries({ accounts: ACCOUNTS, amount: 1000, platformFee: 1000 }),
    LedgerError,
  );
  assert.throws(
    () => buildPurchaseEntries({ accounts: ACCOUNTS, amount: 1000, platformFee: 1200 }),
    LedgerError,
  );
});

test("un achat sans compte vendeur « en attente » est refusé", () => {
  assert.throws(
    () =>
      buildPurchaseEntries({
        accounts: { customerAvailable: "acc-customer" },
        amount: 1000,
        platformFee: 50,
      }),
    LedgerError,
  );
});

test("livraison confirmée : en attente → disponible, à montants égaux", () => {
  const entries = buildReleaseEntries({ accounts: ACCOUNTS, amount: 1900 });

  assert.equal(isBalanced(entries), true);
  assert.equal(entries[0].accountId, "acc-seller-pending");
  assert.equal(entries[0].direction, "debit");
  assert.equal(entries[1].accountId, "acc-seller-available");
  assert.equal(entries[1].direction, "credit");
});

test("réservation de retrait : disponible → bloqué, et retour symétrique", () => {
  const reserve = buildWithdrawalReserveEntries({
    availableAccountId: "acc-available",
    holdAccountId: "acc-hold",
    amount: 100000,
  });

  assert.equal(isBalanced(reserve), true);
  assert.equal(sumEntries(reserve).credits, 100000);

  const back = buildWithdrawalReturnEntries({
    availableAccountId: "acc-available",
    holdAccountId: "acc-hold",
    amount: 100000,
  });

  // Le retour est l'exacte opération inverse (l'ordre des lignes peut différer).
  const byAccount = (entries: { accountId: string }[]) =>
    [...entries].sort((a, b) => a.accountId.localeCompare(b.accountId));

  assert.deepEqual(byAccount(back), byAccount(reverseEntries(reserve)));
  assert.equal(isBalanced(back), true);
});

test("répartition de litige : la somme des parts doit égaler le montant gelé", () => {
  assert.throws(
    () =>
      buildDisputeSplitEntries({
        disputeAccountId: "acc-dispute",
        customerAvailableAccountId: "acc-customer",
        sellerAvailableAccountId: "acc-seller-available",
        amount: 20000,
        customerAmount: 15000,
        sellerAmount: 4000,
      }),
    (error: unknown) => error instanceof LedgerError && /totaliser/.test((error as Error).message),
  );

  const split = buildDisputeSplitEntries({
    disputeAccountId: "acc-dispute",
    customerAvailableAccountId: "acc-customer",
    sellerAvailableAccountId: "acc-seller-available",
    amount: 20000,
    customerAmount: 15000,
    sellerAmount: 5000,
  });

  assert.equal(isBalanced(split), true);
  assert.equal(sumEntries(split).debits, 20000);
  assert.equal(sumEntries(split).credits, 20000);
});

test("tout réparti au client : le vendeur ne reçoit rien, rien n'est perdu", () => {
  const entries = buildDisputeSplitEntries({
    disputeAccountId: "acc-dispute",
    customerAvailableAccountId: "acc-customer",
    amount: 20000,
    customerAmount: 20000,
    sellerAmount: 0,
  });

  assert.equal(entries.length, 2);
  assert.equal(isBalanced(entries), true);
});
