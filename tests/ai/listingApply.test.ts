/**
 * IBXpress – IBX AI : report d'une fiche proposée dans le formulaire.
 *
 * Ces tests protègent les règles qui évitent de SABOTER le travail du vendeur :
 *   * « Information non fournie » n'est jamais recopié comme une donnée ;
 *   * un champ déjà saisi n'est jamais écrasé ;
 *   * une catégorie hors liste est refusée (elle casserait les filtres).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  LISTING_MISSING_VALUE,
  applyListingFields,
  attributesToPairs,
  isUsableListingValue,
  pairsToAttributes,
  parseListingPrice,
  parseListingWeightKg,
} from "../../app/lib/ai/listingApply";

describe("valeur utilisable ou non", () => {
  it("« Information non fournie » n'est PAS une donnée", () => {
    assert.equal(isUsableListingValue(LISTING_MISSING_VALUE), false);
    assert.equal(isUsableListingValue("  Information non fournie "), false);
  });

  it("une vraie valeur est utilisable", () => {
    assert.equal(isUsableListingValue("iPhone 13"), true);
    assert.equal(isUsableListingValue(""), false);
    assert.equal(isUsableListingValue("   "), false);
    assert.equal(isUsableListingValue(undefined), false);
    assert.equal(isUsableListingValue(42), false);
  });
});

describe("report dans le formulaire", () => {
  const emptyForm = { title: "", description: "", category: "", subcategory: "", attributes: [] };

  it("remplit les champs vides et liste ce qui a été appliqué", () => {
    const result = applyListingFields(emptyForm, {
      titre: "iPhone 13 128 Go",
      description: "Téléphone propre, batterie 88 %.",
      marque: "Apple",
      couleur: "Noir",
      garantie: LISTING_MISSING_VALUE,
    });

    assert.equal(result.form.title, "iPhone 13 128 Go");
    assert.equal(result.form.description, "Téléphone propre, batterie 88 %.");
    assert.deepEqual(result.form.attributes, [
      { key: "Marque", value: "Apple" },
      { key: "Couleur", value: "Noir" },
    ]);
    assert.ok(result.applied.includes("Titre"));
    assert.ok(!result.applied.includes("Garantie"), "valeur absente : jamais appliquée");
  });

  it("n'écrase JAMAIS ce que le vendeur a déjà écrit", () => {
    const form = { ...emptyForm, title: "Mon titre à moi", description: "Ma description." };
    const result = applyListingFields(form, {
      titre: "Titre proposé par l'IA",
      description: "Description proposée.",
    });

    assert.equal(result.form.title, "Mon titre à moi");
    assert.equal(result.form.description, "Ma description.");
    assert.deepEqual(result.applied, []);
    assert.deepEqual(result.skipped.sort(), ["Description", "Titre"]);
  });

  it("refuse une catégorie hors de la liste officielle", () => {
    const result = applyListingFields(emptyForm, { categorie: "Catégorie inventée" });
    assert.equal(result.form.category, "");
    assert.deepEqual(result.applied, []);
  });

  it("n'ajoute pas deux fois le même attribut", () => {
    const form = { ...emptyForm, attributes: [{ key: "Couleur", value: "Rouge" }] };
    const result = applyListingFields(form, { couleur: "Bleu" });

    assert.deepEqual(result.form.attributes, [{ key: "Couleur", value: "Rouge" }]);
    assert.ok(result.skipped.includes("Couleur"));
  });

  it("ne modifie pas le formulaire d'origine (aucun effet de bord)", () => {
    const form = { ...emptyForm, attributes: [] };
    applyListingFields(form, { titre: "Test" });
    assert.equal(form.title, "");
  });

  it("résiste à des champs absents ou mal formés", () => {
    const result = applyListingFields(emptyForm, null);
    assert.deepEqual(result.applied, []);
    assert.deepEqual(result.form.attributes, []);
  });
});

describe("conversion des attributs (deux formes coexistent)", () => {
  it("objet → paires", () => {
    assert.deepEqual(attributesToPairs({ Marque: "Apple", Couleur: "Noir" }), [
      { key: "Marque", value: "Apple" },
      { key: "Couleur", value: "Noir" },
    ]);
  });

  it("paires → objet", () => {
    assert.deepEqual(pairsToAttributes([{ key: "Marque", value: "Apple" }]), { Marque: "Apple" });
  });

  it("aller-retour stable, valeurs vides conservées", () => {
    assert.deepEqual(pairsToAttributes(attributesToPairs({ A: 1, B: "" })), { A: "1", B: "" });
  });

  it("valeurs absentes ou mal formées neutralisées", () => {
    assert.deepEqual(attributesToPairs(null), []);
    assert.deepEqual(attributesToPairs("texte"), []);
    assert.deepEqual(pairsToAttributes(undefined), {});
    assert.deepEqual(pairsToAttributes([null, { value: "sans clé" }, { key: "Ok", value: "1" }]), {
      Ok: "1",
    });
  });

describe("prix et poids proposés : normalisés, jamais faux", () => {
  it("un prix quel que soit son écriture devient des chiffres seuls", () => {
    assert.equal(parseListingPrice("150 000"), "150000");
    assert.equal(parseListingPrice("150.000"), "150000");
    assert.equal(parseListingPrice("150000 FCFA"), "150000");
    assert.equal(parseListingPrice("150000"), "150000");
  });

  it("un prix illisible ou nul ne remplit RIEN (jamais NaN)", () => {
    assert.equal(parseListingPrice("Information non fournie"), "");
    assert.equal(parseListingPrice("à négocier"), "");
    assert.equal(parseListingPrice("0"), "");
    assert.equal(parseListingPrice(null), "");
  });

  it("un poids en grammes est converti en kilogrammes", () => {
    assert.equal(parseListingWeightKg("174 g"), "0.174");
    assert.equal(parseListingWeightKg("174"), "0.174");
    assert.equal(parseListingWeightKg("0,174"), "0.174");
    assert.equal(parseListingWeightKg("0.25 kg"), "0.25");
  });

  it("un poids invraisemblable est refusé", () => {
    assert.equal(parseListingWeightKg("999 kg"), "");
    assert.equal(parseListingWeightKg("0"), "");
    assert.equal(parseListingWeightKg("Information non fournie"), "");
  });

  it("le report remplit les champs numériques du formulaire", () => {
    const result = applyListingFields(
      { price: "", oldPrice: "", weightKg: "", attributes: [] },
      { prix: "150 000", prixBarre: "200000 F", poidsKg: "174 g" },
    );

    assert.equal(result.form.price, "150000");
    assert.equal(result.form.oldPrice, "200000");
    assert.equal(result.form.weightKg, "0.174");
    assert.ok(result.applied.includes("Prix"));
    assert.ok(result.applied.includes("Prix barré"));
    assert.ok(result.applied.includes("Poids (kg)"));
  });

  it("un prix déjà saisi par le vendeur n'est jamais écrasé", () => {
    const result = applyListingFields({ price: "120000" }, { prix: "150000" });

    assert.equal(result.form.price, "120000");
    assert.ok(result.skipped.includes("Prix"));
  });

  it("la livraison annoncée devient un attribut lisible", () => {
    const result = applyListingFields(
      { attributes: [] },
      { livraison: "livraison nationale" },
    );

    assert.deepEqual(result.form.attributes, [{ key: "Livraison", value: "livraison nationale" }]);
  });
});

});
