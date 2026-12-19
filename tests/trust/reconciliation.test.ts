import assert from "node:assert/strict";
import test from "node:test";
import {
  reconcile,
  type StatementRow,
} from "../../app/lib/trust/reconciliation";
const row: StatementRow = {
  provider: "fixture",
  reference: "second",
  amount: 950,
  status: "succeeded",
  operation: "refund",
  currency: "XOF",
  counterpart: "user-test",
};
test("Rapprochement • aucun effacement de doublon, transaction reçue dans le désordre", () => {
  const other = { ...row, reference: "first" };
  assert.deepEqual(reconcile([row, other], [other, row]), {
    matched: 2,
    issues: [],
  });
  assert.equal(reconcile([row], [row, row]).issues[0].reason, "duplicate");
  assert.deepEqual(
    reconcile([row], [other]).issues.map((i) => i.reason),
    ["external_missing", "internal_missing"],
  );
});
test("Rapprochement • totaux identiques sur d’autres bénéficiaires, échecs et fractions", () => {
  assert.equal(
    reconcile([row], [{ ...row, counterpart: "autre" }]).issues[0].reason,
    "counterpart",
  );
  assert.equal(
    reconcile([row], [{ ...row, status: "failed" }]).issues[0].reason,
    "status",
  );
  assert.throws(() => reconcile([row], [{ ...row, amount: 950.5 }]));
  assert.throws(() => reconcile([row], [{ ...row, currency: "EUR" }]));
  assert.equal(
    reconcile([row], [{ ...row, amount: 600, operation: "withdrawal" }])
      .matched,
    0,
  );
});
