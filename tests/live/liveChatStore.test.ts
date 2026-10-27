/**
 * IBXpress – Tests du chat ÉPHÉMÈRE (aucune écriture en base).
 *
 * Ces tests protègent la décision produit : le chat d'un live est temporaire.
 * Ils vérifient aussi les règles appliquées par le serveur (cadence, longueur,
 * mots interdits, plafond) et l'épinglage.
 */

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import {
  CHAT_MAX_MESSAGES,
  CHAT_ROOM_TTL_MS,
  appendChatMessage,
  chatStoreSize,
  clearChatStore,
  getPinnedChatMessage,
  listChatMessages,
  pinChatMessage,
  pruneChatRooms,
  removeChatMessage,
} from "../../app/lib/live/chatStore";
import { CHAT_MAX_LENGTH } from "../../app/lib/live/policy";

const LIVE_A = "11111111-1111-4111-8111-111111111111";
const LIVE_B = "22222222-2222-4222-8222-222222222222";

describe("chat éphémère", () => {
  beforeEach(() => {
    clearChatStore();
  });

  it("garde un message en mémoire et lui donne un identifiant unique", () => {
    const result = appendChatMessage({
      liveId: LIVE_A,
      authorId: "user-1",
      authorName: "Awa",
      isSeller: false,
      body: "Bonjour tout le monde !",
      now: 1_000,
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.match(result.message.id, /^[0-9a-f-]{36}$/i);
    assert.equal(result.message.body, "Bonjour tout le monde !");
    assert.equal(result.message.isSeller, false);

    const messages = listChatMessages(LIVE_A);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].id, result.message.id);
  });

  it("sépare les lives : un message ne fuit pas dans un autre live", () => {
    appendChatMessage({
      liveId: LIVE_A,
      authorId: "user-1",
      authorName: "Awa",
      isSeller: false,
      body: "Live A",
      now: 1_000,
    });

    assert.equal(listChatMessages(LIVE_A).length, 1);
    assert.equal(listChatMessages(LIVE_B).length, 0);
  });

  it("refuse deux messages dans la même seconde (même auteur)", () => {
    const first = appendChatMessage({
      liveId: LIVE_A,
      authorId: "user-1",
      authorName: "Awa",
      isSeller: false,
      body: "Premier",
      now: 1_000,
    });
    assert.equal(first.ok, true);

    const second = appendChatMessage({
      liveId: LIVE_A,
      authorId: "user-1",
      authorName: "Awa",
      isSeller: false,
      body: "Deuxième",
      now: 1_500,
    });
    assert.equal(second.ok, false);
    if (second.ok) return;
    assert.match(second.reason, /un seul message par seconde/i);

    // Une seconde plus tard : autorisé.
    const third = appendChatMessage({
      liveId: LIVE_A,
      authorId: "user-1",
      authorName: "Awa",
      isSeller: false,
      body: "Troisième",
      now: 2_000,
    });
    assert.equal(third.ok, true);
  });

  it("refuse un message vide, trop long ou contenant un mot interdit", () => {
    const empty = appendChatMessage({
      liveId: LIVE_A,
      authorId: "user-1",
      authorName: "Awa",
      isSeller: false,
      body: "   ",
      now: 1_000,
    });
    assert.equal(empty.ok, false);

    const tooLong = appendChatMessage({
      liveId: LIVE_A,
      authorId: "user-2",
      authorName: "Kodjo",
      isSeller: false,
      body: "a".repeat(CHAT_MAX_LENGTH + 1),
      now: 1_000,
    });
    assert.equal(tooLong.ok, false);

    const banned = appendChatMessage({
      liveId: LIVE_A,
      authorId: "user-3",
      authorName: "Inconnu",
      isSeller: false,
      body: "espèce d'escroc",
      now: 1_000,
    });
    assert.equal(banned.ok, false);
  });

  it("ne publie jamais une adresse e-mail comme nom affiché", () => {
    const result = appendChatMessage({
      liveId: LIVE_A,
      authorId: "user-1",
      authorName: "awa@example.com",
      isSeller: false,
      body: "Coucou",
      now: 1_000,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.message.authorName.includes("@"), false);
  });

  it("plafonne le nombre de messages conservés", () => {
    for (let index = 0; index < CHAT_MAX_MESSAGES + 25; index += 1) {
      appendChatMessage({
        liveId: LIVE_A,
        authorId: `user-${index}`,
        authorName: `Invité ${index}`,
        isSeller: false,
        body: `Message ${index}`,
        now: 1_000 + index * 2_000,
      });
    }

    const messages = listChatMessages(LIVE_A, { limit: 500 });
    assert.equal(messages.length <= CHAT_MAX_MESSAGES, true);
    assert.equal(messages.at(-1)?.body, `Message ${CHAT_MAX_MESSAGES + 24}`);
  });

  it("épingle un message, le retire et le détache à la suppression", () => {
    const first = appendChatMessage({
      liveId: LIVE_A,
      authorId: "seller",
      authorName: "Boutique Awa",
      isSeller: true,
      body: "Le lot est à 5 000 FCFA",
      now: 1_000,
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;

    const pinned = pinChatMessage(LIVE_A, first.message.id);
    assert.equal(pinned.found, true);
    assert.equal(getPinnedChatMessage(LIVE_A)?.id, first.message.id);

    // La suppression retire l'épinglage.
    assert.equal(removeChatMessage(LIVE_A, first.message.id).found, true);
    assert.equal(getPinnedChatMessage(LIVE_A), null);

    // Détacher un épinglage inexistant reste une opération valide.
    assert.equal(pinChatMessage(LIVE_A, null).pinned, null);

    // Épingler un message inconnu échoue proprement.
    assert.equal(pinChatMessage(LIVE_A, "99999999-9999-4999-8999-999999999999").found, false);
  });

  it("filtre les messages après une date", () => {
    appendChatMessage({
      liveId: LIVE_A,
      authorId: "user-1",
      authorName: "Awa",
      isSeller: false,
      body: "Ancien",
      now: 1_000_000,
    });
    appendChatMessage({
      liveId: LIVE_A,
      authorId: "user-2",
      authorName: "Kodjo",
      isSeller: false,
      body: "Récent",
      now: 1_000_000 + 5_000,
    });

    const after = new Date(1_000_000 + 2_000).toISOString();
    const recent = listChatMessages(LIVE_A, { after });
    assert.equal(recent.length, 1);
    assert.equal(recent[0].body, "Récent");
  });

  it("oublie les salons inactifs après la durée de vie", () => {
    appendChatMessage({
      liveId: LIVE_A,
      authorId: "user-1",
      authorName: "Awa",
      isSeller: false,
      body: "Bonjour",
      now: 1_000,
    });
    assert.equal(chatStoreSize(), 1);

    // Rien n'est purgé avant l'échéance.
    assert.equal(pruneChatRooms(1_000 + CHAT_ROOM_TTL_MS - 1), 0);
    assert.equal(chatStoreSize(), 1);

    // Après l'échéance, le salon disparaît.
    assert.equal(pruneChatRooms(1_000 + CHAT_ROOM_TTL_MS + 1), 1);
    assert.equal(chatStoreSize(), 0);
    assert.equal(listChatMessages(LIVE_A).length, 0);
  });
});
