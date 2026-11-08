import test from "node:test";
import assert from "node:assert/strict";

import { buildPreferenceRows } from "../../app/lib/notifications/preferences";

/**
 * PROFIL – préférences de notification (P3).
 * Vérifie ce qui est réellement modifiable par l'utilisateur.
 */

test("préférences : paiement et sécurité sont verrouillés et TOUJOURS actifs", () => {
  const rows = buildPreferenceRows([
    { category: "payment", in_app_enabled: false, push_enabled: false, email_enabled: false },
    { category: "security", in_app_enabled: false, push_enabled: false, email_enabled: false },
  ]);

  const payment = rows.find((row) => row.category === "payment");
  const security = rows.find((row) => row.category === "security");

  assert.equal(payment?.locked, true);
  assert.equal(payment?.inAppEnabled, true);
  assert.equal(payment?.pushEnabled, true);
  assert.equal(security?.locked, true);
  assert.equal(security?.pushEnabled, true);
});

test("préférences : les autres catégories suivent le choix de l'utilisateur", () => {
  const rows = buildPreferenceRows([
    { category: "promotions", in_app_enabled: true, push_enabled: false, email_enabled: false },
  ]);

  const promo = rows.find((row) => row.category === "promotions");
  assert.equal(promo?.locked, false);
  assert.equal(promo?.pushEnabled, false);
  assert.equal(promo?.inAppEnabled, true);
});

test("préférences : valeurs par défaut sans ligne en base (cloche et push actifs)", () => {
  const rows = buildPreferenceRows([]);
  const commerce = rows.find((row) => row.category === "commerce");

  assert.equal(commerce?.inAppEnabled, true);
  assert.equal(commerce?.pushEnabled, true);
  assert.equal(commerce?.emailEnabled, false);
  assert.ok(rows.length >= 10, "toutes les catégories doivent être proposées");
});
