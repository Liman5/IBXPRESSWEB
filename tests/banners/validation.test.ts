/**
 * IBXpress – Régie publicitaire : validation d'une campagne.
 *
 * Ces règles empêchent qu'une campagne parte sans image, sans cible valide, ou
 * avec une durée qui dépasse ce que l'administration autorise.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  campaignWindow,
  validateBannerCampaignInput,
} from "../../app/lib/banners/validation";

const PLACEMENTS = [
  { code: "HOME_HERO", label: "Accueil — Bannière principale", width: 1200, height: 400 },
  { code: "SHOP_BANNER", label: "Boutique — Bandeau", width: 1000, height: 300 },
];

const PRODUCT_ID = "11111111-2222-3333-4444-555555555555";
const SHOP_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

const BASE = {
  placementCode: "HOME_HERO",
  days: 3,
  title: "iPhone 15 Pro",
  objective: "product",
  productId: PRODUCT_ID,
  ctaType: "buy_now",
  imageUrl: "https://cdn.example.com/final.jpg",
};

test("une campagne produit valide passe et devient dynamique", () => {
  const result = validateBannerCampaignInput(BASE, { placements: PLACEMENTS });

  assert.equal(result.ok, true);
  assert.equal(result.value!.placementCode, "HOME_HERO");
  assert.equal(result.value!.days, 3);
  assert.equal(result.value!.ctaType, "buy_now");
  assert.equal(result.value!.isDynamic, true, "une campagne produit suit le prix du produit");
  assert.equal(new Date(result.value!.endsAt) > new Date(result.value!.startsAt), true);
});

test("l'image est obligatoire", () => {
  const result = validateBannerCampaignInput({ ...BASE, imageUrl: "" }, { placements: PLACEMENTS });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /image/i);
});

test("un emplacement inconnu est refusé", () => {
  const result = validateBannerCampaignInput(
    { ...BASE, placementCode: "NOPE" },
    { placements: PLACEMENTS },
  );
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /emplacement/i);
});

test("une campagne « adresse libre » exige une URL complète", () => {
  const bad = validateBannerCampaignInput(
    { ...BASE, objective: "url", productId: null, targetUrl: "mon-site.com" },
    { placements: PLACEMENTS },
  );
  assert.equal(bad.ok, false);
  assert.match(bad.errors.join(" "), /adresse complète/i);

  const good = validateBannerCampaignInput(
    { ...BASE, objective: "url", productId: null, targetUrl: "https://ibxpress.example/shop" },
    { placements: PLACEMENTS },
  );
  assert.equal(good.ok, true);
  assert.equal(good.value!.targetUrl, "https://ibxpress.example/shop");
});

test("une campagne boutique exige une boutique", () => {
  const result = validateBannerCampaignInput(
    { ...BASE, objective: "shop", productId: null, shopId: SHOP_ID },
    { placements: PLACEMENTS },
  );
  assert.equal(result.ok, true);
  assert.equal(result.value!.shopId, SHOP_ID);
  assert.equal(result.value!.isDynamic, false);

  const missing = validateBannerCampaignInput(
    { ...BASE, objective: "shop", productId: null },
    { placements: PLACEMENTS },
  );
  assert.equal(missing.ok, false);
});

test("la durée est bornée par le réglage de l'administration", () => {
  const result = validateBannerCampaignInput(
    { ...BASE, days: 30 },
    { placements: PLACEMENTS, settings: { max_days: 7 } },
  );
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /maximum est de 7 jours/);
});

test("un titre trop court est refusé", () => {
  const result = validateBannerCampaignInput({ ...BASE, title: "ok" }, { placements: PLACEMENTS });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /titre/i);
});

test("la fenêtre de diffusion couvre exactement le nombre de jours achetés", () => {
  const start = new Date("2030-01-01T00:00:00.000Z");
  const window = campaignWindow(start, 3, new Date("2029-01-01T00:00:00.000Z"));

  const diff = new Date(window.endsAt).getTime() - new Date(window.startsAt).getTime();
  assert.equal(diff, 3 * 24 * 3600 * 1000);
  assert.equal(window.days, 3);
});

test("un début dans le passé est ramené à maintenant (aucun jour offert)", () => {
  const now = new Date("2030-06-10T12:00:00.000Z");
  const window = campaignWindow(new Date("2029-01-01T00:00:00.000Z"), 1, now);

  assert.equal(window.startsAt, now.toISOString());
  assert.equal(
    new Date(window.endsAt).getTime() - now.getTime(),
    24 * 3600 * 1000,
  );
});

test("la programmation à l'avance est refusée quand l'administration la coupe", () => {
  const later = new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString();
  const result = validateBannerCampaignInput(
    { ...BASE, startsAt: later },
    { placements: PLACEMENTS, settings: { allow_future_booking: false } },
  );

  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /désactivée/i);
});
