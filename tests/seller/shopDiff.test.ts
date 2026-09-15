/**
 * §9 – Boutique vendeur : n'envoyer que les champs modifiés.
 *
 * Vérifie la correction du bug « la bannière disparaît » : envoyer toute la charge
 * utile écrasait la base avec `null` dès que l'état local était encore vide.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { diffShopPayload, shopToPayload } from "../../app/lib/seller/shopClient";

const SHOP = {
  banner: "https://cdn.ibxpress.com/shops/s1/banners/a.jpg",
  logo: "",
  tagline: "Bienvenue dans ma boutique",
  theme: "orange",
  tiktokUrl: "",
  isLive: false,
  location: "",
  locationUrl: "",
  shopPhotos: ["https://cdn.ibxpress.com/shops/s1/gallery/a.jpg"],
  payments: { moov: true },
  responseTime: "",
  country: "",
  featured: [],
  collections: [],
};

const DELIVERY = { minDays: 1, maxDays: 5, zones: "Togo", freeAbove: "" };

function payload(shop: Record<string, unknown>) {
  return shopToPayload({ shop, settings: { countryCode: "TG" }, delivery: DELIVERY });
}

test("aucun champ n'est envoyé quand rien n'a changé", () => {
  const reference = payload(SHOP);
  const changes = diffShopPayload(payload(SHOP), reference);

  assert.deepEqual(changes, {});
});

test("§9 – une bannière locale vide n'écrase plus la bannière enregistrée", () => {
  // La vitrine n'a pas encore été relue depuis le serveur (référence absente) :
  // l'état local est incomplet, on ne transmet donc aucune valeur média vide.
  const localShop = { ...SHOP, banner: "", logo: "", shopPhotos: [], theme: "blue" };
  const changes = diffShopPayload(payload(localShop), null);

  assert.equal("bannerUrl" in changes, false);
  assert.equal("logoUrl" in changes, false);
  assert.equal("shopPhotos" in changes, false);
  assert.equal(changes.theme, "blue");
});

test("§9 – la vitrine relue : seul le champ modifié est envoyé", () => {
  const reference = payload(SHOP);
  const changes = diffShopPayload(payload({ ...SHOP, theme: "blue" }), reference);

  assert.deepEqual(changes, { theme: "blue" });
});

test("§9 – vider la bannière après relecture est bien transmis (action volontaire)", () => {
  const reference = payload(SHOP);
  const cleared = diffShopPayload(payload({ ...SHOP, banner: "" }), reference);

  assert.deepEqual(cleared, { bannerUrl: null });
});
