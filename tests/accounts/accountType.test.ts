/**
 * IBXpress – type de compte affiché (§30).
 *
 * Le rôle enregistré fait foi : un livreur ne doit JAMAIS être présenté comme un
 * acheteur, un administrateur non plus.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { accountTypeLabel } from "../../app/lib/accountType";

test("chaque rôle affiche son propre libellé", () => {
  assert.equal(accountTypeLabel({ role: "buyer" }), "Acheteur");
  assert.equal(accountTypeLabel({ role: "seller" }), "Vendeur");
  assert.equal(accountTypeLabel({ role: "delivery_driver" }), "Livreur IBXpress");
  assert.equal(accountTypeLabel({ role: "admin" }), "Administration IBXpress");
});

test("un livreur inscrit comme livreur n'est pas affiché comme acheteur", () => {
  // Cas rapporté : aucune candidature vendeur, rôle `delivery_driver`.
  assert.equal(
    accountTypeLabel({ role: "delivery_driver", sellerApproved: false }),
    "Livreur IBXpress",
  );
});

test("la candidature vendeur approuvée rattrape un rôle resté « acheteur »", () => {
  // Comptes créés avant l'écriture du rôle à l'inscription.
  assert.equal(accountTypeLabel({ role: "buyer", sellerApproved: true }), "Vendeur");
});

test("la candidature vendeur ne masque jamais un autre rôle", () => {
  assert.equal(
    accountTypeLabel({ role: "delivery_driver", sellerApproved: true }),
    "Livreur IBXpress",
  );
  assert.equal(accountTypeLabel({ role: "admin", sellerApproved: true }), "Administration IBXpress");
});

test("un rôle illisible ne devient jamais « Livreur » par défaut", () => {
  assert.equal(accountTypeLabel({ role: null }), "Acheteur");
  assert.equal(accountTypeLabel({ role: "" }), "Acheteur");
  assert.equal(accountTypeLabel({ role: "inconnu" }), "Acheteur");
  assert.equal(accountTypeLabel({ role: null, sellerApproved: true }), "Vendeur");
});
