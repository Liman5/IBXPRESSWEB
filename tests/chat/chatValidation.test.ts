/**
 * IBXpress – Chat marketplace : validation et formatage (§ chat).
 *
 * Ces règles protègent l'acheteur ET le vendeur : un message vide, un type
 * réservé au serveur, une facture au total incohérent ou une pièce jointe hors
 * dossier doivent être refusés AVANT toute écriture en base.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildConversationPreview,
  buildMessagePreview,
  computeInvoiceTotals,
  countUnread,
  invoiceDisplayStatus,
  MAX_MESSAGE_LENGTH,
  mergeMessages,
  totalUnread,
  validateInvoice,
  validateMessageInput,
} from "../../app/lib/chat/validation";
import { parseAudioMaxSeconds } from "../../app/lib/chat/audioLimits";
import { summarizeWaveform } from "../../app/lib/chat/waveform";
import { chatThemes } from "../../app/lib/chat/themes";
import { buildChatSuggestions } from "../../app/lib/chat/suggestions";
import { isRecipientActive } from "../../app/lib/chat/notify";

const VALID_KEY = "chat/11111111-2222-3333-4444-555555555555/photo.jpg";

test("un message texte valide est accepté, un message vide est refusé", () => {
  const ok = validateMessageInput({ type: "text", body: "  Bonjour, ce produit est-il disponible ?  " });
  assert.equal(ok.ok, true);
  assert.equal(ok.ok && ok.value.body, "Bonjour, ce produit est-il disponible ?");

  assert.equal(validateMessageInput({ type: "text", body: "   " }).ok, false);
  assert.equal(validateMessageInput({ type: "text" }).ok, false);
});

test("un message trop long est refusé plutôt que tronqué en silence", () => {
  const tooLong = "a".repeat(MAX_MESSAGE_LENGTH + 1);
  const result = validateMessageInput({ type: "text", body: tooLong });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => /trop long/i.test(error)));
});

test("les types réservés au serveur ne peuvent pas être envoyés par un client", () => {
  for (const type of ["system", "order_reference"]) {
    const result = validateMessageInput({ type, body: "Commande annulée" });
    assert.equal(result.ok, false, `${type} doit être refusé`);
  }
});

test("une image doit être une vraie image, dans un dossier valide", () => {
  const ok = validateMessageInput({
    type: "image",
    attachments: [{ objectKey: VALID_KEY, mimeType: "image/jpeg", sizeBytes: 1024 }],
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.ok && ok.value.attachments.length, 1);

  /**
   * ÉVOLUTION PRODUIT ASSUMÉE : un PDF est désormais une pièce jointe légitime
   * (devis, facture, bon de commande). Ce test vérifiait l'inverse ; il vérifie
   * maintenant que les types HORS images/PDF restent refusés — la protection
   * contre les fichiers exécutables n'a pas bougé.
   */
  const pdf = validateMessageInput({
    type: "image",
    attachments: [{ objectKey: VALID_KEY, mimeType: "application/pdf", sizeBytes: 1024 }],
  });
  assert.equal(pdf.ok, true);

  const wrongMime = validateMessageInput({
    type: "image",
    attachments: [{ objectKey: VALID_KEY, mimeType: "application/zip", sizeBytes: 1024 }],
  });
  assert.equal(wrongMime.ok, false);

  const unsafeKey = validateMessageInput({
    type: "image",
    attachments: [{ objectKey: "../../secrets.jpg", mimeType: "image/jpeg", sizeBytes: 10 }],
  });
  assert.equal(unsafeKey.ok, false);

  assert.equal(validateMessageInput({ type: "image" }).ok, false);
});

test("une facture cohérente est acceptée, un total incohérent est refusé", () => {
  const invoice = {
    product_amount: 10000,
    delivery_fee: 1500,
    discount: 500,
    additional_fee: 0,
    total_amount: 11000,
    currency: "xof",
    description: "iPhone 12 + livraison",
    status: "sent",
  };

  const ok = validateInvoice(invoice);
  assert.equal(ok.errors.length, 0);
  assert.equal(ok.invoice?.currency, "XOF");
  assert.equal(ok.invoice?.total_amount, 11000);

  const incoherent = validateInvoice({ ...invoice, total_amount: 9000 });
  assert.ok(incoherent.errors.some((error) => /incohérent/i.test(error)));

  const badCurrency = validateInvoice({ ...invoice, currency: "francs" });
  assert.ok(badCurrency.errors.some((error) => /devise/i.test(error)));

  const negative = validateInvoice({ ...invoice, delivery_fee: -100, total_amount: 9400 });
  assert.ok(negative.errors.length > 0);
});

test("un client ne peut PAS fabriquer une facture ni un message système", () => {
  // Une facture est créée par le vendeur via sa route dédiée, où les prix sont
  // relus dans le catalogue. Sinon n'importe qui enverrait une fausse demande de
  // paiement avec un montant libre.
  const fake = validateMessageInput({
    type: "invoice",
    invoice: {
      product_amount: 5000,
      delivery_fee: 1000,
      discount: 0,
      additional_fee: 0,
      total_amount: 6000,
      currency: "XOF",
      status: "sent",
    },
  });

  assert.equal(fake.ok, false);
  assert.ok(fake.errors.some((error) => /réservé au serveur/i.test(error)));
  assert.equal(validateMessageInput({ type: "system", body: "Commande annulée" }).ok, false);
  assert.equal(validateMessageInput({ type: "order_reference", body: "REF" }).ok, false);
});

test("les montants d'une facture sont calculés, jamais fournis", () => {
  const { productAmount, totalAmount } = computeInvoiceTotals({
    items: [
      { product_id: "p1", name: "iPhone", quantity: 2, unit_price: 5000 },
      { product_id: "p2", name: "Coque", quantity: 1, unit_price: 1000 },
    ],
    deliveryFee: 1500,
    additionalFee: 0,
    discount: 500,
  });

  assert.equal(productAmount, 11000);
  assert.equal(totalAmount, 12000); // 11 000 + 1 500 − 500

  // Une remise ne peut jamais rendre le total négatif.
  const huge = computeInvoiceTotals({
    items: [{ product_id: "p1", name: "Article", quantity: 1, unit_price: 1000 }],
    deliveryFee: 0,
    additionalFee: 0,
    discount: 999999,
  });
  assert.equal(huge.totalAmount, 0);
});

test("une facture sans annonce de paiement expire à sa date limite", () => {
  const soon = new Date(Date.now() + 3600_000).toISOString();
  const past = new Date(Date.now() - 3600_000).toISOString();

  assert.equal(invoiceDisplayStatus("sent", soon), "sent");
  assert.equal(invoiceDisplayStatus("sent", past), "expired");
  // Un paiement annoncé ou confirmé ne « redevient » jamais expiré.
  assert.equal(invoiceDisplayStatus("declared", past), "declared");
  assert.equal(invoiceDisplayStatus("sent", null), "sent");
});

test("l'aperçu de la liste reste lisible pour chaque type", () => {
  assert.equal(buildMessagePreview({ type: "text", body: "Bonjour", metadata: {} }), "Bonjour");
  assert.equal(buildMessagePreview({ type: "image", body: null, metadata: { attachments: [{} as never] } }), "📷 Photo");
  assert.equal(
    buildMessagePreview({ type: "image", body: null, metadata: { attachments: [{} as never, {} as never] } }),
    "📷 2 photos",
  );
  assert.equal(buildMessagePreview({ type: "invoice", body: null, metadata: {} }), "🧾 Facture");
  assert.equal(buildMessagePreview({ type: "order_reference", body: null, metadata: {} }), "📦 Commande");

  const long = "x".repeat(200);
  const preview = buildMessagePreview({ type: "text", body: long, metadata: {} });
  assert.ok(preview.length <= 90, "aperçu trop long");
  assert.ok(preview.endsWith("…"));
});

test("les non lus ne comptent que les messages de l'autre, après la dernière lecture", () => {
  const messages = [
    { senderId: "moi", createdAt: "2026-01-01T10:00:00.000Z" },
    { senderId: "autre", createdAt: "2026-01-01T10:05:00.000Z" },
    { senderId: "autre", createdAt: "2026-01-01T10:10:00.000Z" },
    { senderId: null, createdAt: "2026-01-01T10:15:00.000Z" }, // message système
  ];

  // Jamais ouvert : les deux messages de l'autre compte, pas les miens ni le système.
  assert.equal(countUnread(messages, "moi", null), 2);

  // Lu jusqu'à 10:05 : seul celui de 10:10 reste non lu.
  assert.equal(countUnread(messages, "moi", "2026-01-01T10:05:00.000Z"), 1);

  // Lu après tout : plus rien.
  assert.equal(countUnread(messages, "moi", "2026-01-01T11:00:00.000Z"), 0);
});

test("l'aperçu d'une conversation indique si le dernier message est de moi", () => {
  const mine = buildConversationPreview(
    { type: "text", body: "à tout de suite", metadata: {}, createdAt: "2026-01-01T10:00:00.000Z", senderId: "moi" },
    "moi",
  );
  assert.equal(mine?.mine, true);

  const theirs = buildConversationPreview(
    { type: "text", body: "oui disponible", metadata: {}, createdAt: "2026-01-01T10:00:00.000Z", senderId: "autre" },
    "moi",
  );
  assert.equal(theirs?.mine, false);
  assert.equal(buildConversationPreview(null, "moi"), null);
});

test("le total des non lus additionne les fils, sans compter de valeur inventée", () => {
  assert.equal(totalUnread([]), 0);
  assert.equal(totalUnread([{ unreadCount: 2 }, { unreadCount: 3 }]), 5);
  // Un fil sans compteur (ou négatif) ne doit ni planter ni gonfler la pastille.
  assert.equal(totalUnread([{ unreadCount: 0 }, { unreadCount: 4 }]), 4);
  assert.equal(totalUnread([{ unreadCount: Number.NaN }, { unreadCount: -1 }]), 0);
});

test("les suggestions de chat collent au contexte, sans jamais envoyer seules", () => {
  const buyer = buildChatSuggestions({ side: "buyer", productName: "iPhone 12", hasMessages: false });
  assert.ok(buyer.length > 0 && buyer.length <= 4);
  // Première ouverture : on propose une phrase complète, avec le produit du fil.
  assert.ok(/iPhone 12/.test(buyer[0].text));

  // Aucune suggestion ne se déclenche sans clic : ce sont des textes à insérer.
  for (const suggestion of buyer) {
    assert.ok(suggestion.text.length > 0);
    assert.ok(suggestion.label.length > 0);
  }

  // Le vendeur reçoit des réponses, pas des questions.
  const seller = buildChatSuggestions({ side: "seller", productName: "iPhone 12", hasInvoice: false });
  assert.ok(seller.some((item) => item.kind === "deal"));

  // Une facture déjà envoyée change la proposition suivante.
  const afterInvoice = buildChatSuggestions({ side: "seller", hasInvoice: true, hasOrder: false });
  assert.ok(!afterInvoice.some((item) => item.id === "seller-invoice"));

  // Aucun doublon de libellé, et jamais plus de quatre propositions.
  const labels = seller.map((item) => item.label);
  assert.equal(new Set(labels).size, labels.length);
});

test("une lecture très récente vaut « la personne regarde le fil »", () => {
  const now = new Date("2026-01-01T12:00:00.000Z");

  assert.equal(isRecipientActive("2026-01-01T11:59:30.000Z", now), true);
  assert.equal(isRecipientActive("2026-01-01T11:50:00.000Z", now), false);
  assert.equal(isRecipientActive(null, now), false);
  assert.equal(isRecipientActive("date invalide", now), false);
});

test("la fusion des messages ne crée jamais de doublon (temps réel + envoi local)", () => {
  const first = {
    id: "m1",
    conversationId: "c1",
    senderId: "moi",
    senderRole: "buyer" as const,
    type: "text" as const,
    body: "Bonjour",
    metadata: {},
    createdAt: "2026-01-01T10:00:00.000Z",
    editedAt: null,
    deletedAt: null,
  };
  const second = { ...first, id: "m2", body: "Toujours disponible ?" };

  // Cas réel : le message envoyé revient par la réponse ET par le temps réel.
  assert.deepEqual(mergeMessages([first], [first]).map((m) => m.id), ["m1"]);
  assert.deepEqual(mergeMessages([first], [second]).map((m) => m.id), ["m1", "m2"]);
  assert.deepEqual(mergeMessages([first, second], [first, second]).map((m) => m.id), ["m1", "m2"]);

  // Rien à ajouter : la liste d'origine est conservée telle quelle.
  const current = [first];
  assert.equal(mergeMessages(current, []), current);
  assert.equal(mergeMessages(current, [first]), current);
});

test("le garde-fou d'affichage dédoublonne une liste déjà abîmée", () => {
  const message = {
    id: "m1",
    conversationId: "c1",
    senderId: "moi",
    senderRole: "buyer" as const,
    type: "text" as const,
    body: "Bonjour",
    metadata: {},
    createdAt: "2026-01-01T10:00:00.000Z",
    editedAt: null,
    deletedAt: null,
  };

  assert.deepEqual(mergeMessages([], [message, message, message]).map((m) => m.id), ["m1"]);
});

test("la limite vocale est configurable et les valeurs invalides reviennent à 120 secondes", () => {
  for (const seconds of [120, 180, 240]) assert.equal(parseAudioMaxSeconds(String(seconds)), seconds);
  for (const value of [undefined, "", "NaN", 0, 601, 180.5]) assert.equal(parseAudioMaxSeconds(value), 120);
});

test("les mesures audio sont conservées et les anciennes pièces jointes restent lisibles", () => {
  const waveform = summarizeWaveform(Array.from({ length: 64 }, (_, i) => (i % 2 ? 0.7 : 0.1)));
  assert.deepEqual(waveform, Array(32).fill(0.7));
  const attachment = { objectKey: VALID_KEY, sizeBytes: 1024, mimeType: "audio/mp4" };
  const validate = (samples?: number[]) => validateMessageInput({
    type: "audio", attachments: [{ ...attachment, waveform: samples }], durationSeconds: 10,
  });
  const valid = validate(waveform);
  assert.ok(valid.ok);
  assert.deepEqual(valid.value.attachments[0].waveform, waveform);
  for (const samples of [undefined, [1.1], Array(33).fill(0.5)]) {
    const result = validate(samples);
    assert.ok(result.ok);
    assert.equal(result.value.attachments[0].waveform, undefined);
  }
});

test("les six thèmes offrent un contraste de texte de 4,5:1 dans les bulles", () => {
  function luminance(hex: string) {
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  }
  assert.equal(Object.values(chatThemes).length, 6);
  for (const theme of Object.values(chatThemes)) {
    const colors = [luminance(theme.ink), luminance(theme.surface)];
    assert.ok(1.05 / (luminance(theme.sent) + 0.05) >= 4.5, theme.label);
    assert.ok((Math.max(...colors) + 0.05) / (Math.min(...colors) + 0.05) >= 4.5, theme.label);
  }
});
