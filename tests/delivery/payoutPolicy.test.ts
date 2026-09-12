/**
 * IBXpress – Livraison : rémunération du livreur (§21).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DELIVERY_CONFIG } from "../../app/lib/delivery/config";
import {
  PAYOUT_STATUS,
  canMarkPaid,
  canReleaseEarning,
  canWithhold,
  explainPayoutState,
  payoutReleaseAt,
  summarizeEarnings,
  type PayoutLike,
} from "../../app/lib/delivery/payoutPolicy";

const NOW = new Date("2026-03-01T12:00:00.000Z");
const HOLD = DELIVERY_CONFIG.payout.holdHours;

function deliveredAgo(hours: number): string {
  return new Date(NOW.getTime() - hours * 60 * 60 * 1000).toISOString();
}

function payout(overrides: Partial<PayoutLike> = {}): PayoutLike {
  return {
    status: PAYOUT_STATUS.PENDING,
    amount: 3000,
    currency: "XOF",
    eligibleAt: deliveredAgo(1),
    availableAt: null,
    paidAt: null,
    withheldReason: null,
    ...overrides,
  };
}

describe("éligibilité et disponibilité (§21)", () => {
  it("la rémunération n'est jamais disponible avant la livraison", () => {
    const decision = canReleaseEarning({
      status: PAYOUT_STATUS.PENDING,
      deliveredAt: null,
      now: NOW,
    });
    assert.equal(decision.allowed, false);
    assert.match(decision.reason ?? "", /livraison/i);
  });

  it("le délai de sécurité est respecté", () => {
    const decision = canReleaseEarning({
      status: PAYOUT_STATUS.PENDING,
      deliveredAt: deliveredAgo(HOLD - 1),
      now: NOW,
    });
    assert.equal(decision.allowed, false);
    assert.ok(decision.availableAt);
    assert.equal(
      payoutReleaseAt(deliveredAgo(HOLD - 1), HOLD)?.toISOString(),
      decision.availableAt,
    );
  });

  it("la disponibilité est acquise après le délai", () => {
    assert.equal(
      canReleaseEarning({
        status: PAYOUT_STATUS.PENDING,
        deliveredAt: deliveredAgo(HOLD + 1),
        now: NOW,
      }).allowed,
      true,
    );
  });

  it("une dérogation administrative exige un motif écrit", () => {
    const withoutNote = canReleaseEarning({
      status: PAYOUT_STATUS.PENDING,
      deliveredAt: deliveredAgo(1),
      now: NOW,
      force: true,
      note: null,
    });
    assert.equal(withoutNote.allowed, false);

    const withNote = canReleaseEarning({
      status: PAYOUT_STATUS.PENDING,
      deliveredAt: deliveredAgo(1),
      now: NOW,
      force: true,
      note: "Vérification manuelle du support",
    });
    assert.equal(withNote.allowed, true);
  });

  it("une rémunération retenue ne peut pas être libérée sans traitement", () => {
    const decision = canReleaseEarning({
      status: PAYOUT_STATUS.WITHHELD,
      deliveredAt: deliveredAgo(HOLD * 10),
      now: NOW,
    });
    assert.equal(decision.allowed, false);
    assert.match(decision.reason ?? "", /retenue/i);
  });

  it("une rémunération retenue ne peut pas être libérée sans traitement", () => {
  });

  it("la référence du prestataire est obligatoire (aucun versement simulé)", () => {
    assert.equal(
      canMarkPaid({ status: PAYOUT_STATUS.AVAILABLE, provider: "momo", reference: "" }).allowed,
      false,
    );
    assert.equal(
      canMarkPaid({ status: PAYOUT_STATUS.AVAILABLE, provider: "", reference: "TX1" }).allowed,
      false,
    );
  });

  it("un versement complet est accepté", () => {
    assert.equal(
      canMarkPaid({ status: PAYOUT_STATUS.AVAILABLE, provider: "momo", reference: "TX-1" }).allowed,
      true,
    );
  });
});

describe("retenue (§21, §24)", () => {
  it("une retenue exige un motif et n'est jamais automatique", () => {
    assert.equal(canWithhold({ status: PAYOUT_STATUS.PENDING, reason: "" }).allowed, false);
    assert.equal(
      canWithhold({ status: PAYOUT_STATUS.PENDING, reason: "Colis endommagé — enquête" }).allowed,
      true,
    );
  });

  it("une rémunération versée ne peut plus être retenue", () => {
    assert.equal(canWithhold({ status: PAYOUT_STATUS.PAID, reason: "Enquête" }).allowed, false);
  });
});

describe("affichage au livreur", () => {
  it("n'annonce jamais un paiement immédiat", () => {
    const text = explainPayoutState(payout({ eligibleAt: deliveredAgo(1) }), NOW);
    assert.match(text, /Disponible à partir du|bientôt disponible/);
  });

  it("une rémunération disponible dépend du prestataire, sans promesse", () => {
    const text = explainPayoutState(
      payout({ status: PAYOUT_STATUS.AVAILABLE, availableAt: deliveredAgo(1) }),
      NOW,
    );
    assert.match(text, /prestataire/i);
  });

  it("une retenue expose son motif au livreur", () => {
    const text = explainPayoutState(
      payout({ status: PAYOUT_STATUS.WITHHELD, withheldReason: "Enquête incident" }),
      NOW,
    );
    assert.match(text, /Enquête incident/);
  });

  it("les cumuls séparent attente, disponibilité, versement et retenue", () => {
    const summary = summarizeEarnings([
      payout({ status: PAYOUT_STATUS.PENDING, amount: 1000 }),
      payout({ status: PAYOUT_STATUS.AVAILABLE, amount: 2000 }),
      payout({ status: PAYOUT_STATUS.PAID, amount: 4000 }),
      payout({ status: PAYOUT_STATUS.WITHHELD, amount: 500 }),
    ]);
    assert.deepEqual(summary, {
      pending: 1000,
      available: 2000,
      paid: 4000,
      withheld: 500,
      currency: "XOF",
    });
  });
});

describe("versement réel (§21)", () => {
  it("seule une rémunération disponible peut être marquée versée", () => {
    assert.equal(
      canMarkPaid({ status: PAYOUT_STATUS.PENDING, provider: "momo", reference: "TX1" }).allowed,
      false,
    );
    assert.equal(
      canMarkPaid({ status: PAYOUT_STATUS.WITHHELD, provider: "momo", reference: "TX1" }).allowed,
      false,
    );
  });

  it("la référence du prestataire est obligatoire (aucun versement simulé)", () => {
    assert.equal(
      canMarkPaid({ status: PAYOUT_STATUS.AVAILABLE, provider: "momo", reference: "" }).allowed,
      false,
    );
    assert.equal(
      canMarkPaid({ status: PAYOUT_STATUS.AVAILABLE, provider: "", reference: "TX1" }).allowed,
      false,
    );
  });

  it("un versement complet est accepté", () => {
    assert.equal(
      canMarkPaid({ status: PAYOUT_STATUS.AVAILABLE, provider: "momo", reference: "TX-1" }).allowed,
      true,
    );
  });
});

describe("retenue (§21, §24)", () => {
  it("une retenue exige un motif et n'est jamais automatique", () => {
    assert.equal(canWithhold({ status: PAYOUT_STATUS.PENDING, reason: "" }).allowed, false);
    assert.equal(
      canWithhold({ status: PAYOUT_STATUS.PENDING, reason: "Colis endommagé — enquête" }).allowed,
      true,
    );
  });

  it("une rémunération versée ne peut plus être retenue", () => {
    assert.equal(canWithhold({ status: PAYOUT_STATUS.PAID, reason: "Enquête" }).allowed, false);
  });
});

describe("affichage au livreur", () => {
  it("n'annonce jamais un paiement immédiat", () => {
    const text = explainPayoutState(payout({ eligibleAt: deliveredAgo(1) }), NOW);
    assert.match(text, /Disponible à partir du|bientôt disponible/);
  });

  it("une rémunération disponible dépend du prestataire, sans promesse", () => {
    const text = explainPayoutState(
      payout({ status: PAYOUT_STATUS.AVAILABLE, availableAt: deliveredAgo(1) }),
      NOW,
    );
    assert.match(text, /prestataire/i);
  });

  it("une retenue expose son motif au livreur", () => {
    const text = explainPayoutState(
      payout({ status: PAYOUT_STATUS.WITHHELD, withheldReason: "Enquête incident" }),
      NOW,
    );
    assert.match(text, /Enquête incident/);
  });
});

