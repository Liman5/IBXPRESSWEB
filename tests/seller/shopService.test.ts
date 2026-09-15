/**
 * IBXpress – tests de la validation de la boutique du vendeur.
 *
 * Ces tests protègent une règle précise : la mise à jour doit être PARTIELLE.
 * Sans elle, le site (qui n'envoie pas `notes`) écraserait les notes saisies
 * depuis l'application mobile, et le mobile écraserait les collections et les
 * produits mis en avant définis sur le site.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { validateShopSettings } from "../../app/lib/seller/shopService";

const UUID_A = "11111111-1111-1111-1111-111111111111";
const UUID_B = "22222222-2222-2222-2222-222222222222";

describe("validateShopSettings – mise à jour partielle", () => {
  it("ne renvoie que les clés réellement envoyées", () => {
    const result = validateShopSettings({ tagline: "Chez Awa" });

    assert.equal(result.ok, true);
    assert.deepEqual(Object.keys(result.value ?? {}), ["tagline"]);
    assert.equal(result.value?.tagline, "Chez Awa");
  });

  it("n'écrase pas les notes du mobile quand le site enregistre", () => {
    const result = validateShopSettings({
      bannerUrl: "https://exemple.test/banniere.jpg",
      theme: "blue",
      featuredIds: [UUID_A],
      collections: [{ name: "Nouveautés", productIds: [UUID_B] }],
    });

    assert.equal(result.ok, true);
    assert.ok(!("notes" in (result.value ?? {})), "notes ne doit pas être écrasé");
    assert.deepEqual(result.value?.featured_ids, [UUID_A]);
    assert.deepEqual(result.value?.collections, [
      { name: "Nouveautés", productIds: [UUID_B] },
    ]);
  });

  it("ignore les identifiants produits qui ne sont pas des UUID", () => {
    const result = validateShopSettings({
      featuredIds: [UUID_A, "p1", "demo-2"],
      collections: [{ name: "Test", productIds: [UUID_B, "p1"] }],
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.value?.featured_ids, [UUID_A]);
    assert.deepEqual(result.value?.collections, [{ name: "Test", productIds: [UUID_B] }]);
  });

  it("refuse un thème inconnu et un code pays invalide", () => {
    assert.equal(validateShopSettings({ theme: "turquoise" }).ok, false);
    assert.equal(validateShopSettings({ countryCode: "TGO" }).ok, false);
  });

  it("refuse une requête sans aucun réglage reconnu", () => {
    const result = validateShopSettings({ inconnu: true });

    assert.equal(result.ok, false);
    assert.match(result.errors.join(" "), /Aucun réglage reconnu/);
  });

  it("enregistre l'état d'activité de la boutique (pause / vacances)", () => {
    const result = validateShopSettings({ isPaused: true, isOnHoliday: true });

    assert.equal(result.ok, true);
    assert.equal(result.value?.is_paused, true);
    assert.equal(result.value?.is_on_holiday, true);
  });

  it("ne touche pas à l'état d'activité si le champ est absent", () => {
    const result = validateShopSettings({ tagline: "Chez Awa" });

    assert.equal(result.ok, true);
    assert.equal("is_paused" in (result.value ?? {}), false);
    assert.equal("is_on_holiday" in (result.value ?? {}), false);
  });

  it("borne les collections : nom obligatoire et listes limitées", () => {
    const result = validateShopSettings({
      collections: [
        { name: "   ", productIds: [UUID_A] },
        { name: "Soldes", productIds: [UUID_A, UUID_B] },
      ],
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.value?.collections, [
      { name: "Soldes", productIds: [UUID_A, UUID_B] },
    ]);
  });
});
