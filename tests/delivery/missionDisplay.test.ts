/**
 * IBXpress – Livraison : informations d'adresse affichées au livreur.
 *
 * Le livreur doit pouvoir compter sur ces lignes : jamais de « ±null m », jamais
 * de séparateur orphelin, et rien du tout quand l'acheteur n'a pas mesuré sa
 * position.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { describeDropoffDetails } from "../../app/lib/delivery/missionDisplay";

test("adresse reconnue et précision sont affichées ensemble", () => {
  assert.equal(
    describeDropoffDetails({
      formattedAddress: "Rue 12, Bè, Lomé, Togo",
      accuracyM: 12,
    }),
    "Adresse reconnue : Rue 12, Bè, Lomé, Togo · position mesurée à ±12 m",
  );
});

test("une seule information disponible est affichée sans séparateur orphelin", () => {
  assert.equal(
    describeDropoffDetails({ formattedAddress: "Rue 12, Bè", accuracyM: null }),
    "Adresse reconnue : Rue 12, Bè",
  );
  assert.equal(
    describeDropoffDetails({ formattedAddress: null, accuracyM: 8 }),
    "position mesurée à ±8 m",
  );
});

test("aucune information ne produit aucune ligne", () => {
  assert.equal(describeDropoffDetails({}), "");
  assert.equal(describeDropoffDetails({ formattedAddress: null, accuracyM: null }), "");
  assert.equal(describeDropoffDetails({ formattedAddress: "   ", accuracyM: 0 }), "");
});

test("une précision aberrante n'est jamais affichée", () => {
  assert.equal(describeDropoffDetails({ accuracyM: Number.NaN }), "");
  assert.equal(describeDropoffDetails({ accuracyM: Number.POSITIVE_INFINITY }), "");
  assert.equal(describeDropoffDetails({ accuracyM: -5 }), "");
  assert.equal(describeDropoffDetails({ accuracyM: 0 }), "");
});

test("la précision est arrondie au mètre", () => {
  assert.equal(describeDropoffDetails({ accuracyM: 12.4 }), "position mesurée à ±12 m");
  assert.equal(describeDropoffDetails({ accuracyM: 12.6 }), "position mesurée à ±13 m");
});
