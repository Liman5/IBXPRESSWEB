/**
 * IBXpress – devises (§ devises) : le FCFA est la DEVISE DE RÉFÉRENCE.
 *
 * Ces règles protègent l'argent affiché : la base enregistre des montants en FCFA,
 * l'interface convertit pour l'affichage, et aucune devise inconnue ne doit
 * inventer un taux. Toute régression ici afficherait un prix faux à l'acheteur.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BASE_CURRENCY,
  CURRENCY_CODES,
  DEFAULT_CURRENCY,
  RATES,
  amountsMatch,
  applyCurrencyRates,
  convertPrice,
  formatPrice,
  isSupportedCurrency,
  normalizeCurrency,
} from "../../app/lib/currency";

test("la devise de référence et la devise par défaut sont le FCFA", () => {
  assert.equal(BASE_CURRENCY, "XOF");
  assert.equal(DEFAULT_CURRENCY, "XOF");
  assert.equal(RATES.XOF, 1); // 1 XOF vaut 1 XOF : la conversion part de là.
});

test("la conversion part du FCFA (1 USD = 623,16 XOF)", () => {
  assert.equal(Math.round(convertPrice(1, "USD", "XOF") * 100) / 100, 623.16);
  assert.equal(Math.round(convertPrice(623.16, "XOF", "USD") * 100) / 100, 1);
  // Parité fixe et officielle du franc CFA.
  assert.equal(RATES.EUR, 655.957);
});

test("aucun montant n'est converti deux fois et aucune devise n'est inventée", () => {
  assert.equal(convertPrice(12000, "XOF", "XOF"), 12000);
  // Code inconnu : le montant est traité comme du FCFA, jamais multiplié par un
  // taux supposé.
  assert.equal(convertPrice(5000, "ZZZ", "XOF"), 5000);
  assert.equal(normalizeCurrency("zzz"), "XOF");
  assert.equal(normalizeCurrency("xof"), "XOF");
  assert.equal(isSupportedCurrency("xof"), true);
  assert.equal(isSupportedCurrency("zzz"), false);
});

test("le FCFA s'affiche sans décimale et avec son symbole", () => {
  const label = formatPrice(12000, "XOF");
  assert.match(label, /12\s?000/);
  assert.match(label, /FCFA/);
  assert.ok(!label.includes(",00"), "le FCFA ne se coupe pas en centimes");
  // Devise absente ou inconnue : le montant reste lisible (jamais un nombre nu).
  assert.match(formatPrice(1500, undefined), /FCFA/);
});

/* ───────── Taux ajustés par l'administration (`currency_rates`, migration 64) ───────── */

test("un taux réglé par l'administration s'applique aux conversions", () => {
  const applied = applyCurrencyRates([
    { code: "USD", xofPerUnit: 700, label: "Dollar (test)", symbol: "$", decimals: 2, isActive: true },
  ]);

  assert.equal(applied, 1);
  assert.equal(RATES.USD, 700);
  assert.equal(convertPrice(1, "USD", "XOF"), 700);
  assert.match(formatPrice(700, "USD"), /\$/, "le symbole réglé est utilisé");

  // Restauration du taux de référence pour les autres tests.
  applyCurrencyRates([{ code: "USD", xofPerUnit: 623.16 }]);
  assert.equal(RATES.USD, 623.16);
});

test("le FCFA reste la base : son taux ne peut pas être modifié", () => {
  applyCurrencyRates([{ code: "XOF", xofPerUnit: 0.5 }]);
  assert.equal(RATES.XOF, 1, "le FCFA vaut toujours 1 FCFA");

  applyCurrencyRates([{ code: "XOF", xofPerUnit: 1 }]);
  assert.equal(RATES.XOF, 1);
});

test("un taux invalide est ignoré et ne corrompt aucun prix", () => {
  const applied = applyCurrencyRates([
    { code: "EUR", xofPerUnit: 0 },
    { code: "USD", xofPerUnit: -5 },
    { code: "GBP", xofPerUnit: "abc" },
    { code: "ZZZZ", xofPerUnit: 10 },
  ]);

  assert.equal(applied, 0);
  assert.equal(RATES.EUR, 655.957);
  assert.equal(RATES.USD, 623.16);
  assert.equal(RATES.GBP, 759.95);
});

test("une devise décochée n'est plus proposée mais reste convertible", () => {
  applyCurrencyRates([{ code: "NGN", xofPerUnit: 0.4, isActive: false }]);

  assert.ok(!CURRENCY_CODES.includes("NGN"), "la devise désactivée sort des sélecteurs");
  assert.equal(convertPrice(1000, "NGN", "XOF"), 400, "son taux reste connu");

  applyCurrencyRates([{ code: "NGN", xofPerUnit: 0.4, isActive: true }]);
  assert.ok(CURRENCY_CODES.includes("NGN"), "réactivée, elle revient dans les sélecteurs");
  assert.equal(CURRENCY_CODES[0], "XOF", "le FCFA reste en tête");
});

/* ───────── Reconnaissance d'un paiement annoncé dans une autre devise ───────── */

test("le paiement converti est reconnu comme le montant demandé", () => {
  /**
   * Facture de 2 000 FCFA lue par un client en dollars : il voit 3,21 $ (arrondi
   * d'affichage) et paie ce montant. Sans conversion, 3,21 ≠ 2000 et le paiement
   * serait déclaré faux.
   */
  const seen = Math.round(convertPrice(2000, "XOF", "USD") * 100) / 100;
  assert.equal(seen, 3.21);
  assert.equal(amountsMatch(seen, "USD", 2000, "XOF"), true);
});

test("le montant exact dans la devise de la facture est reconnu", () => {
  assert.equal(amountsMatch(2000, "XOF", 2000, "XOF"), true);
  // Parité fixe officielle : 1 € = 655,957 FCFA → l'euro tombe exactement juste.
  assert.equal(amountsMatch(1, "EUR", 655.957, "XOF"), true);
  // Arrondi d'affichage au centime d'euro : toujours reconnu.
  assert.equal(amountsMatch(1, "EUR", 655.96, "XOF"), true);
});

test("un montant réellement différent n'est pas reconnu", () => {
  assert.equal(amountsMatch(1000, "XOF", 2000, "XOF"), false);
  assert.equal(amountsMatch(2, "USD", 2000, "XOF"), false, "2 $ (≈1 246 FCFA) ≠ 2 000 FCFA");
});

test("aucune équivalence n'est inventée avec une devise inconnue", () => {
  assert.equal(amountsMatch(2000, "ZZZ", 2000, "XOF"), false);
  assert.equal(amountsMatch(2000, "XOF", 2000, "ZZZ"), false);
  // Montant absent (NaN côté appelant) : on ne conclut rien.
  assert.equal(amountsMatch(Number.NaN, "USD", 2000, "XOF"), false);
});

test("la tolérance absorbe l'arrondi au centime de la devise affichée", () => {
  // 1 centime de dollar ≈ 6,23 FCFA : largement dans la tolérance (1 % + 1).
  assert.equal(amountsMatch(3.2, "USD", 2000, "XOF"), true);
  assert.equal(amountsMatch(3.3, "USD", 2000, "XOF"), false, "10 centimes d'écart = 62 FCFA");
});
