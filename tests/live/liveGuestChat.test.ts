import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CHAT_GUEST_MAX_LENGTH,
  CHAT_GUEST_MIN_INTERVAL_MS,
  CHAT_MAX_LENGTH,
  CHAT_MIN_INTERVAL_MS,
  canPostMessage,
  guestAuthorName,
  isValidGuestId,
  sanitizeAuthorName,
  validateChatBody,
} from "../../app/lib/live/policy";

describe("chat invité : écrire sans compte", () => {
  it("valide un identifiant d'invité au format UUID", () => {
    assert.equal(isValidGuestId("3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b"), true);
    assert.equal(isValidGuestId("pas-un-uuid"), false);
    assert.equal(isValidGuestId(""), false);
    assert.equal(isValidGuestId(null), false);
  });

  it("donne un nom d'invité non choisi par l'utilisateur", () => {
    assert.equal(guestAuthorName("3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b"), "Invité 4A5B");
    assert.equal(guestAuthorName(""), "Invité");
  });

  it("bride davantage les invités que les comptes", () => {
    assert.ok(CHAT_GUEST_MIN_INTERVAL_MS > CHAT_MIN_INTERVAL_MS);
    assert.ok(CHAT_GUEST_MAX_LENGTH < CHAT_MAX_LENGTH);
  });

  it("applique la cadence d'invité", () => {
    const now = 1_000_000;
    assert.equal(canPostMessage(null, now, CHAT_GUEST_MIN_INTERVAL_MS), true);
    assert.equal(canPostMessage(now - 1000, now, CHAT_GUEST_MIN_INTERVAL_MS), false);
    assert.equal(canPostMessage(now - CHAT_GUEST_MIN_INTERVAL_MS, now, CHAT_GUEST_MIN_INTERVAL_MS), true);
  });

  it("refuse toujours un message vide ou trop long", () => {
    assert.equal(validateChatBody("   ").ok, false);
    assert.equal(validateChatBody("x".repeat(CHAT_MAX_LENGTH + 1)).ok, false);
  });

  it("nettoie un nom affiché sans jamais montrer d'e-mail", () => {
    assert.equal(sanitizeAuthorName("awa@example.com"), "awa");
  });
});
