/**
 * IBXpress – Plateforme : politique des administrateurs (§30, §33).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ADMIN_LEVELS,
  ADMIN_LEVEL_PERMISSIONS,
  ADMIN_PERMISSIONS,
  adminLevelRank,
  canGrantAdmin,
  canRevokeAdmin,
  canUpdateAdmin,
  describeAdminLevel,
  hasAdminPermission,
  isAdminLevel,
  resolveAdminPermissions,
  validateAdminInput,
} from "../../app/lib/delivery/adminPolicy";

describe("niveaux et permissions (§30)", () => {
  it("reconnaît uniquement les niveaux définis", () => {
    assert.equal(isAdminLevel("owner"), true);
    assert.equal(isAdminLevel("root"), false);
  });

  it("respecte la hiérarchie", () => {
    assert.ok(adminLevelRank(ADMIN_LEVELS.OWNER) > adminLevelRank(ADMIN_LEVELS.ADMIN));
    assert.ok(adminLevelRank(ADMIN_LEVELS.ADMIN) > adminLevelRank(ADMIN_LEVELS.SUPPORT));
  });

  it("le support ne gère pas les administrateurs, le propriétaire oui", () => {
    assert.equal(hasAdminPermission(ADMIN_LEVELS.SUPPORT, "admins.manage"), false);
    assert.equal(hasAdminPermission(ADMIN_LEVELS.OWNER, "admins.manage"), true);
  });

  it("les permissions explicites s'ajoutent à celles du niveau", () => {
    const permissions = resolveAdminPermissions(ADMIN_LEVELS.SUPPORT, ["payouts.manage"]);
    assert.ok(permissions.includes("cases.manage"));
    assert.ok(permissions.includes("payouts.manage"));
  });

  it("une permission inconnue n'est jamais accordée", () => {
    const permissions = resolveAdminPermissions(ADMIN_LEVELS.SUPPORT, ["root.everything"]);
    assert.deepEqual(permissions, [...ADMIN_LEVEL_PERMISSIONS.support]);
  });

  it("toutes les permissions déclarées sont utilisables", () => {
    assert.ok(ADMIN_PERMISSIONS.includes("drivers.review"));
    assert.match(describeAdminLevel(ADMIN_LEVELS.FINANCE), /payouts.manage/);
  });
});

describe("nomination d'un administrateur", () => {
  it("exige que le compte existe déjà", () => {
    const decision = canGrantAdmin({
      actorLevel: ADMIN_LEVELS.OWNER,
      targetLevel: ADMIN_LEVELS.SUPPORT,
      targetHasAccount: false,
      targetAlreadyAdmin: false,
    });
    assert.equal(decision.allowed, false);
    assert.match(decision.reason ?? "", /compte/i);
  });

  it("refuse un compte déjà administrateur", () => {
    assert.equal(
      canGrantAdmin({
        actorLevel: ADMIN_LEVELS.OWNER,
        targetLevel: ADMIN_LEVELS.SUPPORT,
        targetHasAccount: true,
        targetAlreadyAdmin: true,
      }).allowed,
      false,
    );
  });

  it("interdit de nommer au-dessus de son propre niveau", () => {
    const decision = canGrantAdmin({
      actorLevel: ADMIN_LEVELS.SUPPORT,
      targetLevel: ADMIN_LEVELS.ADMIN,
      targetHasAccount: true,
      targetAlreadyAdmin: false,
    });
    assert.equal(decision.allowed, false);
  });

  it("seul un propriétaire peut nommer un propriétaire", () => {
    assert.equal(
      canGrantAdmin({
        actorLevel: ADMIN_LEVELS.ADMIN,
        targetLevel: ADMIN_LEVELS.OWNER,
        targetHasAccount: true,
        targetAlreadyAdmin: false,
      }).allowed,
      false,
    );
    assert.equal(
      canGrantAdmin({
        actorLevel: ADMIN_LEVELS.OWNER,
        targetLevel: ADMIN_LEVELS.OWNER,
        targetHasAccount: true,
        targetAlreadyAdmin: false,
      }).allowed,
      true,
    );
  });
});

describe("modification et révocation", () => {
  it("protège le dernier propriétaire (rétrogradation)", () => {
    const decision = canUpdateAdmin({
      actorLevel: ADMIN_LEVELS.OWNER,
      targetLevel: ADMIN_LEVELS.OWNER,
      newLevel: ADMIN_LEVELS.SUPPORT,
      activeOwners: 1,
    });
    assert.equal(decision.allowed, false);
    assert.match(decision.reason ?? "", /dernier propriétaire/i);
  });

  it("autorise la rétrogradation s'il reste un autre propriétaire", () => {
    assert.equal(
      canUpdateAdmin({
        actorLevel: ADMIN_LEVELS.OWNER,
        targetLevel: ADMIN_LEVELS.OWNER,
        newLevel: ADMIN_LEVELS.ADMIN,
        activeOwners: 2,
      }).allowed,
      true,
    );
  });

  it("interdit la modification d'un niveau supérieur au sien", () => {
    assert.equal(
      canUpdateAdmin({
        actorLevel: ADMIN_LEVELS.SUPPORT,
        targetLevel: ADMIN_LEVELS.ADMIN,
        newLevel: ADMIN_LEVELS.SUPPORT,
        activeOwners: 3,
      }).allowed,
      false,
    );
  });

  it("personne ne peut se révoquer soi-même", () => {
    const decision = canRevokeAdmin({
      actorUserId: "user-1",
      targetUserId: "user-1",
      targetLevel: ADMIN_LEVELS.ADMIN,
      activeOwners: 2,
    });
    assert.equal(decision.allowed, false);
    assert.match(decision.reason ?? "", /propre accès/i);
  });

  it("le dernier propriétaire ne peut pas être révoqué", () => {
    assert.equal(
      canRevokeAdmin({
        actorUserId: "user-1",
        targetUserId: "user-2",
        targetLevel: ADMIN_LEVELS.OWNER,
        activeOwners: 1,
      }).allowed,
      false,
    );
    assert.equal(
      canRevokeAdmin({
        actorUserId: "user-1",
        targetUserId: "user-3",
        targetLevel: ADMIN_LEVELS.SUPPORT,
        activeOwners: 1,
      }).allowed,
      true,
    );
  });
});

describe("validation de la saisie", () => {
  it("refuse une adresse invalide et un niveau inconnu", () => {
    assert.equal(validateAdminInput({ email: "pas-un-email" }).ok, false);
    assert.equal(
      validateAdminInput({ email: "ok@example.com", level: "root" }).ok,
      false,
    );
  });

  it("normalise l'e-mail et borne les notes", () => {
    const result = validateAdminInput({
      email: "  Chef@Example.COM ",
      level: "support",
      notes: "x".repeat(600),
    });
    assert.equal(result.ok, true);
    assert.equal(result.email, "chef@example.com");
    assert.equal(result.notes?.length, 500);
  });
});
