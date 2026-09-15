/**
 * IBXpress – Tests des bandeaux dynamiques.
 *
 * Vérifie les règles d'activation automatique, la personnalisation par le
 * vendeur, le ciblage par produit et la limite d'affichage. Aucun accès réseau.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { BADGE_PRESETS, LOW_STOCK_THRESHOLD } from "../../app/lib/badges/catalog";
import { MAX_BADGES, normalizeBadgeSetting, resolveProductBadges } from "../../app/lib/badges/resolve";

const NOW = new Date("2026-05-20T12:00:00.000Z");
const UUID_A = "aaaaaaaa-1111-4111-8111-111111111111";
const UUID_B = "bbbbbbbb-2222-4222-8222-222222222222";

describe("resolveProductBadges – activation automatique", () => {
  it("affiche « Vente flash » dès qu'une promotion est active", () => {
    const badges = resolveProductBadges({
      product: { id: UUID_A, stock: 20 },
      promo: { discount: 20 },
      now: NOW,
    });

    const flash = badges.find((badge) => badge.presetId === "flash_sale");
    assert.ok(flash);
    assert.equal(flash.text, "Vente flash -20%");
    assert.equal(flash.automatic, true);
  });

  it("affiche « Livraison offerte » sur un produit en livraison gratuite", () => {
    const badges = resolveProductBadges({
      product: { id: UUID_A, stock: 20, freeShipping: true },
      now: NOW,
    });

    assert.ok(badges.some((badge) => badge.presetId === "free_delivery"));
  });

  it("affiche « Plus que N » seulement si le stock est faible et non nul", () => {
    const low = resolveProductBadges({
      product: { id: UUID_A, stock: LOW_STOCK_THRESHOLD },
      now: NOW,
    });
    const lowBadge = low.find((badge) => badge.presetId === "low_stock");
    assert.ok(lowBadge);
    assert.equal(lowBadge.text, `Plus que ${LOW_STOCK_THRESHOLD}`);

    // Stock épuisé : ce n'est plus « plus que N », c'est une rupture.
    const empty = resolveProductBadges({ product: { id: UUID_A, stock: 0 }, now: NOW });
    assert.equal(empty.some((badge) => badge.presetId === "low_stock"), false);
  });

  it("affiche « Nouveau » uniquement pour un produit récent", () => {
    const recent = resolveProductBadges({
      product: { id: UUID_A, stock: 10, createdAt: "2026-05-15T00:00:00.000Z" },
      now: NOW,
    });
    assert.ok(recent.some((badge) => badge.presetId === "new_arrival"));

    const old = resolveProductBadges({
      product: { id: UUID_A, stock: 10, createdAt: "2024-01-01T00:00:00.000Z" },
      now: NOW,
    });
    assert.equal(old.some((badge) => badge.presetId === "new_arrival"), false);
  });

  it("n'affiche jamais « Offre limitée » sans date de fin de promotion", () => {
    const withoutEnd = resolveProductBadges({
      product: { id: UUID_A, stock: 10 },
      promo: { discount: 10 },
      now: NOW,
    });
    assert.equal(withoutEnd.some((badge) => badge.presetId === "limited_time"), false);

    const withEnd = resolveProductBadges({
      product: { id: UUID_A, stock: 10 },
      promo: { discount: 10, endDate: "2026-06-01" },
      now: NOW,
    });
    assert.ok(withEnd.some((badge) => badge.presetId === "limited_time"));
  });
});

describe("resolveProductBadges – choix du vendeur", () => {
  it("respecte un texte, un emoji et une animation personnalisés", () => {
    const badges = resolveProductBadges({
      product: { id: UUID_A, stock: 4 },
      settings: [
        {
          presetId: "low_stock",
          scope: "all",
          productId: null,
          customText: "Dernières pièces : {n}",
          emoji: "🚨",
          animation: "bounce",
          enabled: true,
        },
      ],
      now: NOW,
    });

    const badge = badges.find((item) => item.presetId === "low_stock");
    assert.ok(badge);
    assert.equal(badge.text, "Dernières pièces : 4");
    assert.equal(badge.emoji, "🚨");
    assert.equal(badge.animation, "bounce");
  });

  it("permet de retirer complètement l'emoji", () => {
    const badges = resolveProductBadges({
      product: { id: UUID_A, stock: 10, freeShipping: true },
      settings: [
        {
          presetId: "free_delivery",
          scope: "all",
          productId: null,
          customText: null,
          emoji: "",
          animation: null,
          enabled: true,
        },
      ],
      now: NOW,
    });

    const badge = badges.find((item) => item.presetId === "free_delivery");
    assert.ok(badge);
    assert.equal(badge.emoji, "");
  });

  it("désactive un bandeau automatique si le vendeur le refuse", () => {
    const badges = resolveProductBadges({
      product: { id: UUID_A, stock: 10, freeShipping: true },
      settings: [
        {
          presetId: "free_delivery",
          scope: "all",
          productId: null,
          customText: null,
          emoji: null,
          animation: null,
          enabled: false,
        },
      ],
      now: NOW,
    });

    assert.equal(badges.some((badge) => badge.presetId === "free_delivery"), false);
  });

  it("n'applique un bandeau ciblé qu'au produit concerné", () => {
    const settings = [
      {
        presetId: "top_pick",
        scope: "product" as const,
        productId: UUID_A,
        customText: null,
        emoji: null,
        animation: null,
        enabled: true,
      },
    ];

    const targeted = resolveProductBadges({ product: { id: UUID_A, stock: 5 }, settings, now: NOW });
    const other = resolveProductBadges({ product: { id: UUID_B, stock: 5 }, settings, now: NOW });

    assert.ok(targeted.some((badge) => badge.presetId === "top_pick"));
    assert.equal(other.some((badge) => badge.presetId === "top_pick"), false);
  });

  it("limite le nombre de bandeaux affichés", () => {
    const badges = resolveProductBadges({
      product: {
        id: UUID_A,
        stock: 2,
        freeShipping: true,
        createdAt: "2026-05-18T00:00:00.000Z",
      },
      promo: { discount: 30, endDate: "2026-06-01" },
      now: NOW,
    });

    assert.ok(badges.length <= MAX_BADGES);
    // Priorité respectée : la vente flash passe avant le stock faible.
    assert.equal(badges[0].presetId, "flash_sale");
  });
});

describe("normalizeBadgeSetting", () => {
  it("refuse un modèle inconnu", () => {
    assert.equal(normalizeBadgeSetting({ presetId: "mode_nuit" }), null);
  });

  it("ramène un ciblage sans produit vers « tous les produits »", () => {
    const setting = normalizeBadgeSetting({
      presetId: "top_pick",
      scope: "product",
      productId: null,
    });
    assert.ok(setting);
    assert.equal(setting.scope, "all");
    assert.equal(setting.productId, null);
  });

  it("tronque un texte trop long et ignore une animation inconnue", () => {
    const setting = normalizeBadgeSetting({
      presetId: "top_pick",
      customText: "x".repeat(120),
      animation: "disco",
    });

    assert.ok(setting);
    assert.equal(setting.customText?.length, 40);
    assert.equal(setting.animation, null);
  });

  it("expose tous les modèles avec une priorité unique", () => {
    const priorities = BADGE_PRESETS.map((preset) => preset.priority);
    assert.equal(new Set(priorities).size, priorities.length);
  });
});

