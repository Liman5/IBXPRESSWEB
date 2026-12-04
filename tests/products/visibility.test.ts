/**
 * Visibilité publique d'un produit : règles UNIQUES (web + mobile).
 *
 * Un produit n'est public que s'il a une image, un vendeur approuvé/non banni et
 * du stock. Ces tests verrouillent les cas signalés : produit sans image,
 * vendeur désapprouvé / banni, rupture, variantes sans stock défini (cas
 * « Motorola »), stock ventilé par variante.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  blockerLabels,
  filterPublicProducts,
  isPublicProduct,
  productHasImage,
  productTotalStock,
  publicationBlockers,
  sellerIsPublic,
} from "../../app/lib/products/visibility.js";

const approvedSeller = { applicationStatus: "approved", isBanned: false };
const rejectedSeller = { applicationStatus: "rejected", isBanned: false };
const bannedSeller = { applicationStatus: "approved", isBanned: true };

const productWithImage = { id: "p1", images: ["https://cdn/x.jpg"], stock: 10 };

test("Vendeur : approuvé = public, refusé ou banni = non public", () => {
  assert.equal(sellerIsPublic(approvedSeller), true);
  assert.equal(sellerIsPublic(rejectedSeller), false);
  assert.equal(sellerIsPublic(bannedSeller), false);
  assert.equal(sellerIsPublic({ applicationStatus: "pending" }), false);
});

test("Vendeur : statut inconnu (vitrine de démonstration) non bloquant", () => {
  assert.equal(sellerIsPublic(null), true);
  assert.equal(sellerIsPublic({}), true);
});

test("Produit sans image : jamais public, même avec du stock", () => {
  const noImage = { id: "p2", images: [], image: "", imageUrl: null, stock: 42 };
  assert.equal(productHasImage(noImage), false);
  assert.equal(isPublicProduct(noImage, approvedSeller), false);
  assert.deepEqual(publicationBlockers(noImage, approvedSeller), ["image"]);
});

test("Produit avec une seule image historique (`image_url`) : public", () => {
  const legacy = { id: "p3", images: [], imageUrl: "https://cdn/y.jpg", stock: 3 };
  assert.equal(productHasImage(legacy), true);
  assert.equal(isPublicProduct(legacy, approvedSeller), true);
});

test("Rupture : produit à 0 sans variante = non public", () => {
  const outOfStock = { ...productWithImage, stock: 0 };
  assert.equal(productTotalStock(outOfStock), 0);
  assert.equal(isPublicProduct(outOfStock, approvedSeller), false);
  assert.deepEqual(publicationBlockers(outOfStock, approvedSeller), ["stock"]);
});

test("Variantes sans stock défini : le stock produit fait foi (cas Motorola)", () => {
  const product = {
    ...productWithImage,
    stock: 30,
    variants: [
      { id: "v1", stock: 0, isActive: true },
      { id: "v2", stock: 0, isActive: true },
    ],
  };
  assert.equal(productTotalStock(product), 30);
  assert.equal(isPublicProduct(product, approvedSeller), true);
});

test("Stock ventilé par variante : la somme des variantes actives fait foi", () => {
  const product = {
    ...productWithImage,
    stock: 999, // valeur produit ignorée : le vendeur ventile
    variants: [
      { id: "v1", stock: 4, isActive: true },
      { id: "v2", stock: 0, isActive: true },
    ],
  };
  assert.equal(productTotalStock(product), 4);
  assert.equal(isPublicProduct(product, approvedSeller), true);
});

test("Variantes inactives ignorées ; produit global > 0 reste public", () => {
  const product = {
    ...productWithImage,
    stock: 12,
    variants: [
      { id: "v1", stock: 0, isActive: true },
      { id: "v2", stock: 0, isActive: true },
      { id: "v3", stock: 0, isActive: false },
    ],
  };
  // Aucune variante active ne porte de stock : on retombe sur le stock produit.
  assert.equal(productTotalStock(product), 12);
  assert.equal(isPublicProduct(product, approvedSeller), true);
});

test("Vendeur non public : le motif est explicite et le produit filtré", () => {
  const product = { ...productWithImage, sellerId: "s1" };
  assert.deepEqual(publicationBlockers(product, rejectedSeller), ["seller"]);
  assert.equal(isPublicProduct(product, rejectedSeller), false);

  const filtered = filterPublicProducts(
    [product, { ...productWithImage, id: "p2", sellerId: "s2" }],
    (sellerId) => (sellerId === "s1" ? rejectedSeller : approvedSeller),
  );
  assert.deepEqual(
    filtered.map((item) => item.id),
    ["p2"],
  );
});

test("Libellés des motifs : lisibles côté vendeur", () => {
  assert.deepEqual(blockerLabels(["seller", "image", "stock"]), [
    "Vendeur non approuvé",
    "Aucune image",
    "Rupture de stock",
  ]);
});

/*
 * RÉGRESSION (bug constaté sur mobile) : le catalogue mobile initialise
 * `totalStock: 0` avant de le recalculer. `totalStock ?? stock` ne retombait donc
 * jamais sur `stock` (0 n'est pas « null ») et TOUS les produits sans variante
 * étaient déclarés en rupture : un seul produit restait visible.
 */
test("Régression mobile : `totalStock` à 0 ne doit pas masquer un produit en stock", () => {
  const product = {
    id: "p9",
    images: ["https://cdn/z.jpg"],
    stock: 11,
    totalStock: 0, // valeur provisoire du catalogue avant recalcul
    variants: [],
  };
  assert.equal(productTotalStock(product), 11);
  assert.equal(isPublicProduct(product, approvedSeller), true);

  // Un vrai zéro reste un vrai zéro.
  assert.equal(productTotalStock({ ...product, stock: 0 }), 0);
  assert.equal(isPublicProduct({ ...product, stock: 0 }, approvedSeller), false);
});

test("Le stock des variantes prime toujours sur `totalStock` et sur `stock`", () => {
  const product = {
    id: "p10",
    images: ["https://cdn/z.jpg"],
    stock: 999, // ignoré : le vendeur ventile
    totalStock: 0,
    variants: [
      { id: "v1", stock: 3, isActive: true },
      { id: "v2", stock: 0, isActive: true },
    ],
  };
  assert.equal(productTotalStock(product), 3);
  assert.equal(isPublicProduct(product, approvedSeller), true);
});
