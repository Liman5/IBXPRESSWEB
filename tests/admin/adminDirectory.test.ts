/**
 * IBXpress – Administration : tests de l'annuaire réel (fonctions PURES).
 *
 * Ce qui est vérifié ici, c'est ce qui a causé les bugs signalés :
 *   - l'écran affichait des utilisateurs INVENTÉS (`MOCK_USERS`) ;
 *   - une recherche mal filtrée pouvait casser la requête PostgREST ;
 *   - la fusion profil / boutique / administrateur doit rester exacte.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  assignableRole,
  buildDirectoryRows,
  displayName,
  normalizePage,
  normalizePageSize,
  normalizeSearch,
  DIRECTORY_MAX_PAGE_SIZE,
  DIRECTORY_PAGE_SIZE,
} from "../../app/lib/admin/directory";

test("normalizeSearch neutralise les caractères qui cassent PostgREST", () => {
  assert.equal(normalizeSearch("Awa, (test)%*"), "Awa test");
  assert.equal(normalizeSearch("   "), "");
  assert.equal(normalizeSearch(null), "");
});

test("normalizeSearch borne la longueur", () => {
  const long = "a".repeat(200);
  assert.equal(normalizeSearch(long).length, 60);
});

test("normalizePage refuse une page absurde", () => {
  assert.equal(normalizePage("3"), 3);
  assert.equal(normalizePage(0), 1);
  assert.equal(normalizePage(-8), 1);
  assert.equal(normalizePage("abc"), 1);
});

test("normalizePageSize borne entre 1 et le maximum", () => {
  assert.equal(normalizePageSize(undefined), DIRECTORY_PAGE_SIZE);
  assert.equal(normalizePageSize(5000), DIRECTORY_MAX_PAGE_SIZE);
  assert.equal(normalizePageSize(-2), DIRECTORY_PAGE_SIZE);
});

test("seuls les rôles attribuables sont acceptés (jamais « admin »)", () => {
  assert.equal(assignableRole("seller"), "seller");
  assert.equal(assignableRole("BUYER"), "buyer");
  assert.equal(assignableRole("delivery_driver"), "delivery_driver");
  assert.equal(assignableRole("admin"), null);
  assert.equal(assignableRole("root"), null);
});

test("displayName ne renvoie jamais une valeur vide", () => {
  assert.equal(displayName({ full_name: "Awa Traoré" }), "Awa Traoré");
  assert.equal(displayName({ full_name: "   ", email: "awa@ibxpress.tg" }), "awa");
  assert.equal(displayName({}), "Utilisateur sans nom");
});

test("buildDirectoryRows fusionne profil, boutique et statut admin", () => {
  const rows = buildDirectoryRows(
    [
      { id: "u1", full_name: "Awa", email: "awa@ibxpress.tg", role: "seller", created_at: "2026-01-01" },
      { id: "u2", full_name: null, email: "koffi@ibxpress.tg", role: "buyer", created_at: "2026-02-02" },
    ],
    [{ id: "s1", user_id: "u1", shop_name: "Awa Store", application_status: "approved", is_banned: false }],
    ["u2"],
  );

  assert.equal(rows.length, 2);

  const [first, second] = rows;
  assert.equal(first.sellerId, "s1");
  assert.equal(first.shopName, "Awa Store");
  assert.equal(first.applicationStatus, "approved");
  assert.equal(first.sellerBanned, false);
  assert.equal(first.isAdmin, false);

  /* Aucune boutique : les champs restent vides, rien n'est inventé. */
  assert.equal(second.email, "koffi@ibxpress.tg");
  assert.equal(second.sellerId, null);
  assert.equal(second.shopName, null);
  assert.equal(second.isAdmin, true);
});

test("buildDirectoryRows refuse une ligne sans identifiant", () => {
  const rows = buildDirectoryRows([{ full_name: "Sans id" }], [], []);
  assert.equal(rows.length, 0);
});
