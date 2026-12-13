"use client";

/**
 * IBXpress – Chat marketplace : client HTTP du navigateur.
 *
 * Le web n'accède JAMAIS directement aux tables : tout passe par `/api/chat/*`,
 * avec le jeton de session. L'application mobile interroge ces MÊMES routes —
 * un seul backend, deux interfaces.
 *
 * Aucune fonction ne lève d'exception : chaque appel renvoie `{ ok, … }` avec un
 * message affichable, pour que l'interface distingue clairement chargement,
 * vide et erreur.
 */

import { refreshAccessToken } from "../auth/accessToken";
import { getAccessToken } from "../delivery/clientApi";
import { uploadToStorage } from "../storage/clientUpload";
import type {
  ChatAttachment,
  ChatInvoiceView,
  ChatMessage,
  ChatPaymentMethod,
  ConversationDetail,
  ConversationSummary,
} from "./types";

export type { ChatAttachment, ChatInvoiceView, ChatMessage, ConversationDetail, ConversationSummary };

function messageFrom(payload: unknown, fallback: string): string {
  if (typeof payload === "object" && payload !== null) {
    const record = payload as { error?: unknown; details?: unknown };
    const error = typeof record.error === "string" ? record.error : "";
    const details = Array.isArray(record.details)
      ? ` ${record.details.filter((item) => typeof item === "string").join(" · ")}`
      : "";
    if (error.length > 0) return `${error}${details}`.trim();
  }
  return fallback;
}

interface ApiResult<T> {
  ok: boolean;
  data: T | null;
  error: string | null;
  status: number;
}

async function call<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  const token = await getAccessToken();
  if (!token) {
    return { ok: false, data: null, error: "Connectez-vous pour discuter avec le vendeur.", status: 401 };
  }

  const headers: HeadersInit = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  const send = (authHeaders: HeadersInit): Promise<Response> =>
    fetch(path, {
      method: init.method ?? "GET",
      headers: authHeaders,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });

  try {
    let response = await send(headers);

    /*
     * 401 avec une session valide : le jeton a expiré pendant une veille de
     * l'onglet. On renouvelle une seule fois, puis on rejoue la requête.
     */
    if (response.status === 401) {
      const refreshed = await refreshAccessToken();
      if (refreshed && refreshed !== token) {
        response = await send({ ...headers, Authorization: `Bearer ${refreshed}` });
      }
    }

    const payload = await response.json().catch(() => null);
    const data = (payload as { data?: T } | null)?.data ?? null;

    if (!response.ok || (payload as { ok?: boolean } | null)?.ok !== true) {
      return {
        ok: false,
        data: null,
        error: messageFrom(payload, `Erreur ${response.status}.`),
        status: response.status,
      };
    }

    return { ok: true, data, error: null, status: response.status };
  } catch {
    return { ok: false, data: null, error: "Serveur injoignable.", status: 0 };
  }
}

/* ─────────────────────────── Conversations ─────────────────────────── */

export async function fetchConversations(): Promise<ApiResult<{ conversations: ConversationSummary[] }>> {
  if (!(await getAccessToken())) {
    return { ok: true, data: { conversations: [] }, error: null, status: 200 };
  }
  return call<{ conversations: ConversationSummary[] }>("/api/chat/conversations");
}

/** Retrouve (ou crée) la conversation acheteur + vendeur + produit. */
export async function openConversation(params: {
  sellerId?: string | null;
  productId?: string | null;
  /** Variante choisie sur la fiche (affichée sur la carte produit du fil). */
  productVariantId?: string | null;
  /** Image choisie sur la fiche (photo exacte dont on parle). */
  selectedImage?: string | null;
  buyerId?: string | null;
}): Promise<ApiResult<{ conversation: { id: string } }>> {
  return call<{ conversation: { id: string } }>("/api/chat/conversations", {
    method: "POST",
    body: {
      sellerId: params.sellerId ?? null,
      productId: params.productId ?? null,
      productVariantId: params.productVariantId ?? null,
      selectedImage: params.selectedImage ?? null,
      buyerId: params.buyerId ?? null,
    },
  });
}

export async function fetchConversation(
  conversationId: string,
): Promise<ApiResult<{ conversation: ConversationDetail }>> {
  return call<{ conversation: ConversationDetail }>(
    `/api/chat/conversations/${encodeURIComponent(conversationId)}`,
  );
}

export async function fetchMessages(
  conversationId: string,
  options: { after?: string | null; before?: string | null; limit?: number; days?: number } = {},
): Promise<
  ApiResult<{
    messages: ChatMessage[];
    nextCursor?: string | null;
    hasMore?: boolean;
    oldestAt?: string | null;
    windowDays?: number;
  }>
> {
  const search = new URLSearchParams();
  if (options.after) search.set("after", options.after);
  if (options.before) search.set("before", options.before);
  if (options.limit) search.set("limit", String(options.limit));
  if (options.days) search.set("days", String(options.days));
  const suffix = search.toString().length > 0 ? `?${search.toString()}` : "";

  return call<{
    messages: ChatMessage[];
    nextCursor?: string | null;
    hasMore?: boolean;
    oldestAt?: string | null;
    windowDays?: number;
  }>(`/api/chat/conversations/${encodeURIComponent(conversationId)}/messages${suffix}`);
}

/**
 * TÉLÉVERSE UN MÉDIA (vocal ou vidéo) dans le fil.
 * Même tunnel que les images : autorisation signée côté serveur, puis envoi
 * DIRECT du fichier vers R2 (avec relais si le CORS du bucket privé bloque).
 */
export async function uploadChatMedia(
  conversationId: string,
  file: File,
): Promise<{ ok: boolean; attachment?: ChatAttachment; reason?: string }> {
  const result = await uploadToStorage({
    file,
    scope: "chat_attachment",
    conversationId,
    skipRegister: true,
  });

  if (!result.ok || !result.objectKey) {
    return { ok: false, reason: result.reason ?? "Envoi du média impossible." };
  }

  return {
    ok: true,
    attachment: {
      objectKey: result.objectKey,
      mimeType: result.mimeType ?? file.type,
      sizeBytes: result.sizeBytes ?? file.size,
      name: file.name ?? null,
    },
  };
}

/** ENVOIE un message dont le média est déjà dans le stockage privé. */
export async function sendMediaMessage(
  conversationId: string,
  input: {
    kind: "audio" | "video";
    attachment: ChatAttachment;
    durationSeconds: number | null;
  },
): Promise<ApiResult<{ message: ChatMessage }>> {
  return call<{ message: ChatMessage }>(
    `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: "POST",
      body: {
        type: input.kind,
        attachments: [input.attachment],
        durationSeconds: input.durationSeconds,
      },
    },
  );
}

/** MODIFIE le texte d'un de mes messages (le serveur vérifie l'auteur). */
export async function editChatMessage(
  conversationId: string,
  messageId: string,
  body: string,
): Promise<ApiResult<{ message: ChatMessage }>> {
  return call<{ message: ChatMessage }>(
    `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
    { method: "PATCH", body: { body } },
  );
}

/** SUPPRIME (logiquement) un de mes messages : la ligne reste en base. */
export async function deleteChatMessage(
  conversationId: string,
  messageId: string,
): Promise<ApiResult<{ message: ChatMessage }>> {
  return call<{ message: ChatMessage }>(
    `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
    { method: "DELETE" },
  );
}

export interface ReplyPayload {
  id: string;
  author: string | null;
  preview: string;
  /** Type du message cité : permet un aperçu lisible pour un vocal/photo. */
  kind?: string;
}

export async function sendChatMessage(
  conversationId: string,
  payload:
    | { type: "text"; body: string; replyTo?: ReplyPayload }
    | {
        type: "image";
        attachments: ChatAttachment[];
        body?: string | null;
        replyTo?: ReplyPayload;
      }
    | { type: "invoice"; invoice: Record<string, unknown> },
): Promise<ApiResult<{ message: ChatMessage }>> {
  return call<{ message: ChatMessage }>(
    `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
    { method: "POST", body: payload },
  );
}

export async function markConversationRead(
  conversationId: string,
): Promise<ApiResult<{ readAt: string }>> {
  return call<{ readAt: string }>(
    `/api/chat/conversations/${encodeURIComponent(conversationId)}/read`,
    { method: "POST" },
  );
}

/* ───────────────────────────── Factures ───────────────────────────── */

/** Factures d'un fil, avec leur ÉTAT COURANT (jamais un état figé du message). */
export async function fetchInvoices(
  conversationId: string,
): Promise<ApiResult<{ invoices: ChatInvoiceView[] }>> {
  return call<{ invoices: ChatInvoiceView[] }>(
    `/api/chat/conversations/${encodeURIComponent(conversationId)}/invoices`,
  );
}

export interface InvoiceDraftItem {
  productId: string;
  quantity: number;
}

/**
 * Envoi d'une facture par le VENDEUR.
 * Aucun prix n'est transmis : le serveur relit le catalogue et calcule le total.
 */
export async function createInvoice(
  conversationId: string,
  draft: {
    items: InvoiceDraftItem[];
    deliveryFee: number;
    additionalFee: number;
    discount: number;
    description: string | null;
    currency?: string | null;
    /** Précise « à encaisser à la remise » (espèces à la livraison). */
    paymentMethod?: "cash_on_delivery" | null;
  },
): Promise<ApiResult<{ invoice: ChatInvoiceView }>> {
  return call<{ invoice: ChatInvoiceView }>(
    `/api/chat/conversations/${encodeURIComponent(conversationId)}/invoices`,
    { method: "POST", body: draft },
  );
}

/**
 * Transitions d'une facture :
 *   * `declare` → le client annonce son paiement (moyen choisi) ;
 *   * `confirm` → le vendeur confirme la réception (commande réelle créée) ;
 *   * `cancel`  → annulation par l'un des deux.
 */
export async function invoiceAction(
  invoiceId: string,
  action: "wallet" | "confirm" | "cancel",
  options: {
    paymentMethod?: ChatPaymentMethod;
    note?: string | null;
    /**
     * Adresse de livraison — OBLIGATOIRE pour `declare` : soit une adresse
     * enregistrée (`addressId`), soit une adresse saisie (`address`).
     */
    addressId?: string | null;
    address?: Record<string, unknown> | null;
    /**
     * Montant payé DANS LA DEVISE DU CLIENT (`paidCurrency`).
     *
     * La facture est libellée en FCFA ; le client règle l'équivalent qu'il lit
     * (ex. 3,21 $ pour 2 000 FCFA). Le serveur convertit et reconnaît
     * l'équivalence, arrondi compris.
     */
    paidAmount?: number | null;
    paidCurrency?: string | null;
  } = {},
): Promise<ApiResult<{ invoice: ChatInvoiceView; orderId?: string }>> {
  return call<{ invoice: ChatInvoiceView; orderId?: string }>(
    `/api/chat/invoices/${encodeURIComponent(invoiceId)}`,
    {
      method: "POST",
      body: {
        action,
        paymentMethod: options.paymentMethod ?? null,
        note: options.note ?? null,
        addressId: options.addressId ?? null,
        address: options.address ?? null,
        paidAmount: options.paidAmount ?? null,
        paidCurrency: options.paidCurrency ?? null,
      },
    },
  );
}

/* ─────────────────────────── Pièces jointes ─────────────────────────── */

/** Envoie une image dans le fil (stockage privé, dossier de la conversation). */
export async function uploadChatImage(
  conversationId: string,
  file: File,
): Promise<{ ok: boolean; attachment?: ChatAttachment; reason?: string }> {
  const result = await uploadToStorage({
    file,
    scope: "chat_attachment",
    conversationId,
    skipRegister: true,
  });

  if (!result.ok || !result.objectKey) {
    return { ok: false, reason: result.reason ?? "Envoi de l'image impossible." };
  }

  return {
    ok: true,
    attachment: {
      objectKey: result.objectKey,
      mimeType: result.mimeType ?? file.type,
      sizeBytes: result.sizeBytes ?? file.size,
      name: file.name ?? null,
    },
  };
}

/**
 * URL SIGNÉE d'une image de conversation (5 minutes).
 * Les images vivent dans le bucket privé : le serveur vérifie l'appartenance du
 * fil avant de signer, et le client affiche l'URL obtenue.
 */
export async function fetchAttachmentUrl(objectKey: string): Promise<string | null> {
  const result = await call<{ url: string }>(
    `/api/chat/attachments?key=${encodeURIComponent(objectKey)}`,
  );
  return result.ok ? (result.data?.url ?? null) : null;
}

export async function downloadInvoiceReceipt(invoiceId: string): Promise<void> {
  const token = await getAccessToken();
  if (!token) throw new Error("Connectez-vous pour obtenir le reçu.");
  const response = await fetch("/api/chat/invoices/" + encodeURIComponent(invoiceId) + "/receipt", {
    headers: { Authorization: "Bearer " + token },
  });
  if (!response.ok) throw new Error("Reçu indisponible. Vérifiez l’état de la commande.");
  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = "recu-ibxpress-" + invoiceId.slice(0, 8) + ".pdf";
  link.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
}

export async function syncChatReceipts(conversationId: string, body: { delivered: string[]; read: string[]; check: string[] }) {
  return call<{ receipts: Record<string, { deliveredAt: string | null; readAt: string | null }> }>(
    "/api/chat/conversations/" + encodeURIComponent(conversationId) + "/receipts",
    { method: "POST", body },
  );
}

export function fetchChatPairHistory(conversationId: string) {
  return call<{ history: import("./service").PairHistory }>(
    "/api/chat/conversations/" + encodeURIComponent(conversationId) + "/history",
  );
}
