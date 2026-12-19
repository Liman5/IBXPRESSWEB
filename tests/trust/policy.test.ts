import test from "node:test";
import {
  canManageTrustAccess,
  TRUST_PERMISSIONS,
  resolveAdminPermissions,
} from "../../app/lib/delivery/adminPolicy";
import assert from "node:assert/strict";
test("seul le propriétaire gère les permissions du centre, y compris leur révocation", () => {
  for (const p of Object.keys(TRUST_PERMISSIONS)) {
    assert.equal(canManageTrustAccess("admin", [], [p]), false);
    assert.equal(canManageTrustAccess("admin", [p], []), false);
    assert.equal(canManageTrustAccess("owner", [], [p]), true);
    assert.equal(canManageTrustAccess("owner", [p], []), true);
    assert.equal(resolveAdminPermissions("admin").includes(p), false);
    assert.equal(resolveAdminPermissions("operations", [p]).includes(p), true);
  }
});
import {
  confidence,
  proposedWeights,
  previewReturn,
} from "../../app/lib/trust/policy";
import {
  submittedRequiredDocuments,
  REQUIRED_DRIVER_DOCUMENTS,
} from "../../app/lib/delivery/driverDocuments";
test("score explicable, seuil, dédoublonnage et exclusions", () => {
  const ok = {
    id: "1",
    status: "completed" as const,
    onTime: true,
    safe: true,
    kept: true,
    verifiedStars: 5,
  };
  assert.equal(confidence([ok], 2).score, null);
  assert.equal(
    confidence([{ ...ok, verifiedStars: undefined }], 1).score,
    null,
  );
  assert.throws(() => confidence([ok, ok], 1));
  assert.throws(() => confidence([ok], 1, { ...proposedWeights, onTime: 10 }));
  const history = [ok, { ...ok, id: "2", onTime: false }];
  const ignored = (
    ["disputed", "refused", "unavailable", "excused"] as const
  ).map((status) => ({ ...ok, status, onTime: false }));
  const exceptions = (
    ["buyer", "seller", "breakdown", "accident", "force_majeure"] as const
  ).map((exception) => ({ ...ok, exception, safe: false }));
  const r = confidence([...history, ...ignored, ...exceptions], 2);
  assert.equal(r.score, 90);
  assert.equal(r.excluded, 9);
  assert.equal(
    confidence(history, 2, { ...proposedWeights, onTime: 40, delivered: 15 })
      .score,
    80,
  );
});
test("simulation XOF, quantités fractionnées et frais motivés", () => {
  const line = {
    id: "1",
    paid: 1001,
    sellerNet: 901,
    quantity: 3,
    alreadyReturned: 0,
    requested: 1,
  };
  const rule = {
    version: "A.1",
    reason: "Retour demandé",
    responsible: "buyer" as const,
    fixed: 10,
    basisPoints: 500,
    cap: 30,
    exempt: false,
  };
  const full = previewReturn(
    [{ ...line, requested: 3 }],
    "change_of_mind",
    rule,
  );
  assert.equal(full.refund, 971);
  assert.equal(full.sellerRemaining, 0);
  for (const cause of ["defect", "nonconformity", "other"] as const)
    assert.equal(previewReturn([line], cause, rule).fee, 0);
  for (const change of [
    { exempt: true },
    { responsible: "platform" as const },
    { responsible: "seller" as const },
  ])
    assert.equal(
      previewReturn([line], "change_of_mind", { ...rule, ...change }).fee,
      0,
    );
  const units = [0, 1, 2].map((alreadyReturned) =>
    previewReturn([{ ...line, alreadyReturned }], "defect"),
  );
  assert.equal(
    units.reduce((s, d) => s + d.refund, 0),
    1001,
  );
  assert.equal(
    units.reduce((s, d) => s + d.sellerReduction, 0),
    901,
  );
  assert.throws(() => previewReturn([line, line], "other"));
  assert.throws(() =>
    previewReturn([{ ...line, alreadyReturned: 3 }], "other"),
  );
  assert.throws(() =>
    previewReturn([line], "change_of_mind", { ...rule, cap: 500, fixed: 400 }),
  );
});
test("un dépôt en attente périmé ou de date invalide ne complète pas le dossier", () => {
  for (const expiresAt of ["2000-01-01", "invalide"])
    assert.deepEqual(
      submittedRequiredDocuments(
        REQUIRED_DRIVER_DOCUMENTS.map((docType) => ({
          docType,
          status: "pending",
          expiresAt,
        })),
      ),
      [],
    );
});
