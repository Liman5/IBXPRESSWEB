import { test } from "node:test";
import assert from "node:assert/strict";

import {
  replyKindOf,
  replyPreviewOf,
  replyReferenceFor,
  REPLY_PREVIEW_MAX,
} from "../../app/lib/chat/replyPreview";
import { validateReplyReference } from "../../app/lib/chat/validation";

/**
 * RÉPONSE CITÉE — régression corrigée :
 * répondre à un vocal / une photo produisait un aperçu VIDE, que le serveur
 * jetait. La citation n'apparaissait donc jamais (constaté en base).
 */

test("aperçu : le texte est élagué et borné", () => {
  assert.equal(replyPreviewOf("text", "  Salut   ça va ?  "), "Salut ça va ?");
  assert.equal(replyPreviewOf("text", "a".repeat(400)).length, REPLY_PREVIEW_MAX);
});

test("aperçu : un vocal, une photo, une vidéo et un PDF ont un libellé", () => {
  assert.match(replyPreviewOf("audio", null), /vocal/i);
  assert.match(replyPreviewOf("image", ""), /photo/i);
  assert.match(replyPreviewOf("video", null), /vidéo/i);
  assert.match(replyPreviewOf("pdf", null), /fichier/i);
});

test("aperçu : type inconnu sans texte → « Message » (jamais vide)", () => {
  assert.equal(replyPreviewOf("inconnu", ""), "Message");
  assert.equal(replyPreviewOf(null, null), "Message");
});

test("type déduit : la pièce jointe tranche quand le type serveur est générique", () => {
  assert.equal(replyKindOf({ id: "x", type: "image", metadata: { attachments: [{ mimeType: "audio/mp4" }] } }), "audio");
  assert.equal(replyKindOf({ id: "x", type: "image", metadata: { attachments: [{ mimeType: "application/pdf" }] } }), "pdf");
  assert.equal(replyKindOf({ id: "x", type: "image", metadata: { attachments: [{ mimeType: "image/png" }] } }), "image");
  assert.equal(replyKindOf({ id: "x", type: "text", body: "bonjour" }), "text");
});

test("citation complète d'un vocal : identifiant, auteur, aperçu, type", () => {
  const reference = replyReferenceFor(
    { id: "3e1b3c1e-0000-4000-8000-000000000001", type: "audio", body: null, metadata: { attachments: [{ mimeType: "audio/mp4" }] } },
    "Awa Traoré",
  );
  assert.equal(reference.id, "3e1b3c1e-0000-4000-8000-000000000001");
  assert.equal(reference.author, "Awa Traoré");
  assert.equal(reference.kind, "audio");
  assert.match(reference.preview, /vocal/i);
});

test("serveur : une citation sans texte est DÉSORMAIS acceptée (elle était jetée)", () => {
  const parsed = validateReplyReference({
    id: "3e1b3c1e-0000-4000-8000-000000000002",
    author: "Boutique",
    preview: "",
    kind: "audio",
  });
  assert.notEqual(parsed, null);
  assert.equal(parsed?.preview, "🎤 Message vocal");
  assert.equal(parsed?.author, "Boutique");
});

test("serveur : un identifiant invalide reste refusé (rien n'est inventé)", () => {
  assert.equal(validateReplyReference({ id: "pas-uuid", preview: "test" }), null);
  assert.equal(validateReplyReference({ id: "3e1b3c1e-0000-4000-8000-000000000003" }) !== null, true);
});
