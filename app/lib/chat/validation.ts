import { parseAudioMaxSeconds } from "./audioLimits";
/**
 * IBXpress – Chat marketplace : validation et formatage (PUR, testable).
 *
 * Aucune dépendance serveur : ces fonctions sont utilisées par les routes API
 * ET par les interfaces (aperçu de la liste, compteurs). Elles ne devinent
 * jamais rien et n'inventent aucune donnée.
 */

import { isSafeObjectKey } from "../storage/paths";
import { normalizeMimeType } from "../storage/mime";
import { replyPreviewOf, REPLY_PREVIEW_MAX } from "./replyPreview";
import { CHAT_PAYMENT_METHODS } from "./types";
import type {
  ChatAttachment,
  ChatInvoice,
  ChatInvoiceItem,
  ChatMessage,
  ChatMessageMetadata,
  ChatMessageType,
  ChatPaymentMethod,
  ChatReplyReference,
  ConversationPreview,
  ConversationSummary,
} from "./types";

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_ATTACHMENTS_PER_MESSAGE = 4;
/**
 * Longueur maximale de l'aperçu d'un message cité en réponse.
 * Source unique : `replyPreview.ts` (partagé avec le navigateur).
 */
export const MAX_REPLY_PREVIEW = REPLY_PREVIEW_MAX;

/**
 * Libellé d'aperçu pour un message SANS TEXTE (vocal, photo, vidéo, fichier,
 * facture) : voir `replyPreview.ts`, partagé avec le navigateur.
 */

/**
 * Référence de réponse validée : identifiant UUID, auteur borné, aperçu borné.
 * Renvoie `null` si la référence est inexploitable — la réponse est alors
 * simplement omise, le message reste envoyable.
 */
export function validateReplyReference(value: unknown): ChatReplyReference | null {
  const record = asRecord(value);
  if (!record) return null;

  const id = typeof record.id === "string" ? record.id.trim() : "";
  if (!/^[0-9a-fA-F-]{8,64}$/.test(id)) return null;

  /*
   * L'aperçu n'est PLUS une condition d'acceptation : répondre à un vocal ou à
   * une photo est un cas normal. On retombe sur le libellé du type de message.
   */
  const rawPreview = typeof record.preview === "string" ? record.preview : "";
  const kind = typeof record.kind === "string" ? record.kind : "";
  const preview = replyPreviewOf(kind, rawPreview);

  const rawAuthor = typeof record.author === "string" ? record.author.trim() : "";

  return {
    id,
    author: rawAuthor.length > 0 ? rawAuthor.slice(0, 60) : null,
    preview,
  };
}
export const MESSAGES_PAGE_SIZE = 50;

/**
 * Types qu'un CLIENT peut envoyer.
 *
 * `system` et `order_reference` sont produits par le serveur (événement de
 * commande, référence). `invoice` l'est aussi désormais : une facture est créée
 * par le VENDEUR via sa route dédiée, où les prix sont relus dans le catalogue
 * et les montants recalculés. Sans cela, n'importe qui pourrait fabriquer une
 * fausse demande de paiement avec un montant libre.
 */
export const CLIENT_MESSAGE_TYPES: readonly ChatMessageType[] = ["text", "image", "audio", "video"] as const;

/** Limites des médias du chat (protection du stockage et des performances). */
export const CHAT_MEDIA_LIMITS = {
  /** Durée maximale d'un message vocal. */
  audioMaxSeconds: parseAudioMaxSeconds(process.env.IBX_CHAT_AUDIO_MAX_SECONDS),
  /** Durée maximale d'un extrait vidéo. */
  videoMaxSeconds: 60,
  /** Poids maximal d'un vocal (AAC mono, compressé sur l'appareil). */
  audioMaxBytes: 10 * 1024 * 1024,
  /** Poids maximal d'un extrait vidéo. */
  videoMaxBytes: 25 * 1024 * 1024,
  /** Images et PDF (comportement inchangé). */
  imageMaxBytes: 8 * 1024 * 1024,
} as const;

/** Le média est-il un audio ? */
export function isAudioMime(mime: string): boolean {
  return mime.startsWith("audio/");
}

/** Le média est-il une vidéo ? */
export function isVideoMime(mime: string): boolean {
  return mime.startsWith("video/");
}

/** Durée lisible : « 0:07 », « 1:32 ». */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Bornes d'une facture : mêmes limites que le panier. */
export const INVOICE_LIMITS = {
  maxItems: 50,
  maxQuantityPerLine: 99,
  maxDescriptionLength: 300,
} as const;

export interface MessageInputValue {
  type: ChatMessageType;
  body: string | null;
  metadata: ChatMessageMetadata;
  attachments: ChatAttachment[];
}

export type ValidationResult<T> =
  | { ok: true; errors: []; value: T }
  | { ok: false; errors: string[]; value: null };

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.slice(0, max);
}

/** Montant monétaire : nombre fini, positif ou nul, arrondi à 2 décimales. */
function asAmount(value: unknown): number | null {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number < 0) return null;
  return Math.round(number * 100) / 100;
}

/** Date ISO valide, ou null — jamais une date inventée. */
function asIsoDate(value: unknown): string | null {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/* ─────────────────────────── Pièces jointes ─────────────────────────── */

export function validateAttachments(value: unknown): {
  attachments: ChatAttachment[];
  errors: string[];
} {
  const errors: string[] = [];
  const list = Array.isArray(value) ? value : [];

  if (list.length === 0) return { attachments: [], errors: ["Aucune pièce jointe."] };
  if (list.length > MAX_ATTACHMENTS_PER_MESSAGE) {
    return {
      attachments: [],
      errors: [`${MAX_ATTACHMENTS_PER_MESSAGE} images maximum par message.`],
    };
  }

  const attachments: ChatAttachment[] = [];
  for (const item of list) {
    const record = asRecord(item);
    const objectKey = typeof record?.objectKey === "string" ? record.objectKey.trim() : "";
    if (!isSafeObjectKey(objectKey)) {
      errors.push("Clé de fichier invalide.");
      continue;
    }

    const mimeType = normalizeMimeType(record?.mimeType);
    /*
     * Médias autorisés : images, PDF, et désormais VOCAUX et VIDÉOS du chat.
     * (Oubli corrigé : seul `image/*` et `application/pdf` passaient, donc un
     * vocal était refusé avec « Message refusé ».)
     */
    if (
      !mimeType.startsWith("image/") &&
      !mimeType.startsWith("audio/") &&
      !mimeType.startsWith("video/") &&
      mimeType !== "application/pdf"
    ) {
      errors.push("Formats acceptés : images, PDF, audio et vidéo.");
      continue;
    }

    /*
     * Taille : 0 = « inconnue du téléphone ». Le serveur la relit dans R2 juste
     * après (et applique alors la limite du type). Refuser ici bloquait tout
     * envoi vocal sur les appareils qui ne savent pas mesurer le fichier.
     */
    const size = Number(record?.sizeBytes);
    if (!Number.isFinite(size) || size < 0) {
      errors.push("Taille de fichier invalide.");
      continue;
    }

    const duration = Number(record?.durationSeconds);
    const waveform = record?.waveform;
    const waveformValid = mimeType.startsWith("audio/") && Array.isArray(waveform) &&
      waveform.length > 0 && waveform.length <= 32 &&
      waveform.every((sample) => typeof sample === "number" && Number.isFinite(sample) && sample >= 0 && sample <= 1);

    attachments.push({
      objectKey,
      mimeType,
      sizeBytes: Math.round(size),
      name: asText(record?.name, 120),
      width: Number.isFinite(Number(record?.width)) ? Math.round(Number(record?.width)) : null,
      height: Number.isFinite(Number(record?.height)) ? Math.round(Number(record?.height)) : null,
      ...(waveformValid ? { waveform: waveform as number[] } : {}),
      durationSeconds:
        Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null,
    });
  }

  return { attachments, errors };
}

/* ───────────────────────────── Factures ───────────────────────────── */

const INVOICE_STATUSES = ["sent", "declared", "paid", "cancelled", "expired"] as const;

/** Ligne de facture : quantité bornée, prix unitaire positif ou nul. */
function validateInvoiceItems(value: unknown): { items: ChatInvoiceItem[]; errors: string[] } {
  const errors: string[] = [];
  const list = Array.isArray(value) ? value : [];
  const items: ChatInvoiceItem[] = [];

  if (list.length === 0) return { items, errors: [] };
  if (list.length > INVOICE_LIMITS.maxItems) {
    return { items, errors: [`${INVOICE_LIMITS.maxItems} lignes maximum par facture.`] };
  }

  for (const entry of list) {
    const record = asRecord(entry);
    if (!record) {
      errors.push("Ligne de facture illisible.");
      continue;
    }

    const name = asText(record.name, 200);
    const quantity = Math.trunc(Number(record.quantity));
    const unitPrice = asAmount(record.unit_price ?? 0);

    if (!name) {
      errors.push("Une ligne de facture n'a pas de libellé.");
      continue;
    }
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > INVOICE_LIMITS.maxQuantityPerLine) {
      errors.push(`Quantité invalide pour « ${name} » (1 à ${INVOICE_LIMITS.maxQuantityPerLine}).`);
      continue;
    }
    if (unitPrice === null) {
      errors.push(`Prix unitaire invalide pour « ${name} ».`);
      continue;
    }

    items.push({
      product_id: asText(record.product_id, 64),
      name,
      quantity,
      unit_price: unitPrice,
    });
  }

  return { items, errors };
}

export function validateInvoice(value: unknown): { invoice: ChatInvoice | null; errors: string[] } {
  const record = asRecord(value);
  if (!record) return { invoice: null, errors: ["Facture illisible."] };

  const errors: string[] = [];

  const currency = (typeof record.currency === "string" ? record.currency : "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) errors.push("Devise de la facture invalide (3 lettres).");

  const productAmount = asAmount(record.product_amount);
  if (productAmount === null) errors.push("Montant produit invalide.");

  const deliveryFee = asAmount(record.delivery_fee ?? 0);
  const discount = asAmount(record.discount ?? 0);
  const additionalFee = asAmount(record.additional_fee ?? 0);
  if (deliveryFee === null || discount === null || additionalFee === null) {
    errors.push("Frais ou remise invalides.");
  }

  const totalAmount = asAmount(record.total_amount);
  if (totalAmount === null) errors.push("Total de la facture invalide.");

  // Cohérence arithmétique : un total incohérent est refusé (jamais corrigé en
  // silence — l'acheteur doit voir un montant exact).
  if (
    productAmount !== null &&
    deliveryFee !== null &&
    discount !== null &&
    additionalFee !== null &&
    totalAmount !== null
  ) {
    const expected = Math.round((productAmount + deliveryFee + additionalFee - discount) * 100) / 100;
    if (Math.abs(expected - totalAmount) > 0.01) {
      errors.push(`Total incohérent : attendu ${expected} ${currency}, reçu ${totalAmount}.`);
    }
  }

  const rawStatus = typeof record.status === "string" ? record.status.trim() : "sent";
  if (!(INVOICE_STATUSES as readonly string[]).includes(rawStatus)) {
    errors.push("Statut de facture inconnu.");
  }

  const itemsCheck = validateInvoiceItems(record.items);
  errors.push(...itemsCheck.errors);

  if (errors.length > 0) return { invoice: null, errors };

  return {
    invoice: {
      invoice_id: asText(record.invoice_id, 60),
      product_amount: productAmount as number,
      delivery_fee: deliveryFee as number,
      discount: discount as number,
      additional_fee: additionalFee as number,
      total_amount: totalAmount as number,
      currency,
      description: asText(record.description, INVOICE_LIMITS.maxDescriptionLength),
      status: rawStatus as ChatInvoice["status"],
      expires_at: asIsoDate(record.expires_at),
      items: itemsCheck.items,
      payment_method: CHAT_PAYMENT_METHODS.includes(record.payment_method as ChatPaymentMethod)
        ? (record.payment_method as ChatPaymentMethod)
        : null,
      payment_note: asText(record.payment_note, 200),
      order_id: asText(record.order_id, 64),
    },
    errors: [],
  };
}

/**
 * Calcule les montants d'une facture à partir de ses lignes.
 *
 * C'est LA source des montants : le vendeur choisit des produits et des
 * quantités, jamais un prix. `product_amount` est la somme des lignes, et le
 * total applique les frais et la remise — sans jamais devenir négatif.
 */
export function computeInvoiceTotals(input: {
  items: readonly ChatInvoiceItem[];
  deliveryFee: number;
  additionalFee: number;
  discount: number;
}): { productAmount: number; totalAmount: number } {
  const round = (value: number) => Math.round(value * 100) / 100;

  const productAmount = round(
    input.items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0),
  );
  const fees = round(Math.max(0, input.deliveryFee) + Math.max(0, input.additionalFee));
  const discount = round(Math.min(Math.max(0, input.discount), round(productAmount + fees)));

  return { productAmount, totalAmount: round(productAmount + fees - discount) };
}

/**
 * État affiché d'une facture : une facture `sent` dont l'échéance est passée est
 * présentée comme expirée — sans réécrire la base au moment de l'affichage.
 */
export function invoiceDisplayStatus(
  status: ChatInvoice["status"],
  expiresAt: string | null | undefined,
  now: Date = new Date(),
): ChatInvoice["status"] {
  if (status !== "sent" || !expiresAt) return status;
  const deadline = new Date(expiresAt);
  if (Number.isNaN(deadline.getTime())) return status;
  return deadline.getTime() < now.getTime() ? "expired" : status;
}

/* ───────────────────────── Message entrant ───────────────────────── */

/**
 * Valide le corps d'un message envoyé par un client.
 *
 * `system` et `order_reference` sont REFUSÉS : ce sont des messages produits par
 * le serveur (événement de commande, référence), jamais par un utilisateur.
 */
export function validateMessageInput(payload: unknown): ValidationResult<MessageInputValue> {
  const record = asRecord(payload);
  if (!record) return { ok: false, errors: ["Message illisible."], value: null };

  const type = (typeof record.type === "string" ? record.type : "text") as ChatMessageType;
  if (!CLIENT_MESSAGE_TYPES.includes(type)) {
    return {
      ok: false,
      errors: ["Type de message non autorisé (réservé au serveur)."],
      value: null,
    };
  }

  const errors: string[] = [];
  const metadata: ChatMessageMetadata = {};
  let attachments: ChatAttachment[] = [];

  const body = asText(record.body, MAX_MESSAGE_LENGTH);
  if (typeof record.body === "string" && record.body.trim().length > MAX_MESSAGE_LENGTH) {
    errors.push(`Message trop long (${MAX_MESSAGE_LENGTH} caractères maximum).`);
  }

  if (type === "text") {
    if (!body) errors.push("Le message est vide.");
  }

  if (type === "image") {
    const checked = validateAttachments(record.attachments);
    attachments = checked.attachments;
    errors.push(...checked.errors);
    if (attachments.length > 0) metadata.attachments = attachments;
  }

  /*
   * VOCAL ET VIDÉO : le média EST le message. Le serveur revérifie le type réel
   * et le poids, puis refuse tout dépassement avec un motif lisible (jamais un
   * envoi silencieusement tronqué).
   */
  if (type === "audio" || type === "video") {
    const checked = validateAttachments(record.attachments);
    const media = checked.attachments.slice(0, 1);
    errors.push(...checked.errors);

    if (media.length === 0) {
      errors.push(type === "audio" ? "Aucun fichier audio reçu." : "Aucune vidéo reçue.");
    } else {
      const file = media[0];
      const validKind =
        type === "audio" ? isAudioMime(file.mimeType) : isVideoMime(file.mimeType);
      if (!validKind) {
        errors.push(
          type === "audio"
            ? "Format audio non accepté (m4a, mp3, ogg ou webm)."
            : "Format vidéo non accepté (mp4, mov ou webm).",
        );
      }

      const maxBytes =
        type === "audio" ? CHAT_MEDIA_LIMITS.audioMaxBytes : CHAT_MEDIA_LIMITS.videoMaxBytes;
      if (file.sizeBytes > maxBytes) {
        errors.push(
          type === "audio"
            ? "Message vocal trop lourd (10 Mo maximum)."
            : "Extrait vidéo trop lourd (25 Mo maximum).",
        );
      }

      const duration = Number(record.durationSeconds);
      const maxSeconds =
        type === "audio" ? CHAT_MEDIA_LIMITS.audioMaxSeconds : CHAT_MEDIA_LIMITS.videoMaxSeconds;
      if (Number.isFinite(duration) && duration > maxSeconds) {
        errors.push(
          type === "audio"
            ? `Message vocal trop long (${CHAT_MEDIA_LIMITS.audioMaxSeconds} s maximum).`
            : `Extrait vidéo trop long (${CHAT_MEDIA_LIMITS.videoMaxSeconds} s maximum).`,
        );
      }

      metadata.attachments = [
        {
          ...file,
          durationSeconds: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null,
        },
      ];
      attachments = metadata.attachments;
    }
  }

  /*
   * RÉPONSE CITÉE : on ne fait confiance ni au texte ni à l'auteur envoyés par
   * le client — l'aperçu est borné ici, et le serveur revérifie que le message
   * cité appartient bien au fil (`sendMessage`).
   */
  const replyTo = validateReplyReference(record.replyTo);
  if (replyTo) metadata.replyTo = replyTo;

  // `invoice` n'est pas traité ici : une facture n'est jamais construite par le
  // client (voir `CLIENT_MESSAGE_TYPES`), mais par la route du vendeur qui relit
  // les prix du catalogue.

  if (errors.length > 0) return { ok: false, errors, value: null };

  return { ok: true, errors: [], value: { type, body, metadata, attachments } };
}

/* ───────────────────────── Affichage ───────────────────────── */

/** Aperçu court d'un message pour la liste des conversations. */
export function buildMessagePreview(message: Pick<ChatMessage, "type" | "body" | "metadata">): string {
  switch (message.type) {
    case "image": {
      const count = message.metadata.attachments?.length ?? 0;
      return count > 1 ? `📷 ${count} photos` : "📷 Photo";
    }
    case "audio": {
      const seconds = message.metadata.attachments?.[0]?.durationSeconds ?? null;
      return seconds ? `🎤 Message vocal (${formatDuration(seconds)})` : "🎤 Message vocal";
    }
    case "video":
      return "🎬 Vidéo";
    case "invoice":
      return "🧾 Facture";
    case "order_reference":
      return "📦 Commande";
    case "system":
      return message.body ?? "Événement";
    default: {
      const text = (message.body ?? "").replace(/\s+/g, " ").trim();
      return text.length > 90 ? `${text.slice(0, 89)}…` : text;
    }
  }
}

/**
 * Nombre de messages non lus d'une conversation pour UN participant.
 *
 * `lastReadAt` null = le fil n'a jamais été ouvert : tout ce qui vient de
 * l'autre côté est non lu.
 */
export function countUnread(
  messages: readonly Pick<ChatMessage, "senderId" | "createdAt">[],
  viewerId: string,
  lastReadAt: string | null,
): number {
  const threshold = lastReadAt ? new Date(lastReadAt).getTime() : 0;

  return messages.filter((message) => {
    if (message.senderId === null || message.senderId === viewerId) return false;
    const at = new Date(message.createdAt).getTime();
    return Number.isFinite(at) ? at > threshold : false;
  }).length;
}

/**
 * Ordre de LECTURE d'un fil : `created_at` puis `id` (départage stable).
 *
 * Les horodatages de `messages` sont à la milliseconde : deux messages peuvent
 * partager le même instant (envoi en rafale, deux appareils). Sans départage sur
 * `id`, l'ordre d'affichage dépendait de celui du tableau — donc de l'ordre
 * d'arrivée des requêtes : le fil « sautait » d'un rendu à l'autre.
 */
export function compareMessages(
  a: Pick<ChatMessage, "createdAt" | "id">,
  b: Pick<ChatMessage, "createdAt" | "id">,
): number {
  const at = Date.parse(a.createdAt);
  const bt = Date.parse(b.createdAt);
  if (Number.isFinite(at) && Number.isFinite(bt) && at !== bt) return at - bt;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/** Trie une liste de messages dans l'ordre de lecture (copie, jamais en place). */
export function sortMessages(messages: readonly ChatMessage[]): ChatMessage[] {
  return [...messages].sort(compareMessages);
}

/** La liste est-elle déjà dans l'ordre de lecture ? */
export function isSortedMessages(messages: readonly ChatMessage[]): boolean {
  for (let index = 1; index < messages.length; index += 1) {
    if (compareMessages(messages[index - 1], messages[index]) > 0) return false;
  }
  return true;
}

/**
 * Ordre garanti SANS copie quand c'est déjà le cas.
 * L'identité de la référence est conservée : un sondage qui n'apporte rien ne
 * provoque donc aucun rendu supplémentaire.
 */
export function orderedMessages(messages: readonly ChatMessage[]): ChatMessage[] {
  return isSortedMessages(messages) ? (messages as ChatMessage[]) : sortMessages(messages);
}

/**
 * Fusionne des messages reçus dans le fil affiché, SANS DOUBLON **et dans
 * l'ordre de lecture**.
 *
 * Deux raisons, l'une et l'autre constatées en production :
 *
 *  1. TEMPS RÉEL — un message envoyé arrive par deux chemins (réponse de l'envoi
 *     et événement Realtime) : sans fusion, il s'afficherait deux fois.
 *  2. POSITION — l'ancienne version ajoutait `incoming` à la FIN du tableau.
 *     Modifier ou supprimer un message ancien le renvoyait donc à la dernière
 *     position : un ancien message « prenait la place » des nouveaux. Le tri
 *     rend la position dépendante de l'horodatage, jamais de l'ordre d'appel.
 */
export function mergeMessages(
  current: readonly ChatMessage[],
  incoming: readonly ChatMessage[],
): ChatMessage[] {
  if (incoming.length === 0) return orderedMessages(current);

  // Les doublons internes à `incoming` sont filtrés aussi : une liste déjà
  // abîmée est réparée au passage, pas propagée.
  const known = new Set(current.map((message) => message.id));
  const fresh: ChatMessage[] = [];

  for (const message of incoming) {
    if (known.has(message.id)) continue;
    known.add(message.id);
    fresh.push(message);
  }

  /* Rien de neuf : on rend la MÊME référence (aucun rendu inutile). */
  if (fresh.length === 0) return orderedMessages(current);

  return sortMessages([...current, ...fresh]);
}


/**
 * Total des messages non lus, tous fils confondus.
 *
 * Sert aux pastilles de l'en-tête : le chiffre affiché est la somme des
 * compteurs calculés par le serveur, jamais un compteur local qui dériverait.
 */
export function totalUnread(
  conversations: readonly Pick<ConversationSummary, "unreadCount">[],
): number {
  return conversations.reduce((sum, item) => {
    const value = Number(item.unreadCount);
    return sum + (Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0);
  }, 0);
}

/** Aperçu complet d'une conversation à partir de son dernier message. */
export function buildConversationPreview(
  message: Pick<ChatMessage, "type" | "body" | "metadata" | "createdAt" | "senderId"> | null,
  viewerId: string,
): ConversationPreview | null {
  if (!message) return null;
  return {
    type: message.type,
    body: buildMessagePreview(message),
    at: message.createdAt,
    mine: message.senderId === viewerId,
  };
}
