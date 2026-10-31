import test from "node:test";
import assert from "node:assert/strict";

import { groupJoinNotice, sanitizeAvatarUrl } from "../../app/lib/live/policy";

/**
 * Phase 2 – spectateurs : deux règles qui protègent la vie privée.
 *  1. une URL d'avatar n'est acceptée qu'en HTTPS (jamais de data: ou javascript:) ;
 *  2. un message d'arrivée est groupé et ne contient jamais d'adresse e-mail.
 */

test("avatar : accepte uniquement une URL HTTPS raisonnable", () => {
  assert.equal(sanitizeAvatarUrl("https://cdn.ibxpress.com/a.webp"), "https://cdn.ibxpress.com/a.webp");
  assert.equal(sanitizeAvatarUrl("  https://x.test/a.png  "), "https://x.test/a.png");

  assert.equal(sanitizeAvatarUrl("http://x.test/a.png"), null);
  assert.equal(sanitizeAvatarUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeAvatarUrl("data:image/png;base64,AAAA"), null);
  assert.equal(sanitizeAvatarUrl(""), null);
  assert.equal(sanitizeAvatarUrl(null), null);
  assert.equal(sanitizeAvatarUrl({ url: "https://x.test" }), null);
  assert.equal(sanitizeAvatarUrl(`https://x.test/${"a".repeat(600)}`), null);
});

test("arrivées : rien à annoncer quand la liste est vide", () => {
  assert.equal(groupJoinNotice([]), null);
  assert.equal(groupJoinNotice([""]), null);
  assert.equal(groupJoinNotice(["   "]), null);
  assert.equal(groupJoinNotice(undefined), null);
});

test("arrivées : une personne, puis plusieurs personnes", () => {
  assert.equal(groupJoinNotice(["Awa"]), "Awa a rejoint le live");
  assert.equal(groupJoinNotice(["Awa", "Koffi"]), "2 personnes ont rejoint le live");
  assert.equal(groupJoinNotice(["A", "B", "C"]), "3 personnes ont rejoint le live");
});

test("arrivées : une adresse e-mail ne peut jamais apparaître", () => {
  const notice = groupJoinNotice(["awa.diallo@example.com"]);
  assert.ok(notice);
  assert.ok(!notice.includes("@"));
  assert.ok(!notice.includes("example.com"));
});
