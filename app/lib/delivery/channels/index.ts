/**
 * IBXpress – Notifications : adapters de canaux (SERVEUR UNIQUEMENT, §35).
 *
 * Même philosophie que `MapsProvider` et `DeliveryProvider` : un canal sans clé
 * serveur renvoie `skipped` avec un motif explicite. **Aucun faux « envoyé ».**
 *
 * Variables d'environnement reconnues (toutes côté serveur) :
 *   NOTIFICATION_EMAIL_FROM        adresse d'expédition (obligatoire avec Resend)
 *   RESEND_API_KEY                 clé Resend (e-mail)
 *   NOTIFICATION_SMS_WEBHOOK_URL   webhook SMS générique
 *   NOTIFICATION_PUSH_WEBHOOK_URL  webhook push générique (OneSignal, Expo…)
 *   NOTIFICATION_WEBHOOK_TOKEN     jeton Bearer optionnel pour les webhooks
 */

import { NOTIFICATION_CHANNELS, type NotificationChannel } from "../notificationPolicy";

export interface ChannelPayload {
  to: string;
  title: string;
  body: string;
  metadata?: Record<string, unknown>;
}

export interface ChannelResult {
  status: "sent" | "skipped" | "failed";
  reason?: string;
  /** Renseigné uniquement si le prestataire a réellement accepté l'envoi. */
  providerReference?: string;
}

function readEnv(name: string): string {
  const value = process.env[name];
  return typeof value === "string" ? value.trim() : "";
}

/* ─────────────────────────────── In-app (§35) ───────────────────────────── */

function dispatchInApp(): ChannelResult {
  // La notification in-app EST la ligne en base : rien à envoyer.
  return { status: "sent" };
}

/* ─────────────────────────────── E-mail ────────────────────────────────── */

async function dispatchEmail(payload: ChannelPayload): Promise<ChannelResult> {
  const apiKey = readEnv("RESEND_API_KEY");
  const from = readEnv("NOTIFICATION_EMAIL_FROM");

  if (apiKey.length === 0 || from.length === 0) {
    return {
      status: "skipped",
      reason:
        "Canal e-mail non configuré (RESEND_API_KEY / NOTIFICATION_EMAIL_FROM absents) : aucun e-mail n'a été envoyé.",
    };
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from,
        to: payload.to,
        subject: payload.title,
        text: payload.body,
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      return {
        status: "failed",
        reason: `Le prestataire e-mail a refusé l'envoi (HTTP ${response.status}).`.concat(
          detail ? ` ${detail.slice(0, 200)}` : "",
        ),
      };
    }

    const data = (await response.json().catch(() => ({}))) as { id?: string };
    return { status: "sent", providerReference: data.id };
  } catch (error) {
    return {
      status: "failed",
      reason: `Envoi e-mail impossible : ${
        error instanceof Error ? error.message : "erreur inconnue"
      }`,
    };
  }
}

/* ───────────────────────────── Webhook générique ───────────────────────── */

async function dispatchWebhook(
  channel: "sms" | "push",
  payload: ChannelPayload,
  urlEnv: string,
): Promise<ChannelResult> {
  const url = readEnv(urlEnv);

  if (url.length === 0) {
    return {
      status: "skipped",
      reason: `Canal ${channel} non configuré (${urlEnv} absent) : aucun message n'a été envoyé.`,
    };
  }

  const token = readEnv("NOTIFICATION_WEBHOOK_TOKEN");

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token.length > 0 ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        channel,
        to: payload.to,
        title: payload.title,
        body: payload.body,
        metadata: payload.metadata ?? {},
      }),
    });

    if (!response.ok) {
      return {
        status: "failed",
        reason: `Le webhook ${channel} a répondu HTTP ${response.status}.`,
      };
    }

    const data = (await response.json().catch(() => ({}))) as {
      id?: string;
      reference?: string;
    };
    return { status: "sent", providerReference: data.reference ?? data.id };
  } catch (error) {
    return {
      status: "failed",
      reason: `Envoi ${channel} impossible : ${
        error instanceof Error ? error.message : "erreur inconnue"
      }`,
    };
  }
}

/* ─────────────────────────────── Routage ───────────────────────────────── */

export async function dispatchChannel(
  channel: NotificationChannel,
  payload: ChannelPayload,
): Promise<ChannelResult> {
  switch (channel) {
    case NOTIFICATION_CHANNELS.IN_APP:
      return dispatchInApp();
    case NOTIFICATION_CHANNELS.EMAIL:
      return dispatchEmail(payload);
    case NOTIFICATION_CHANNELS.SMS:
      return dispatchWebhook("sms", payload, "NOTIFICATION_SMS_WEBHOOK_URL");
    case NOTIFICATION_CHANNELS.PUSH:
      return dispatchWebhook("push", payload, "NOTIFICATION_PUSH_WEBHOOK_URL");
    default:
      return { status: "skipped", reason: "Canal inconnu." };
  }
}

/** État réel des canaux, affiché tel quel dans l'interface (§35, §34). */
export function describeChannels(): Array<{
  channel: NotificationChannel;
  configured: boolean;
  note: string;
}> {
  const emailConfigured =
    readEnv("RESEND_API_KEY").length > 0 && readEnv("NOTIFICATION_EMAIL_FROM").length > 0;
  const smsConfigured = readEnv("NOTIFICATION_SMS_WEBHOOK_URL").length > 0;
  const pushConfigured = readEnv("NOTIFICATION_PUSH_WEBHOOK_URL").length > 0;

  return [
    {
      channel: NOTIFICATION_CHANNELS.IN_APP,
      configured: true,
      note: "Toujours actif (cloche dans l'application).",
    },
    {
      channel: NOTIFICATION_CHANNELS.EMAIL,
      configured: emailConfigured,
      note: emailConfigured
        ? "E-mail configuré (Resend)."
        : "Non configuré : aucun e-mail n'est envoyé tant que la clé serveur n'est pas fournie.",
    },
    {
      channel: NOTIFICATION_CHANNELS.SMS,
      configured: smsConfigured,
      note: smsConfigured
        ? "SMS configurés via webhook."
        : "Non configuré : aucun SMS n'est envoyé tant qu'aucun fournisseur n'est branché.",
    },
    {
      channel: NOTIFICATION_CHANNELS.PUSH,
      configured: pushConfigured,
      note: pushConfigured
        ? "Push configuré via webhook."
        : "Non configuré : aucune notification push n'est envoyée (clés VAPID/OneSignal requises).",
    },
  ];
}
