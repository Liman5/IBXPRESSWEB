/**
 * §6/§12/§20.5 – Délai de reprise d'une mission après libération ou refus.
 *
 * La décision est prise en base (migration 49) : ces tests vérifient que la
 * présentation faite au livreur (mention dans la liste, message de refus) est
 * correcte et qu'elle ne bloque jamais une reprise légitime.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  DRIVER_MISSION_RETAKE_COOLDOWN_HOURS,
  RETAKE_TOO_SOON_CODE,
  describeRetakeTooSoon,
  formatRetakeBlockedUntil,
  isMissionRetakeBlocked,
  parseRetakeTooSoonDetail,
  retakeBlockedNotice,
} from "../../app/lib/delivery/missionCooldown";

const NOW = new Date("2026-09-26T12:00:00.000Z");

function inHours(hours: number): string {
  return new Date(NOW.getTime() + hours * 3_600_000).toISOString();
}

/** Le format dépend du fuseau du poste : on valide la forme, pas l'heure brute. */
const FRENCH_DATE_TIME = /^\d{2}\/\d{2}\/\d{4} à \d{2}:\d{2}$/;
/** Même forme, mais au milieu d'une phrase (membre de la mission). */
const FRENCH_DATE_TIME_INLINE = /\d{2}\/\d{2}\/\d{4} à \d{2}:\d{2}/;

test("le délai de reprise est de 24 heures", () => {
  assert.equal(DRIVER_MISSION_RETAKE_COOLDOWN_HOURS, 24);
});

test("une mission libérée il y a moins de 24 h reste bloquée pour ce livreur", () => {
  assert.equal(isMissionRetakeBlocked(inHours(1), NOW), true);
  assert.equal(isMissionRetakeBlocked(inHours(0.5), NOW), true);
});

test("la reprise redevient libre une fois le délai écoulé", () => {
  assert.equal(isMissionRetakeBlocked(inHours(-1), NOW), false);
  assert.equal(isMissionRetakeBlocked(NOW.toISOString(), NOW), false);
});

test("sans date limite renvoyée par la base, aucune mission n'est bloquée", () => {
  assert.equal(isMissionRetakeBlocked(null, NOW), false);
  assert.equal(isMissionRetakeBlocked(undefined, NOW), false);
  assert.equal(isMissionRetakeBlocked("", NOW), false);
});

test("la date limite est affichée en français", () => {
  const label = formatRetakeBlockedUntil(inHours(2));
  assert.ok(label !== null);
  assert.match(label, FRENCH_DATE_TIME);

  // Une valeur illisible ne produit jamais de date inventée.
  assert.equal(formatRetakeBlockedUntil("pas une date"), null);
});

test("la liste des missions explique le délai sans masquer la mission", () => {
  const notice = retakeBlockedNotice(inHours(3), NOW);
  assert.ok(notice !== null);
  assert.match(notice, /24 heures/);
  assert.match(notice, FRENCH_DATE_TIME_INLINE);

  // Délai écoulé : aucune mention, la mission est reprise normalement.
  assert.equal(retakeBlockedNotice(inHours(-3), NOW), null);
});

test("le refus d'acceptation renvoyé par la base devient un message lisible", () => {
  const message = describeRetakeTooSoon(`${RETAKE_TOO_SOON_CODE}|1790000000`);
  assert.ok(message !== null);
  assert.match(message, /24 heures/);
  assert.match(message, /Reprise possible/);

  // Un autre conflit métier garde son message d'origine.
  assert.equal(describeRetakeTooSoon("Cette mission n'est plus disponible (statut : delivered)."), null);
});

test("un détail de refus illisible reste bloquant mais sans date inventée", () => {
  const message = describeRetakeTooSoon(`${RETAKE_TOO_SOON_CODE}|valeur-inattendue`);
  assert.ok(message !== null);
  assert.match(message, /24 heures/);
  assert.doesNotMatch(message, /Reprise possible/);
});

test("la date limite est extraite de l'erreur machine de la base", () => {
  const parsed = parseRetakeTooSoonDetail(`${RETAKE_TOO_SOON_CODE}|1790000000`);
  assert.ok(parsed instanceof Date);
  assert.equal(parsed.getTime(), 1_790_000_000_000);

  assert.equal(parseRetakeTooSoonDetail("CONFLIT_LIVRAISON: Mission introuvable."), null);
  assert.equal(parseRetakeTooSoonDetail(`${RETAKE_TOO_SOON_CODE}|`), null);
});
