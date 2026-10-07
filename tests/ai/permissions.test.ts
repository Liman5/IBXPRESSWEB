/**
 * IBXpress – IBX AI Core : permissions d'administration.
 *
 * L'IA coûte de l'argent et peut être coupée : ce n'est pas une opération de
 * support. On vérifie donc que consulter et MODIFIER sont deux droits distincts.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ADMIN_LEVELS,
  ADMIN_PERMISSIONS,
  hasAdminPermission,
  resolveAdminPermissions,
} from "../../app/lib/delivery/adminPolicy";

describe("permissions IA", () => {
  it("les trois permissions IA sont déclarées", () => {
    assert.ok(ADMIN_PERMISSIONS.includes("ai.view"));
    assert.ok(ADMIN_PERMISSIONS.includes("ai.manage"));
    assert.ok(ADMIN_PERMISSIONS.includes("ai.settings"));
  });

  it("le propriétaire et l'administrateur peuvent consulter ET régler", () => {
    for (const level of [ADMIN_LEVELS.OWNER, ADMIN_LEVELS.ADMIN]) {
      assert.equal(hasAdminPermission(level, "ai.view"), true);
      assert.equal(hasAdminPermission(level, "ai.settings"), true);
    }
  });

  it("le support et la finance CONSULTENT mais ne règlent pas les budgets", () => {
    for (const level of [ADMIN_LEVELS.SUPPORT, ADMIN_LEVELS.FINANCE, ADMIN_LEVELS.OPERATIONS]) {
      assert.equal(hasAdminPermission(level, "ai.view"), true, `${level} doit pouvoir consulter`);
      assert.equal(hasAdminPermission(level, "ai.settings"), false, `${level} ne doit pas régler`);
      assert.equal(hasAdminPermission(level, "ai.manage"), false, `${level} ne doit pas couper`);
    }
  });

  it("une permission IA explicite s'ajoute à celles du niveau", () => {
    const permissions = resolveAdminPermissions(ADMIN_LEVELS.SUPPORT, ["ai.settings"]);
    assert.ok(permissions.includes("ai.view"));
    assert.ok(permissions.includes("ai.settings"));
  });

  it("une permission IA inventée n'est jamais accordée", () => {
    const permissions = resolveAdminPermissions(ADMIN_LEVELS.OWNER, ["ai.root"]);
    assert.equal(permissions.includes("ai.root"), false);
  });
});
