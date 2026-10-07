/**
 * IBXpress – Lots 2 à 6 : filtres de recherche, fiche produit, assistant vendeur,
 * chat et visuel marketing. Ces modules sont PURS : testés sans base ni réseau.
 *
 * Ce que ces tests protègent avant tout : RIEN N'EST INVENTÉ.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildSearchFilters,
  describeFilters,
  extractKeywordsFromText,
  extractMaxPriceFromText,
  foldWord,
  parseAmount,
  passesHardConstraints,
  rankProducts,
  scoreProduct,
} from "../../app/lib/products/searchFilters";
import {
  LISTING_FIELDS,
  listingSystemPrompt,
  projectListingDraft,
} from "../../app/lib/ai/agents/listingAgent";
import {
  ENHANCED_IMAGE_DISCLOSURE,
  enhancePrompt,
  GENERATED_IMAGE_DISCLOSURE,
  isPhotoBackground,
  PHOTO_BACKGROUNDS,
} from "../../app/lib/ai/agents/productImageAgent";
import { buildVectorQuery } from "../../app/lib/ai/agents/searchAgent";
import { AI_MISSING_INFO } from "../../app/lib/ai/constants";
import { isVectorSearchEnabled, toPgVectorLiteral } from "../../app/lib/ai/embeddings";
import { mapProductMediaRow } from "../../app/lib/products/productMediaService";

describe("compréhension d'une demande (sans IA)", () => {
  it("retire les mots vides et garde les mots utiles", () => {
    const keywords = extractKeywordsFromText(
      "Je cherche des chaussures Nike noires pour homme à moins de 30 000 FCFA",
    );

    assert.deepEqual(keywords, ["chaussures", "Nike", "noires", "homme"]);
  });

  it("comprend un budget écrit à la française", () => {
    assert.equal(extractMaxPriceFromText("moins de 30 000 FCFA"), 30_000);
    assert.equal(extractMaxPriceFromText("jusqu'à 15000"), 15_000);
    assert.equal(extractMaxPriceFromText("chaussures Nike"), null);
  });

  it("lit les montants sans jamais inventer une valeur", () => {
    assert.equal(parseAmount("30 000"), 30_000);
    assert.equal(parseAmount("30.000"), 30_000);
    assert.equal(parseAmount("30,000"), 30_000);
    assert.equal(parseAmount("1 234,56"), 1234.56);
    assert.equal(parseAmount("abc"), null);
    assert.equal(parseAmount(""), null);
  });

  it("normalise pour comparer (casse et accents)", () => {
    assert.equal(foldWord("  CHAUSSURES  "), "chaussures");
    assert.equal(foldWord("Écran"), "ecran");
  });
});

describe("filtres de recherche", () => {
  it("borne et nettoie la sortie d'un modèle farfelu", () => {
    const filters = buildSearchFilters({
      keywords: ["chaussures", "chaussures", "nike", "   ", "a"],
      maxPrice: "-5",
      limit: 10_000,
      sort: "n'importe quoi",
      inStockOnly: true,
    });

    assert.deepEqual(filters.keywords, ["chaussures", "nike"], "doublons et mots trop courts écartés");
    // Un montant négatif n'est pas un montant : il est ignoré, jamais propagé.
    assert.equal(filters.maxPrice, null);
    assert.equal(filters.limit, 60, "limite ramenée au plafond autorisé");
    assert.equal(filters.sort, "pertinence");
    assert.equal(filters.inStockOnly, true);
  });

  it("se rabat sur le texte quand l'IA n'a rien renvoyé", () => {
    const filters = buildSearchFilters(null, "casque bluetooth moins de 20000 fcfa");
    assert.deepEqual(filters.keywords, ["casque", "bluetooth"]);
    assert.equal(filters.maxPrice, 20_000);
  });

  it("refuse un maximum inférieur au minimum (incohérence)", () => {
    const filters = buildSearchFilters({ minPrice: 50_000, maxPrice: 10_000 });
    assert.equal(filters.minPrice, 50_000);
    assert.equal(filters.maxPrice, null);
  });

  it("décrit la recherche réellement effectuée, en clair", () => {
    const summary = describeFilters(
      buildSearchFilters({ keywords: ["nike"], maxPrice: 30_000, inStockOnly: true }),
    );

    assert.match(summary, /nike/);
    assert.match(summary, /30\s?000/);
    assert.match(summary, /stock/);
    assert.equal(describeFilters(buildSearchFilters({})), "tout le catalogue");
  });
});

describe("pertinence : pas de faux amis", () => {
  const filters = buildSearchFilters({ keywords: ["chaussures", "nike"], maxPrice: 30_000 });

  it("exige TOUS les mots demandés", () => {
    assert.ok(
      scoreProduct({ name: "Chaussures Nike Air Max", price: 25_000 }, filters) > 0,
      "les deux mots sont présents",
    );
    assert.equal(
      scoreProduct({ name: "Chaussures Adidas", price: 25_000 }, filters),
      0,
      "« nike » manque : ce n'est pas une correspondance",
    );
    assert.equal(scoreProduct({ name: "Casque Bluetooth", price: 10_000 }, filters), 0);
  });

  it("respecte le budget et le stock demandés", () => {
    const inStock = buildSearchFilters({ keywords: ["nike"], inStockOnly: true });
    assert.equal(scoreProduct({ name: "Nike Air", stock: 0 }, inStock), 0);
    assert.ok(scoreProduct({ name: "Nike Air", stock: 3 }, inStock) > 0);
    assert.equal(scoreProduct({ name: "Nike Air", price: 31_000 }, filters), 0);
  });

  it("les produits écartés ne figurent pas dans le résultat classé", () => {
    const ranked = rankProducts(
      [
        { name: "Chaussures Adidas", price: 20_000 },
        { name: "Chaussures Nike Air Max", price: 25_000 },
        { name: "Chaussures Nike Revolution", price: 15_000 },
      ],
      filters,
    );

    assert.equal(ranked.length, 2);
    assert.ok(ranked.every((product) => product.name.includes("Nike")));
  });

  it("trie par prix quand on le demande", () => {
    const byPrice = rankProducts(
      [
        { name: "Nike Air Max", price: 25_000 },
        { name: "Nike Revolution", price: 15_000 },
      ],
      buildSearchFilters({ keywords: ["nike"], sort: "prix_croissant" }),
    );

    assert.deepEqual(
      byPrice.map((product) => product.price),
      [15_000, 25_000],
    );
  });
});

describe("fiche produit : l'IA n'invente aucun champ", () => {
  it("un champ absent devient « Information non fournie »", () => {
    const draft = projectListingDraft({
      titre: "iPhone 13 128 Go",
      couleur: "noir",
      description: "Téléphone utilisé, propre.",
    });

    assert.equal(draft.fields.titre, "iPhone 13 128 Go");
    assert.equal(draft.fields.couleur, "noir");
    // Rien dans la demande ne parle de garantie : on ne l'invente pas.
    assert.equal(draft.fields.garantie, AI_MISSING_INFO);
    assert.ok(draft.missing.includes("garantie"));
    assert.ok(draft.missing.includes("marque"));
  });

  it("écarte les champs hors format IBXpress", () => {
    const draft = projectListingDraft({ titre: "Casque", prix_conseille: "9000", emoji: "🎧" });

    assert.deepEqual(draft.dropped.sort(), ["emoji", "prix_conseille"]);
    assert.equal(Object.keys(draft.fields).length, LISTING_FIELDS.length);
  });

  it("transforme les listes de tags en texte lisible", () => {
    const draft = projectListingDraft({ tags: ["apple", "iphone", "apple", ""] });
    assert.equal(draft.fields.tags, "apple, iphone");
  });

  it("une réponse vide ou illisible ne fabrique aucun champ", () => {
    const draft = projectListingDraft(null);
    assert.equal(draft.fields.titre, AI_MISSING_INFO);
    assert.equal(draft.missing.length, LISTING_FIELDS.length);
  });

  it("la consigne interdit explicitement d'inventer", () => {
    const prompt = listingSystemPrompt();
    assert.match(prompt, /n'invente AUCUNE information/i);
    assert.match(prompt, /null/);
  });
});

describe("contraintes dures et recherche par similarité", () => {
  it("le budget et le stock s'appliquent MÊME aux résultats par similarité", () => {
    const filters = buildSearchFilters({ maxPrice: 20_000, inStockOnly: true });

    assert.equal(passesHardConstraints({ name: "Chaise", price: 25_000, stock: 5 }, filters), false);
    assert.equal(passesHardConstraints({ name: "Chaise", price: 15_000, stock: 0 }, filters), false);
    assert.equal(passesHardConstraints({ name: "Chaise", price: 15_000, stock: 2 }, filters), true);
  });

  it("la demande brute est préférée aux mots-clés pour l'index vectoriel", () => {
    assert.equal(
      buildVectorQuery({ query: "fauteuil bleu pour le salon", keywords: ["fauteuil", "bleu"] }),
      "fauteuil bleu pour le salon",
    );
    assert.equal(buildVectorQuery({ query: "   ", keywords: ["fauteuil", "bleu"] }), "fauteuil bleu");
    assert.equal(buildVectorQuery({ query: "", keywords: [] }), "");
  });

  it("la recherche vectorielle est DÉSACTIVÉE par défaut", () => {
    assert.equal(isVectorSearchEnabled({}), false);
    assert.equal(isVectorSearchEnabled({ IBX_AI_VECTOR_SEARCH: "0" }), false);
    assert.equal(isVectorSearchEnabled({ IBX_AI_VECTOR_SEARCH: "peut-être" }), false);
    assert.equal(isVectorSearchEnabled({ IBX_AI_VECTOR_SEARCH: "1" }), true);
    assert.equal(isVectorSearchEnabled({ IBX_AI_VECTOR_SEARCH: " true " }), true);
    assert.equal(isVectorSearchEnabled({ IBX_AI_VECTOR_SEARCH: "oui" }), true);
  });

  it("le vecteur envoyé à PostgreSQL est un littéral sûr", () => {
    assert.equal(toPgVectorLiteral([0.1, 0.2]), "[0.1,0.2]");
    assert.equal(toPgVectorLiteral([Number.NaN, Number.POSITIVE_INFINITY]), "[0,0]");
  });
});

describe("étiquette des visuels IA", () => {
  it("un visuel IA est signalé avec sa mention", () => {
    const media = mapProductMediaRow({
      id: "m1",
      product_id: "p1",
      media_type: "image",
      object_key: "products/p1/images/a.png",
      public_url: "https://cdn.example/x.png",
      mime_type: "image/png",
      size_bytes: 1234,
      position: 0,
      ai_generated: true,
      ai_disclosure: GENERATED_IMAGE_DISCLOSURE,
    });

    assert.equal(media.aiGenerated, true);
    assert.match(String(media.aiDisclosure), /générée par IA/i);
  });

  it("une photo réelle ne porte AUCUNE mention IA", () => {
    const media = mapProductMediaRow({
      id: "m2",
      product_id: "p1",
      media_type: "image",
      object_key: "products/p1/images/photo.jpg",
      mime_type: "image/jpeg",
      size_bytes: 10,
    });

    assert.equal(media.aiGenerated, false);
    assert.equal(media.aiDisclosure, null);
  });

  it("la mention obligatoire est explicite et non vide", () => {
    assert.match(GENERATED_IMAGE_DISCLOSURE, /générée par IA/i);
    assert.ok(GENERATED_IMAGE_DISCLOSURE.length >= 10);
  });
});

describe("retouche de photo produit : limites écrites dans la consigne", () => {
  it("le fond demandé est traduit en consigne explicite", () => {
    assert.match(enhancePrompt({ background: PHOTO_BACKGROUNDS.WHITE }), /Fond BLANC uni/);
    assert.match(enhancePrompt({ background: PHOTO_BACKGROUNDS.BLACK }), /Fond NOIR uni/);
    assert.match(
      enhancePrompt({ background: PHOTO_BACKGROUNDS.KEEP }),
      /Garde le fond d'origine/,
    );
  });

  it("la consigne INTERDIT de modifier le produit et d'inventer quoi que ce soit", () => {
    const prompt = enhancePrompt({ background: PHOTO_BACKGROUNDS.WHITE });

    assert.match(prompt, /INTERDIT : modifier le produit/);
    assert.match(prompt, /INTERDIT : inventer une partie du produit/);
    assert.match(prompt, /ajouter du texte, un logo/);
    // Ce qui est autorisé reste étroit : lumière, netteté, cadrage.
    assert.match(prompt, /Autorisé uniquement/);
  });

  it("la demande du vendeur est reprise, SANS lever les interdictions", () => {
    const prompt = enhancePrompt({
      background: PHOTO_BACKGROUNDS.BLACK,
      instructions: "  vue de trois quarts  ",
    });

    assert.match(prompt, /Demande du vendeur : vue de trois quarts/);

    // Les limites doivent apparaître AVANT la demande du vendeur : une demande ne
    // peut donc pas les remplacer.
    const interdit = prompt.indexOf("INTERDIT : modifier le produit");
    const demande = prompt.indexOf("Demande du vendeur");
    assert.ok(interdit >= 0 && interdit < demande);
  });

  it("un fond inconnu n'est jamais accepté par accident", () => {
    assert.equal(isPhotoBackground("white"), true);
    assert.equal(isPhotoBackground("none"), true);
    assert.equal(isPhotoBackground("transparent"), false);
    assert.equal(isPhotoBackground(null), false);
  });

  it("la mention d'une photo retouchée rappelle que le produit est inchangé", () => {
    assert.match(ENHANCED_IMAGE_DISCLOSURE, /retouchée par IA/i);
    assert.match(ENHANCED_IMAGE_DISCLOSURE, /inchangé/i);
  });
});


describe("fiche produit : une estimation est ANNONCÉE comme telle", () => {
  it("le prix barré et le poids estimés sont listés à part", () => {
    const draft = projectListingDraft({
      titre: "iPhone 13 128 Go rouge",
      prix: "150000",
      prixBarre: "200000",
      poidsKg: "0.174",
    });

    assert.equal(draft.fields.prix, "150000");
    assert.deepEqual(draft.estimations, ["prixBarre", "poidsKg"]);
  });

  it("une donnée du vendeur n'est jamais présentée comme une estimation", () => {
    const draft = projectListingDraft({ titre: "Casque", prix: "9000" });
    assert.deepEqual(draft.estimations, []);
  });

  it("la consigne sépare bien ce qui est interdit d'inventer de ce qui peut être estimé", () => {
    const prompt = listingSystemPrompt();
    assert.match(prompt, /ESTIMER/i);
    assert.match(prompt, /prixBarre/);
    assert.match(prompt, /poidsKg/);
    assert.match(prompt, /information non fournie/i);
  });
});

