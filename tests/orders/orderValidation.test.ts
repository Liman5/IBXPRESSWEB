/**
 * §20 et §33 – Validation serveur des commandes.
 *
 * Ce que ces tests garantissent :
 *  - aucun prix ni total fourni par le client n'est accepté ;
 *  - un identifiant de produit non‑UUID est refusé ;
 *  - les quantités sont des entiers positifs, plafonnés par article ;
 *  - les doublons de produit sont regroupés avant application du plafond ;
 *  - une adresse ou un moyen de paiement invalide est refusé.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  ORDER_LIMITS,
  validateOrderCreateInput,
} from "../../app/lib/orders/orderValidation";

const PRODUCT_A = "11111111-1111-4111-8111-111111111111";
const PRODUCT_B = "22222222-2222-4222-8222-222222222222";
const ADDRESS = "33333333-3333-4333-8333-333333333333";

test("un panier valide est normalisé (produits + quantités uniquement)", () => {
  const result = validateOrderCreateInput({
    items: [
      { productId: PRODUCT_A, quantity: 2 },
      { productId: PRODUCT_B, quantity: "3" },
    ],
    addressId: ADDRESS,
  });

  assert.equal(result.ok, true);
  assert.equal(result.value?.items.length, 2);
  assert.equal(result.value?.items[1].productId, PRODUCT_B);
  // La quantité textuelle est refusée : seuls les entiers sont acceptés.
  assert.equal(result.value?.items[1].quantity, 3);
});

test("aucun prix ni total envoyé par le client n'est repris dans la valeur validée", () => {
  const result = validateOrderCreateInput({
    items: [{ productId: PRODUCT_A, quantity: 1, unitPrice: 1, price: 1, lineTotal: 999 }],
    addressId: ADDRESS,
    totalAmount: 1,
    total: 1,
  });

  assert.equal(result.ok, true);
  const line = result.value?.items[0] as unknown as Record<string, unknown>;
  assert.equal(line.unitPrice, undefined);
  assert.equal(line.price, undefined);
  assert.equal(line.lineTotal, undefined);
  assert.equal((result.value as unknown as Record<string, unknown>).totalAmount, undefined);
});

test("le code promo est normalisé, un code mal formé est refusé", () => {
  const ok = validateOrderCreateInput({
    items: [{ productId: PRODUCT_A, quantity: 1 }],
    addressId: ADDRESS,
    promoCode: "  roger ",
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.value?.promoCode, "ROGER");

  // Aucun code fourni : aucune remise (jamais une valeur par défaut inventée).
  const without = validateOrderCreateInput({
    items: [{ productId: PRODUCT_A, quantity: 1 }],
    addressId: ADDRESS,
  });
  assert.equal(without.value?.promoCode, null);

  // Le format est vérifié AVANT toute requête ; la validité réelle l'est en base.
  const bad = validateOrderCreateInput({
    items: [{ productId: PRODUCT_A, quantity: 1 }],
    promoCode: "RO GER!",
  });
  assert.equal(bad.ok, false);
});

test("un panier vide ou illisible est refusé", () => {
  assert.equal(validateOrderCreateInput(null).ok, false);
  assert.equal(validateOrderCreateInput({}).ok, false);
  assert.equal(validateOrderCreateInput({ items: [] }).ok, false);
  assert.equal(validateOrderCreateInput({ items: "tout" }).ok, false);
});

test("un identifiant de produit invalide est refusé", () => {
  const result = validateOrderCreateInput({
    items: [{ productId: "produit-demo-1", quantity: 1 }],
  });

  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => message.includes("Identifiant de produit")));
});

test("une quantité nulle, négative, décimale ou absente est refusée", () => {
  assert.equal(validateOrderCreateInput({ items: [{ productId: PRODUCT_A, quantity: 0 }] }).ok, false);
  assert.equal(validateOrderCreateInput({ items: [{ productId: PRODUCT_A, quantity: -2 }] }).ok, false);
  assert.equal(validateOrderCreateInput({ items: [{ productId: PRODUCT_A, quantity: 1.5 }] }).ok, false);
  assert.equal(validateOrderCreateInput({ items: [{ productId: PRODUCT_A }] }).ok, false);
});

test("les doublons de produit sont regroupés avant le contrôle du plafond", () => {
  // 60 + 40 = 100 > plafond de 99 : le regroupement doit déclencher le refus.
  const result = validateOrderCreateInput({
    items: [
      { productId: PRODUCT_A, quantity: 60 },
      { productId: PRODUCT_A, quantity: 40 },
    ],
  });

  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => message.includes("Quantité maximale")));
});

test("le plafond de quantité par article est appliqué", () => {
  const allowed = validateOrderCreateInput({
    items: [{ productId: PRODUCT_A, quantity: ORDER_LIMITS.maxQuantityPerLine }],
    addressId: ADDRESS,
  });
  assert.equal(allowed.ok, true);

  const tooMuch = validateOrderCreateInput({
    items: [{ productId: PRODUCT_A, quantity: ORDER_LIMITS.maxQuantityPerLine + 1 }],
  });
  assert.equal(tooMuch.ok, false);
});

test("le nombre de lignes différentes est plafonné", () => {
  const items = Array.from({ length: ORDER_LIMITS.maxLines + 1 }, (_unused, index) => ({
    productId: `${String(index).padStart(8, "0")}-5555-4555-8555-555555555555`,
    quantity: 1,
  }));

  const result = validateOrderCreateInput({ items });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => message.includes("articles différents")));
});

test("une adresse et un moyen de paiement sont contrôlés", () => {
  const ok = validateOrderCreateInput({
    items: [{ productId: PRODUCT_A, quantity: 1 }],
    addressId: ADDRESS,
    paymentMethod: "cash_on_delivery",
    currency: "xof",
    note: "  Livrer avant 18h  ",
  });

  assert.equal(ok.ok, true);
  assert.equal(ok.value?.addressId, ADDRESS);
  assert.equal(ok.value?.paymentMethod, "cash_on_delivery");
  assert.equal(ok.value?.currency, "XOF");
  assert.equal(ok.value?.note, "Livrer avant 18h");

  assert.equal(
    validateOrderCreateInput({
      items: [{ productId: PRODUCT_A, quantity: 1 }],
      addressId: "pas-un-uuid",
    }).ok,
    false,
  );

  assert.equal(
    validateOrderCreateInput({
      items: [{ productId: PRODUCT_A, quantity: 1 }],
      paymentMethod: "bitcoin",
    }).ok,
    false,
  );

  assert.equal(
    validateOrderCreateInput({
      items: [{ productId: PRODUCT_A, quantity: 1 }],
      currency: "DOLLARS",
    }).ok,
    false,
  );
});

test("une commande SANS adresse de livraison est refusée", () => {
  // Sans adresse, la commande ne peut être ni expédiée ni livrée : on refuse
  // AVANT de la créer, plutôt que de bloquer le vendeur plus tard.
  const withoutAddress = validateOrderCreateInput({
    items: [{ productId: PRODUCT_A, quantity: 1 }],
  });

  assert.equal(withoutAddress.ok, false);
  assert.ok(withoutAddress.errors.some((message) => /Adresse de livraison requise/i.test(message)));

  assert.equal(
    validateOrderCreateInput({
      items: [{ productId: PRODUCT_A, quantity: 1 }],
      addressId: "   ",
    }).ok,
    false,
  );
});
