/**
 * Codes promo : règles PARTAGÉES entre l'aperçu du panier (API) et la commande
 * (fonction SQL `public.create_order`, migration 47).
 *
 * Ce que ces tests garantissent :
 *  - la remise est un POURCENTAGE lu en base, jamais un montant du client ;
 *  - un coupon inexistant, expiré ou sous le montant minimum est refusé ;
 *  - un code qui ne concerne aucun article du panier est refusé ;
 *  - seules les promotions de type « coupon » sont exploitables.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  PROMO_REJECTION_REASONS,
  evaluatePromoCoupon,
  isValidPromoCodeFormat,
  mapPromoCouponRow,
  normalizePromoCode,
  type PromoCoupon,
} from "../../app/lib/promos/promoService";

const PROMO: PromoCoupon = {
  id: "p1",
  sellerId: "s1",
  code: "ROGER",
  label: "promo cash",
  discountPercent: 10,
  minOrder: 10,
  productIds: [],
  endDate: null,
};

test("un code est normalisé (majuscules, sans espaces)", () => {
  assert.equal(normalizePromoCode("  roger "), "ROGER");
  assert.equal(normalizePromoCode("ibx-10"), "IBX-10");
  assert.equal(normalizePromoCode(""), null);
  assert.equal(normalizePromoCode(undefined), null);

  assert.equal(isValidPromoCodeFormat("ROGER"), true);
  assert.equal(isValidPromoCodeFormat("A"), false); // trop court
  assert.equal(isValidPromoCodeFormat("RO GER"), false); // espace
  assert.equal(isValidPromoCodeFormat("RO$GER"), false); // caractère interdit
});

test("seule une promotion de type « coupon » est exploitable", () => {
  assert.equal(mapPromoCouponRow({ promo_type: "flash", code: "X1" }), null);
  assert.equal(mapPromoCouponRow({ promo_type: "coupon", code: null }), null);

  const coupon = mapPromoCouponRow({
    id: "p1",
    seller_id: "s1",
    promo_type: "coupon",
    code: "roger",
    label: "promo cash",
    discount: 10,
    min_order: 10,
    product_ids: ["prod-1"],
    end_date: "2026-12-31",
  });

  assert.equal(coupon?.code, "ROGER");
  assert.deepEqual(coupon?.productIds, ["prod-1"]);
  assert.equal(coupon?.discountPercent, 10);
  assert.equal(coupon?.minOrder, 10);
});

test("la remise est un pourcentage réel du sous-total éligible", () => {
  const result = evaluatePromoCoupon({ promo: PROMO, eligibleSubtotal: 959 });
  assert.equal(result.ok, true);
  assert.equal(result.ok ? result.discountAmount : null, 95.9);
});

test("un coupon inconnu, expiré ou sous le minimum est refusé avec un motif", () => {
  const unknown = evaluatePromoCoupon({ promo: null, eligibleSubtotal: 959 });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.ok ? null : unknown.reason, PROMO_REJECTION_REASONS.CODE_INVALID);

  const expired = evaluatePromoCoupon({
    promo: { ...PROMO, endDate: "2026-09-16" },
    eligibleSubtotal: 959,
    today: "2026-09-25",
  });
  assert.equal(expired.ok ? null : expired.reason, PROMO_REJECTION_REASONS.CODE_EXPIRED);

  const tooSmall = evaluatePromoCoupon({ promo: PROMO, eligibleSubtotal: 5 });
  assert.equal(
    tooSmall.ok ? null : tooSmall.reason,
    PROMO_REJECTION_REASONS.MIN_ORDER_NOT_REACHED,
  );

  // Aucun article du vendeur concerné : le code ne s'applique à rien.
  const noItem = evaluatePromoCoupon({ promo: PROMO, eligibleSubtotal: 0 });
  assert.equal(noItem.ok ? null : noItem.reason, PROMO_REJECTION_REASONS.CODE_INVALID);
});
