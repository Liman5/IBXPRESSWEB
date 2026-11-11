import { test } from "node:test";
import assert from "node:assert/strict";

import { encodeMessageCursor, parseCursor } from "../../app/lib/chat/pagination";

/**
 * PAGINATION « MESSAGES PLUS ANCIENS » — régression corrigée.
 *
 * Le client renvoie un curseur `created_at|id`. L'ancien serveur faisait
 * `new Date(curseur)` : impossible à analyser, la borne était ignorée et la
 * DERNIÈRE page était renvoyée à nouveau — d'où « les anciens messages ne se
 * chargent pas ». Ces tests figent la forme attendue.
 */

const ID = "3e1b3c1e-0000-4000-8000-000000000001";

test("le curseur de message est bien `created_at|id` et se relit", () => {
  const cursor = encodeMessageCursor("2026-01-02T03:04:05.000Z", ID);
  assert.ok(cursor);
  assert.equal(cursor.includes("|"), true);

  const parsed = parseCursor(cursor);
  assert.deepEqual(parsed, { at: "2026-01-02T03:04:05.000Z", id: ID });
});

test("une date ISO nue n'est PAS un curseur complet (repli de compatibilité)", () => {
  assert.equal(parseCursor("2026-01-02T03:04:05.000Z"), null);
});

test("un curseur invalide ne lève jamais d'exception", () => {
  assert.equal(parseCursor(null), null);
  assert.equal(parseCursor(""), null);
  assert.equal(parseCursor("pas-une-date|id"), null);
  assert.equal(parseCursor("2026-01-02T03:04:05.000Z|"), null);
});

test("le curseur conserve les millisecondes (départage stable des ex æquo)", () => {
  const parsed = parseCursor(encodeMessageCursor("2026-01-02T03:04:05.123Z", ID));
  assert.equal(parsed?.at, "2026-01-02T03:04:05.123Z");
});
