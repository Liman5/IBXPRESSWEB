/**
 * Tests des DROITS sur un message et de la réponse citée.
 *
 * Ce sont les règles qui protègent l'échange : personne ne doit pouvoir
 * modifier ni supprimer le message d'un autre, et une citation ne doit jamais
 * transporter un texte non borné.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { messageRights } from "../../app/lib/chat/permissions";
import { validateReplyReference, MAX_REPLY_PREVIEW } from "../../app/lib/chat/validation";

test("l'auteur peut modifier et supprimer son texte", () => {
  const rights = messageRights({ senderId: "u1", viewerId: "u1", deletedAt: null, type: "text" });
  assert.equal(rights.canEdit, true);
  assert.equal(rights.canDelete, true);
  assert.equal(rights.canCopy, true);
  assert.equal(rights.canReply, true);
});

test("l'autre participant ne peut ni modifier ni supprimer", () => {
  const rights = messageRights({ senderId: "u1", viewerId: "u2", deletedAt: null, type: "text" });
  assert.equal(rights.canEdit, false);
  assert.equal(rights.canDelete, false);
  assert.equal(rights.canCopy, true);
  assert.equal(rights.canReply, true);
});

test("une facture n'est jamais réécrite, même par son auteur", () => {
  const rights = messageRights({ senderId: "u1", viewerId: "u1", deletedAt: null, type: "invoice" });
  assert.equal(rights.canEdit, false);
  assert.equal(rights.canDelete, true);
});

test("un message supprimé ne propose plus répondre / traduire / modifier", () => {
  const rights = messageRights({
    senderId: "u1",
    viewerId: "u1",
    deletedAt: "2026-03-10T10:00:00.000Z",
  });
  assert.equal(rights.canEdit, false);
  assert.equal(rights.canDelete, false);
  assert.equal(rights.canReply, false);
  assert.equal(rights.canTranslate, false);
});

test("un message système (sans auteur) n'accorde aucun droit d'écriture", () => {
  const rights = messageRights({ senderId: null, viewerId: "u1" });
  assert.equal(rights.canEdit, false);
  assert.equal(rights.canDelete, false);
});

test("la référence de réponse est bornée et nettoyée", () => {
  const long = "a ".repeat(200);
  const parsed = validateReplyReference({ id: "0b7c1d9e-1111-4222-8333-944455556666", preview: long });

  assert.ok(parsed);
  assert.equal(parsed.preview.length <= MAX_REPLY_PREVIEW, true);
  assert.equal(parsed.preview.includes("\n"), false);
});

test("une référence de réponse invalide est ignorée (le message part quand même)", () => {
  assert.equal(validateReplyReference({ id: "pas-un-id", preview: "salut" }), null);
  assert.equal(validateReplyReference({ id: "0b7c1d9e-1111-4222-8333-944455556666", preview: "  " }), null);
  assert.equal(validateReplyReference(null), null);
});
