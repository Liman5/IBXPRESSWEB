import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MESSAGE_MAX_WINDOW_DAYS,
  MESSAGE_WINDOW_DAYS,
  clampWindowDays,
  dayStartIso,
  previousDayStartIso,
  windowStartIso,
} from "../../app/lib/chat/pagination";
import { mergeMessages, sortMessages } from "../../app/lib/chat/validation";

/**
 * FENÊTRE « 1 JOUR À LA FOIS » + ORDRE DE LECTURE — régressions figées.
 *
 * Deux défauts constatés en production :
 *   1. l'ouverture d'un fil chargeait « les 30 derniers messages » quel que soit
 *      leur âge → tout l'historique d'un fil ancien partait d'un coup ;
 *   2. modifier ou supprimer un message ancien le renvoyait à la FIN du tableau
 *      → un ancien message « prenait la place » des nouveaux.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function message(id: string, createdAt: string) {
  return {
    id,
    conversationId: "conv-1",
    senderId: "user-1",
    senderRole: "buyer" as const,
    type: "text" as const,
    body: id,
    metadata: {},
    createdAt,
    editedAt: null,
    deletedAt: null,
  };
}

/* ───────────────────────── Fenêtre d'ouverture ───────────────────────── */

test("la fenêtre par défaut est d'un jour", () => {
  assert.equal(MESSAGE_WINDOW_DAYS, 1);
  assert.equal(clampWindowDays(undefined), 1);
  assert.equal(clampWindowDays("0"), 1);
  assert.equal(clampWindowDays("-3"), 1);
  assert.equal(clampWindowDays("pas-un-nombre"), 1);
});

test("la fenêtre est bornée (jamais de requête géante)", () => {
  assert.equal(clampWindowDays(3), 3);
  assert.equal(clampWindowDays(9999), MESSAGE_MAX_WINDOW_DAYS);
});

test("la borne basse vaut exactement 24 h avant l'instant courant", () => {
  const now = new Date("2026-03-10T12:00:00.000Z");
  assert.equal(windowStartIso(1, now), "2026-03-09T12:00:00.000Z");
  assert.equal(windowStartIso(2, now), "2026-03-08T12:00:00.000Z");
});

test("le chargement « plus ancien » remonte UN jour, pas tout l'historique", () => {
  /* Curseur au 10 mars 14:30 : la page précédente commence le 9 mars 00:00. */
  assert.equal(previousDayStartIso("2026-03-10T14:30:00.000Z"), "2026-03-09T00:00:00.000Z");
  /* Curseur déjà à minuit : on remonte d'un jour entier. */
  assert.equal(previousDayStartIso("2026-03-10T00:00:00.000Z"), "2026-03-09T00:00:00.000Z");
  /* Date illisible : aucune borne (le curseur reste l'autorité). */
  assert.equal(previousDayStartIso("pas-une-date"), null);
});

test("le début de jour est calculé en UTC, sans exception sur une date invalide", () => {
  assert.equal(dayStartIso("2026-03-10T23:59:59.999Z"), "2026-03-10T00:00:00.000Z");
  assert.equal(dayStartIso("n'importe quoi"), null);
});

test("deux bornes successives ne se chevauchent pas", () => {
  const first = previousDayStartIso("2026-03-10T08:00:00.000Z");
  const second = previousDayStartIso(first as string);
  assert.equal(first, "2026-03-09T00:00:00.000Z");
  assert.equal(second, "2026-03-08T00:00:00.000Z");
  assert.ok(Date.parse(second as string) < Date.parse(first as string));
});

/* ─────────────────────────── Ordre de lecture ─────────────────────────── */

test("un ancien message MODIFIÉ reste à sa place (régression)", () => {
  const first = message("a", "2026-03-10T08:00:00.000Z");
  const second = message("b", "2026-03-10T09:00:00.000Z");
  const third = message("c", "2026-03-10T10:00:00.000Z");

  /* Le message « a » est modifié : le serveur le renvoie avec `editedAt`. */
  const edited = { ...first, body: "a (modifié)", editedAt: "2026-03-10T11:00:00.000Z" };

  const merged = mergeMessages([first, second, third].filter((item) => item.id !== "a"), [edited]);

  assert.deepEqual(
    merged.map((item) => item.id),
    ["a", "b", "c"],
  );
});

test("les pages plus anciennes s'insèrent AVANT les récentes", () => {
  const older = [message("a", "2026-03-10T08:00:00.000Z"), message("b", "2026-03-10T09:00:00.000Z")];
  const recent = [message("c", "2026-03-10T10:00:00.000Z")];

  const merged = mergeMessages(older, recent);
  assert.deepEqual(
    merged.map((item) => item.id),
    ["a", "b", "c"],
  );
});

test("à horodatage identique, l'ordre est stable sur l'identifiant", () => {
  const same = "2026-03-10T10:00:00.000Z";
  const sorted = sortMessages([message("b", same), message("a", same), message("c", same)]);
  assert.deepEqual(
    sorted.map((item) => item.id),
    ["a", "b", "c"],
  );
});

test("la fusion ne duplique jamais un message (temps réel + envoi local)", () => {
  const one = message("a", "2026-03-10T08:00:00.000Z");
  const merged = mergeMessages([one], [one, message("b", "2026-03-10T09:00:00.000Z")]);
  assert.equal(merged.length, 2);
  assert.deepEqual(
    merged.map((item) => item.id),
    ["a", "b"],
  );
});

test("une liste déjà désordonnée est réparée au passage", () => {
  const merged = mergeMessages([], [
    message("c", "2026-03-10T10:00:00.000Z"),
    message("a", "2026-03-10T08:00:00.000Z"),
    message("b", new Date(Date.parse("2026-03-10T08:00:00.000Z") + 1000).toISOString()),
  ]);
  assert.deepEqual(
    merged.map((item) => item.id),
    ["a", "b", "c"],
  );
});
