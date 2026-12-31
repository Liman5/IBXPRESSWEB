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
  deviceId?: string;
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

/**
 * Catégorie métier → canal Android (créés par l'application mobile).
 *
 * POURQUOI : depuis Android 8, une notification appartient à un canal. Sans
 * `channelId`, Expo/FCM la place dans le canal par défaut : les canaux
 * « messages » (discret) et « marketing » (silencieux) devenaient alors inutiles,
 * et une promotion pouvait sonner comme une commande.
 */
export function androidChannelForCategory(category: unknown): "default_v2" | "messages_v2" | "marketing" {
  const key = typeof category === "string" ? category.trim().toLowerCase() : "";

  if (key === "communication" || key === "support") return "messages_v2";
  if (
    key === "promotions" ||
    key === "recommendations" ||
    key === "product_alerts" ||
    key === "followed_sellers" ||
    key === "system"
  ) {
    return "marketing";
  }
  return "default_v2";
}

/**
 * Priorité Expo : `high` réveille l'écran et autorise la bannière (heads-up).
 * Toutes les catégories « importantes » la reçoivent, chat compris.
 */
export function expoPriorityForCategory(category: unknown, level?: unknown): "default" | "high" {
  const key = typeof category === "string" ? category.trim().toLowerCase() : "";
  if (typeof level === "string" && level.toLowerCase() === "critical") return "high";
  if (
    key === "payment" ||
    key === "security" ||
    key === "commerce" ||
    key === "delivery" ||
    key === "communication" ||
    key === "support"
  ) {
    return "high";
  }
  return "default";
}

/* ─────────────────────────── Push (Expo, §35) ──────────────────────────── */

/**
 * Jetons Expo des appareils de l'utilisateur (migration 31). Lecture en base :
 * aucune clé n'est nécessaire, l'API Expo Push étant publique.
 */
async function loadPushTokens(userId: string,deviceId?:string): Promise<string[]> {
  const { createServiceClient } = await import("../../supabaseServer");
  const supabase = createServiceClient();

  const query = supabase
    .from("push_tokens")
    .select("token")
    .eq("user_id", userId)
    .eq("is_active", true);
  const {data,error}=await (deviceId?query.eq("id",deviceId).eq("platform","android"):query);

  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<{ token: string }>).map((row) => row.token);
}

async function deactivatePushToken(token: string): Promise<void> {
  try {
    const { createServiceClient } = await import("../../supabaseServer");
    const supabase = createServiceClient();
    await supabase.from("push_tokens").update({ is_active: false }).eq("token", token);
  } catch {
    // Sans conséquence : le jeton sera simplement retenté plus tard.
  }
}

/**
 * Envoi push réel via l'API publique Expo (`https://exp.host/--/api/v2/push/send`).
 * Aucune clé secrète : le jeton de l'appareil suffit. Un appareil désinstallé est
 * désactivé automatiquement (`DeviceNotRegistered`).
 */
async function dispatchPush(payload: ChannelPayload): Promise<ChannelResult> {
  let tokens: string[] = [];
  try {
    tokens = await loadPushTokens(payload.to,payload.deviceId);
  } catch (error) {
    return {
      status: "skipped",
      reason: `Jetons push illisibles (${error instanceof Error ? error.message : "erreur inconnue"}) : aucun push envoyé.`,
    };
  }

  if (tokens.length === 0) {
    const webhookConfigured = readEnv("NOTIFICATION_PUSH_WEBHOOK_URL").length > 0;
    if (webhookConfigured && !payload.deviceId) {
      return dispatchWebhook("push", payload, "NOTIFICATION_PUSH_WEBHOOK_URL");
    }
    return {
      status: "skipped",
      reason:
        "Aucun appareil enregistré pour le push : la notification reste disponible dans l'application.",
    };
  }

  const category = (payload.metadata ?? {}).category;
  const channelId = androidChannelForCategory(category);
  const priority = expoPriorityForCategory(category, (payload.metadata ?? {}).level);

  const path=String(payload.metadata?.deepLink||"");
  const image=String(payload.metadata?.imageUrl||"");
  const action=path.startsWith("/messages/")?"chat":path.startsWith("/orders/")?"order":path.includes("/product/")?"product":path.startsWith("/live/")?"live":path.startsWith("/deliveries?")?"delivery":/^\/(coins|coupons|affiliation|wallet)$/.test(path)?path.slice(1):null;
  const messages = tokens.map((token) => ({
    ...(action?{categoryId:"ibx_"+action}:{}),
    ...(/^https:\/\/[^\s]+$/i.test(image)&&image.length<700&&!/\.svg(\?|$)/i.test(image)&&!["payment","security","communication"].includes(String(category))?{richContent:{imageUrl:image}}:{}),
    to: token,
    title: payload.title,
    body: payload.body,
    data: payload.metadata ?? {},
    /* Android 8+ : le canal décide du son et de la discrétion. */
    channelId,
    priority,
    sound: channelId === "marketing" ? null : "default",
  }));

  try {
    const response = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(messages),
    });

    if (!response.ok) {
      return { status: "failed", reason: `Refus du service push (HTTP ${response.status}).` };
    }

    const result = (await response.json()) as {
      data?: Array<{ status: string; id?: string; details?: { error?: string } }>;
    };

    const tickets = result.data ?? [];
    let accepted = 0;
    const ticketIds: string[] = [];

    for (let index = 0; index < tickets.length; index += 1) {
      const ticket = tickets[index];
      if (ticket?.status === "ok") {
        accepted += 1;
        /* VRAI identifiant de ticket : indispensable pour `/push/getReceipts`
           (savoir si Expo a réellement remis le message à FCM/APNs). */
        if (typeof ticket.id === "string" && ticket.id.length > 0) ticketIds.push(ticket.id);
      } else if (ticket?.details?.error === "DeviceNotRegistered") {
        await deactivatePushToken(tokens[index]);
      }
    }

    if (accepted === 0) {
      return { status: "failed", reason: "Aucun appareil n'a accepté la notification." };
    }

    return { status: "sent", providerReference: ticketIds[0] ?? `expo:${accepted}` };
  } catch (error) {
    return {
      status: "failed",
      reason: `Service push injoignable (${error instanceof Error ? error.message : "erreur réseau"}).`,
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
      return dispatchPush(payload);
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
      configured: true,
      note: pushConfigured
        ? "Push configuré : appareils enregistrés + webhook de secours."
        : "Push prêt (API Expo) : envoyé dès qu'un appareil enregistre son jeton ; sinon la notification reste visible dans l'application.",
    },
  ];
}
