/**
 * IBXpress – IBX AI Core : garde-fous de sortie.
 *
 * La promesse testée ici : l'IA ne remplit JAMAIS un champ qu'elle ignore. Un
 * champ absent devient « Information non fournie » — jamais une valeur plausible
 * mais fausse.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  MISSING_INFO,
  fieldsWithMissingInfo,
  fieldOrMissing,
  isIdenticalToSource,
  normalizeForCompare,
  optionalField,
  parseJsonObject,
  sanitizeModelText,
} from "../../app/lib/ai/promptGuards";

describe("champs ignorés", () => {
  it("un champ vide, nul ou absent vaut « Information non fournie »", () => {
    assert.equal(MISSING_INFO, "Information non fournie");
    assert.equal(fieldOrMissing(""), MISSING_INFO);
    assert.equal(fieldOrMissing("   "), MISSING_INFO);
    assert.equal(fieldOrMissing(null), MISSING_INFO);
    assert.equal(fieldOrMissing(undefined), MISSING_INFO);
    assert.equal(fieldOrMissing({}), MISSING_INFO);
  });

  it("une valeur réellement fournie est conservée (texte, nombre, booléen)", () => {
    assert.equal(fieldOrMissing("  iPhone 13  "), "iPhone 13");
    assert.equal(fieldOrMissing(128), "128");
    assert.equal(fieldOrMissing(true), "oui");
    assert.equal(fieldOrMissing(false), "non");
  });

  it("un champ optionnel absent reste absent (null), il n'est pas rempli", () => {
    assert.equal(optionalField(""), null);
    assert.equal(optionalField("  "), null);
    assert.equal(optionalField(null), null);
    assert.equal(optionalField("Écran"), "Écran");
  });
});

describe("projection sur des champs connus", () => {
  it("ne retient que les clés attendues et signale celles écartées", () => {
    const result = fieldsWithMissingInfo(
      { couleur: "noir", garantie: "12 mois", prix: 45000 },
      ["couleur", "garantie"],
    );

    assert.deepEqual(result.fields, { couleur: "noir", garantie: "12 mois" });
    assert.deepEqual(result.dropped, ["prix"]);
  });

  it("un champ attendu mais absent du modèle devient « Information non fournie »", () => {
    const result = fieldsWithMissingInfo({ couleur: "noir" }, ["couleur", "garantie"]);
    assert.equal(result.fields.garantie, MISSING_INFO);
  });

  it("une réponse nulle ne fabrique aucun champ", () => {
    const result = fieldsWithMissingInfo(null, ["couleur"]);
    assert.deepEqual(result.fields, { couleur: MISSING_INFO });
    assert.deepEqual(result.dropped, []);
  });
});

describe("nettoyage du texte du modèle", () => {
  it("retire les caractères de contrôle et les bordures", () => {
    assert.equal(sanitizeModelText("  Bonjour\u0007 le monde  "), "Bonjour le monde");
  });

  it("tronque à la longueur maximale demandée", () => {
    assert.equal(sanitizeModelText("abcdefghij", 4), "abcd");
  });

  it("une réponse vide ou d'un autre type vaut null (pas un faux texte)", () => {
    assert.equal(sanitizeModelText("   "), null);
    assert.equal(sanitizeModelText(null), null);
    assert.equal(sanitizeModelText(42), null);
  });
});

describe("lecture d'une réponse JSON", () => {
  it("accepte un objet JSON encadré de balises Markdown", () => {
    const parsed = parseJsonObject('```json\n{"titre":"iPhone 13"}\n```');

    assert.equal(parsed.ok, true);
    assert.equal(parsed.value?.titre, "iPhone 13");
  });

  it("accepte un objet entouré de texte", () => {
    const parsed = parseJsonObject('Voici la fiche : {"titre":"iPhone 13"} — voilà.');
    assert.equal(parsed.ok, true);
    assert.equal(parsed.value?.titre, "iPhone 13");
  });

  it("refuse un JSON illisible ou non-objet plutôt que de le « réparer »", () => {
    assert.equal(parseJsonObject("aucun json ici").ok, false);
    assert.equal(parseJsonObject("{ pas du json }").ok, false);
    assert.equal(parseJsonObject("[1,2,3]").value, null);
    assert.equal(parseJsonObject("").ok, false);
    assert.equal(parseJsonObject(null).ok, false);
  });
});

describe("comparaison avec l'original", () => {
  it("ignore casse, accents et espaces", () => {
    assert.equal(normalizeForCompare("  Déjà  VU "), "deja vu");
    assert.equal(isIdenticalToSource("Bonjour le monde", "  bonjour   LE MONDE  "), true);
    assert.equal(isIdenticalToSource("Bonjour", "Hello"), false);
  });

  it("deux textes vides ne sont jamais déclarés identiques", () => {
    assert.equal(isIdenticalToSource("", ""), false);
    assert.equal(isIdenticalToSource("Bonjour", ""), false);
  });
});
