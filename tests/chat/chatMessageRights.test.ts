/**
 * Tests des DROITS sur un message et de la réponse citée.
 *
 * Règles du produit :
 *   - le CLIENT ne supprime jamais ;
 *   - le VENDEUR supprime ses propres messages ;
 *   - l'auteur modifie son texte TANT QUE l'autre ne l'a pas lu.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { messageRights } from "../../app/lib/chat/permissions";
import { validateReplyReference, MAX_REPLY_PREVIEW } from "../../app/lib/chat/validation";

test("vendeur, message non lu : il peut modifier ET supprimer", () => {
  const rights = messageRights({
    senderId: "u1",
    viewerId: "u1",
    senderRole: "seller",
    readByCounterpart: false,
    type: "text",
  });
  assert.equal(rights.canEdit, true);
  assert.equal(rights.canDelete, true);
  assert.equal(rights.canCopy, true);
  assert.equal(rights.canReply, true);
});

test("vendeur, message déjà lu : plus de modification, suppression toujours possible", () => {
  const rights = messageRights({
    senderId: "u1",
    viewerId: "u1",
    senderRole: "seller",
    readByCounterpart: true,
    type: "text",
  });
  assert.equal(rights.canEdit, false);
  assert.equal(rights.canDelete, true);
});

test("client : il modifie avant lecture, mais ne supprime JAMAIS", () => {
  const unread = messageRights({
    senderId: "u2",
    viewerId: "u2",
    senderRole: "buyer",
    readByCounterpart: false,
  });
  assert.equal(unread.canEdit, true);
  assert.equal(unread.canDelete, false);

  const read = messageRights({
    senderId: "u2",
    viewerId: "u2",
    senderRole: "buyer",
    readByCounterpart: true,
  });
  assert.equal(read.canEdit, false);
  assert.equal(read.canDelete, false);
});

test("personne ne touche au message d'un autre", () => {
  const rights = messageRights({
    senderId: "u1",
    viewerId: "u2",
    senderRole: "seller",
    type: "text",
  });
  assert.equal(rights.canEdit, false);
  assert.equal(rights.canDelete, false);
  assert.equal(rights.canCopy, true);
  assert.equal(rights.canReply, true);
});

test("une facture ne se réécrit pas (même par son auteur)", () => {
  const rights = messageRights({
    senderId: "u1",
    viewerId: "u1",
    senderRole: "seller",
    readByCounterpart: false,
    type: "invoice",
  });
  assert.equal(rights.canEdit, false);
  assert.equal(rights.canDelete, true);
});

test("un message supprimé ne propose plus aucune action d'écriture", () => {
  const rights = messageRights({
    senderId: "u1",
    viewerId: "u1",
    senderRole: "seller",
    deletedAt: "2026-03-10T10:00:00.000Z",
    readByCounterpart: false,
  });
  assert.equal(rights.canEdit, false);
  assert.equal(rights.canDelete, false);
  assert.equal(rights.canReply, false);
  assert.equal(rights.canTranslate, false);
});

test("message système (sans auteur) : aucun droit d'écriture", () => {
  const rights = messageRights({ senderId: null, viewerId: "u1" });
  assert.equal(rights.canEdit, false);
  assert.equal(rights.canDelete, false);
});

test("la référence de réponse est bornée et nettoyée", () => {
  const long = "a ".repeat(200);
  const parsed = validateReplyReference({
    id: "0b7c1d9e-1111-4222-8333-944455556666",
    preview: long,
  });

  assert.ok(parsed);
  assert.equal(parsed.preview.length <= MAX_REPLY_PREVIEW, true);
  assert.equal(parsed.preview.includes("\n"), false);
});

test("une référence de réponse invalide est ignorée (le message part quand même)", () => {
  assert.equal(validateReplyReference({ id: "pas-un-id", preview: "salut" }), null);
  /*
   * COMPORTEMENT MODIFIÉ VOLONTAIREMENT : un aperçu vide n'invalide plus la
   * citation. Répondre à un vocal ou à une photo est un cas NORMAL ; l'ancien
   * code jetait la citation, elle n'apparaissait donc jamais (bug constaté en
   * base). L'aperçu retombe désormais sur un libellé lisible.
   */
  const emptyPreview = validateReplyReference({
    id: "0b7c1d9e-1111-4222-8333-944455556666",
    preview: "  ",
  });
  assert.equal(emptyPreview?.preview, "Message");
  assert.equal(validateReplyReference(null), null);
});
