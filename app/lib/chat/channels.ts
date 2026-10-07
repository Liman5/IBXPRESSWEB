/**
 * IBXpress – Chat : canaux externes (WhatsApp…), SERVEUR UNIQUEMENT.
 *
 * Le chat interne fonctionne sans aucun compte externe. Ce module est le SEUL
 * endroit qui parle à un fournisseur : brancher WhatsApp demain ne demandera donc
 * aucune modification des écrans ni du service de conversation.
 *
 * RÈGLE ABSOLUE : sans configuration, rien ne part. Un canal non configuré est
 * `skipped` avec un motif lisible — jamais un faux « envoyé ». Aucune clé n'est
 * écrite dans le code : tout vient de l'environnement du serveur.
 */

export type ChatChannelName = "internal" | "whatsapp" | "email" | "sms" | "other";

export interface ChannelDispatchResult {
  ok: boolean;
  status: "sent" | "skipped" | "failed";
  /** Motif lisible, affiché tel quel dans les journaux. */
  reason: string;
  /** Référence renvoyée par le fournisseur, quand il y en a une. */
  providerReference?: string | null;
}

export interface OutgoingChannelMessage {
  conversationId: string;
  channel: ChatChannelName;
  /** Identifiant du fil chez le fournisseur (numéro E.164 pour WhatsApp). */
  externalThreadId: string | null;
  /** Nom de la personne qui écrit (affiché au destinataire externe). */
  authorLabel: string;
  body: string;
}

const WHATSAPP_API_VERSION = process.env.WHATSAPP_API_VERSION ?? "v21.0";

/** Configuration WhatsApp : absente par défaut — aucun envoi ne peut partir. */
export function whatsappConfig(): {
  configured: boolean;
  token: string | null;
  phoneNumberId: string | null;
  reason: string;
} {
  const token = (process.env.WHATSAPP_ACCESS_TOKEN ?? "").trim();
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID ?? "").trim();

  if (token.length === 0 || phoneNumberId.length === 0) {
    return {
      configured: false,
      token: null,
      phoneNumberId: null,
      reason:
        "Canal WhatsApp non configuré : définissez WHATSAPP_ACCESS_TOKEN et WHATSAPP_PHONE_NUMBER_ID sur le serveur.",
    };
  }

  return { configured: true, token, phoneNumberId, reason: "" };
}

/** Numéro au format international exigé par WhatsApp (chiffres uniquement). */
export function normalizeWhatsappNumber(value: string | null): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/[^\d]/g, "");
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

async function sendWhatsapp(message: OutgoingChannelMessage): Promise<ChannelDispatchResult> {
  const config = whatsappConfig();
  if (!config.configured) {
    return { ok: false, status: "skipped", reason: config.reason };
  }

  const to = normalizeWhatsappNumber(message.externalThreadId);
  if (!to) {
    return {
      ok: false,
      status: "skipped",
      reason: "Aucun numéro WhatsApp valide n'est associé à cette conversation.",
    };
  }

  try {
    const response = await fetch(
      `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${config.phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "text",
          text: { preview_url: false, body: message.body.slice(0, 4096) },
        }),
      },
    );

    const payload = (await response.json().catch(() => null)) as
      | { messages?: { id?: string }[]; error?: { message?: string } }
      | null;

    if (!response.ok) {
      return {
        ok: false,
        status: "failed",
        reason: payload?.error?.message ?? `WhatsApp a refusé l'envoi (${response.status}).`,
      };
    }

    return {
      ok: true,
      status: "sent",
      reason: "Message transmis à WhatsApp.",
      providerReference: payload?.messages?.[0]?.id ?? null,
    };
  } catch (error) {
    return {
      ok: false,
      status: "failed",
      reason: error instanceof Error ? error.message : "Envoi WhatsApp impossible.",
    };
  }
}

/**
 * Transmet un message au canal externe de la conversation.
 *
 * Le canal `internal` n'a rien à transmettre : c'est le cas normal aujourd'hui.
 * Une erreur de fournisseur ne fait JAMAIS échouer l'enregistrement du message
 * dans IBXpress — le message reste visible dans le fil.
 */
export async function dispatchToExternalChannel(
  message: OutgoingChannelMessage,
): Promise<ChannelDispatchResult> {
  if (message.channel === "internal") {
    return { ok: true, status: "skipped", reason: "Conversation interne : aucun envoi externe." };
  }

  if (message.channel === "whatsapp") {
    const result = await sendWhatsapp(message);
    if (!result.ok) {
      console.warn(`[chat] WhatsApp ${result.status} : ${result.reason}`);
    }
    return result;
  }

  return {
    ok: false,
    status: "skipped",
    reason: `Canal « ${message.channel} » non pris en charge pour le moment.`,
  };
}
