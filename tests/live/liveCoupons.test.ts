import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  computeRemaining,
  normalizeLiveCouponCode,
  validateLiveCouponInput,
} from "../../app/lib/live/coupons";

describe("normalizeLiveCouponCode", () => {
  it("met en majuscules et retire les caractères non alphanumériques", () => {
    assert.equal(normalizeLiveCouponCode(" live-10 "), "LIVE10");
    assert.equal(normalizeLiveCouponCode("promo_2026"), "PROMO2026");
  });

  it("borne la longueur à 16 caractères", () => {
    assert.equal(normalizeLiveCouponCode("ABCDEFGHIJKLMNOPQRSTUV").length, 16);
  });

  it("accepte une valeur absente sans planter", () => {
    assert.equal(normalizeLiveCouponCode(undefined), "");
    assert.equal(normalizeLiveCouponCode(null), "");
  });
});

describe("validateLiveCouponInput", () => {
  it("accepte un coupon valide", () => {
    assert.equal(
      validateLiveCouponInput({ code: "SUPER", discount: 10, maxUses: 20, minOrder: 0 }),
      null,
    );
  });

  it("refuse un code trop court", () => {
    assert.match(String(validateLiveCouponInput({ code: "AB", discount: 10 })), /4 à 16/);
  });

  it("refuse les caractères ambigus (I, O, 0, 1)", () => {
    for (const code of ["LIVE10", "PROMO2026", "COD0", "INFO"]) {
      assert.notEqual(
        validateLiveCouponInput({ code, discount: 10 }),
        null,
        `le code ${code} devrait être refusé`,
      );
    }
  });

  it("borne la remise entre 1 % et 70 %", () => {
    assert.notEqual(validateLiveCouponInput({ code: "SUPER", discount: 0 }), null);
    assert.notEqual(validateLiveCouponInput({ code: "SUPER", discount: 71 }), null);
    assert.equal(validateLiveCouponInput({ code: "SUPER", discount: 70 }), null);
    assert.equal(validateLiveCouponInput({ code: "SUPER", discount: 1 }), null);
  });

  it("refuse une remise non entière", () => {
    assert.notEqual(validateLiveCouponInput({ code: "SUPER", discount: 12.5 }), null);
  });

  it("refuse un plafond d'utilisations nul ou négatif", () => {
    assert.notEqual(validateLiveCouponInput({ code: "SUPER", discount: 10, maxUses: 0 }), null);
    assert.notEqual(validateLiveCouponInput({ code: "SUPER", discount: 10, maxUses: -3 }), null);
  });

  it("autorise un plafond vide (illimité)", () => {
    assert.equal(validateLiveCouponInput({ code: "SUPER", discount: 10, maxUses: "" }), null);
    assert.equal(validateLiveCouponInput({ code: "SUPER", discount: 10, maxUses: null }), null);
  });

  it("refuse un panier minimum négatif", () => {
    assert.notEqual(validateLiveCouponInput({ code: "SUPER", discount: 10, minOrder: -1 }), null);
  });
});

describe("computeRemaining", () => {
  it("renvoie null quand le plafond est illimité", () => {
    assert.equal(computeRemaining(null, 50), null);
  });

  it("décompte les utilisations sans passer sous zéro", () => {
    assert.equal(computeRemaining(20, 0), 20);
    assert.equal(computeRemaining(20, 19), 1);
    assert.equal(computeRemaining(20, 20), 0);
    assert.equal(computeRemaining(20, 25), 0);
  });
});
