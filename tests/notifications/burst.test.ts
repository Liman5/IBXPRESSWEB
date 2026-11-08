import test from "node:test";
import assert from "node:assert/strict";

import {
  ACTIVE_READ_MS,
  BURST_CALM_MS,
  BURST_THRESHOLD,
  BURST_WINDOW_MS,
  DIGEST_TTL_MS,
  decideChatAlert,
  digestExpireAt,
  digestNextAttemptAt,
  isRecipientActive,
} from "../../app/lib/notifications/burst";

/**
 * CHAT – anti-rafale (module PUR).
 * Exigence produit : les messages 1 à 7 SONNENT ; seule une rafale anormale est
 * consolidée ; l'information reste toujours disponible (compteur réel).
 */

const NOW = new Date("2026-03-10T12:00:00.000Z");

function base(overrides: Partial<Parameters<typeof decideChatAlert>[0]> = {}) {
  return {
    now: NOW,
    lastReadAt: "2026-03-10T10:00:00.000Z", // lu il y a 2 h : absent du fil
    recentFromSender: 1,
    unreadForRecipient: 1,
    digestPending: false,
    calmElapsed: false,
    ...overrides,
  };
}

test("messages 1 à 7 : PUSH IMMÉDIATE, jamais de consolidation", () => {
  for (let count = 1; count <= 7; count += 1) {
    const decision = decideChatAlert(base({ recentFromSender: count, unreadForRecipient: count }));
    assert.equal(decision.action, "send", `message ${count} doit envoyer une push`);
    assert.equal(decision.reason, "normal");
    assert.equal(decision.groupCount, count, "le compteur suit les non-lus réels");
  }
});

test("jusqu'au seuil de FLOOD (20) : chaque message pousse encore", () => {
  const decision = decideChatAlert(
    base({ recentFromSender: BURST_THRESHOLD - 1, unreadForRecipient: BURST_THRESHOLD - 1 }),
  );

  assert.equal(decision.action, "send");
});

test("au seuil de FLOOD : début de rafale, aucune push", () => {
  const decision = decideChatAlert(
    base({ recentFromSender: BURST_THRESHOLD, unreadForRecipient: BURST_THRESHOLD }),
  );

  assert.equal(decision.action, "consolidate");
  assert.equal(decision.reason, "burst");
  assert.equal(decision.groupCount, BURST_THRESHOLD);
});

test("rafale en cours : consolidation, compteur = non-lus RÉELS (pas un incrément)", () => {
  const decision = decideChatAlert(
    base({ recentFromSender: 12, unreadForRecipient: 13, digestPending: true }),
  );

  assert.equal(decision.action, "consolidate");
  assert.equal(decision.groupCount, 13, "le compteur vient des messages, pas du tour précédent");
});

test("rafale terminée (calme écoulé) : une seule push de rattrapage", () => {
  const decision = decideChatAlert(
    base({ recentFromSender: 2, unreadForRecipient: 9, digestPending: true, calmElapsed: true }),
  );

  assert.equal(decision.action, "digest");
  assert.equal(decision.reason, "burst_ended");
  assert.equal(decision.groupCount, 9);
});

test("destinataire dans le fil : aucun envoi, quelle que soit la vélocité", () => {
  const decision = decideChatAlert(
    base({
      lastReadAt: new Date(NOW.getTime() - 10_000).toISOString(),
      recentFromSender: 20,
      unreadForRecipient: 20,
      digestPending: true,
    }),
  );

  assert.equal(decision.action, "silent_active");
  assert.equal(decision.reason, "recipient_active");
});

test("aucun non-lu : aucune notification (jamais une push vide)", () => {
  const decision = decideChatAlert(base({ unreadForRecipient: 0 }));
  assert.equal(decision.action, "none");
  assert.equal(decision.reason, "nothing_unread");
});

test("le seuil ne s'applique JAMAIS au 2e message (régression vécue)", () => {
  const second = decideChatAlert(base({ recentFromSender: 2, unreadForRecipient: 2 }));
  const third = decideChatAlert(base({ recentFromSender: 3, unreadForRecipient: 3 }));
  const fourth = decideChatAlert(base({ recentFromSender: 4, unreadForRecipient: 4 }));

  assert.equal(second.action, "send");
  assert.equal(third.action, "send");
  assert.equal(fourth.action, "send");
});

test("activité et fenêtres : bornes explicites", () => {
  assert.equal(isRecipientActive(null, NOW), false);
  assert.equal(isRecipientActive("pas une date", NOW), false);
  assert.equal(
    isRecipientActive(new Date(NOW.getTime() - ACTIVE_READ_MS + 1).toISOString(), NOW),
    true,
    "juste sous la fenêtre ⇒ présent",
  );
  assert.equal(
    isRecipientActive(new Date(NOW.getTime() - ACTIVE_READ_MS).toISOString(), NOW),
    false,
    "borne exacte ⇒ absent",
  );

  assert.equal(BURST_WINDOW_MS, 60_000);
  assert.equal(BURST_CALM_MS, 60_000);
  assert.equal(
    Date.parse(digestNextAttemptAt(NOW)) - NOW.getTime(),
    BURST_CALM_MS,
    "le rattrapage n'est pas tenté avant la fin du calme",
  );
  assert.equal(Date.parse(digestExpireAt(NOW)) - NOW.getTime(), DIGEST_TTL_MS);
});
