/**
 * IBXpress – « Commandes à régler » et expédition : les deux règles CASSENT la
 * même chose si elles sont fausses — la confiance dans l'argent.
 *
 * Ce qui s'est réellement produit avant ces tests :
 *   * un client voyait dans son portefeuille des montants qu'il ne reconnaissait
 *     pas (commandes en paiement à la livraison, déjà encaissées, ou annulées) ;
 *   * un vendeur pouvait expédier — et LIVRER — une commande jamais payée.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { paymentAllowsDelivery } from "../../app/lib/delivery/missionService";
import { isSettleableOrder } from "../../app/lib/wallet/rules";

/* ─────────────── « Commandes à régler » : ce qui est payable par solde ─────────────── */

test("une commande non réglée est proposée au paiement", () => {
  assert.equal(isSettleableOrder({ paymentStatus: "unpaid", status: "pending" }), true);
  assert.equal(isSettleableOrder({ paymentStatus: "pending", status: "confirmed" }), true);
});

test("une commande en PAIEMENT À LA LIVRAISON n'est jamais une dette en ligne", () => {
  // Le livreur encaisse les frais de livraison à la remise : rien à débiter ici.
  assert.equal(
    isSettleableOrder({
      paymentStatus: "cod_pending",
      status: "pending",
      paymentMethod: "cash_on_delivery",
    }),
    false,
  );
  assert.equal(
    isSettleableOrder({
      paymentStatus: "cod_collected",
      status: "delivered",
      paymentMethod: "cash_on_delivery",
    }),
    false,
  );
});

test("une commande déjà réglée ou annulée est écartée", () => {
  assert.equal(isSettleableOrder({ paymentStatus: "paid", status: "delivered" }), false);
  assert.equal(isSettleableOrder({ paymentStatus: "unpaid", status: "cancelled" }), false);
  assert.equal(
    isSettleableOrder({ paymentStatus: "unpaid", status: "CANCELLED" }),
    false,
    "la casse ne doit pas contourner la règle",
  );
});

test("un état de paiement inconnu n'est pas présenté comme une dette", () => {
  assert.equal(isSettleableOrder({ status: "pending" }), false);
  assert.equal(isSettleableOrder({ paymentStatus: "  ", status: "pending" }), false);
});

/* ─────────────── Expédition : pas de livraison sans paiement ─────────────── */

test("on n'expédie pas une commande jamais réglée", () => {
  assert.equal(paymentAllowsDelivery("unpaid"), false);
  assert.equal(paymentAllowsDelivery("pending"), false);
  assert.equal(paymentAllowsDelivery("UNPAID"), false, "la casse ne contourne pas la garde");
});

test("une commande réglée ou en paiement à la livraison est expédiable", () => {
  assert.equal(paymentAllowsDelivery("paid"), true);
  assert.equal(paymentAllowsDelivery("cod_pending"), true);
  assert.equal(paymentAllowsDelivery("cod_collected"), true);
  assert.equal(paymentAllowsDelivery("cod_incident"), true);
});

test("une base non migrée ne bloque pas l'exploitation", () => {
  // Colonne absente : on ne paralyse pas la livraison, la garde reprend dès que
  // l'état est renseigné (le défaut SQL est 'unpaid').
  assert.equal(paymentAllowsDelivery(null), true);
  assert.equal(paymentAllowsDelivery(undefined), true);
  assert.equal(paymentAllowsDelivery(""), true);
});
