/**
 * IBXpress – Notifications (SERVEUR UNIQUEMENT, §35).
 *
 * Les notifications sont MATÉRIALISÉES depuis le journal immuable
 * `delivery_events` : la logique métier reste unique, et la matérialisation est
 * idempotente (contrainte d'unicité en base).
 *
 * Aucun canal n'est « envoyé » s'il n'est pas configuré : le statut est alors
 * `skipped` avec un motif lisible (voir ./channels). Aucun faux envoi.
 */

import { assertDbOk } from "../supabaseServer";
import { dispatchChannel, describeChannels } from "./channels";
import {
  buildNotificationJobs,
  type NotificationChannel,
} from "./notificationPolicy";
import type { ServiceClient } from "./missionService";
import type { DbRow } from "./mappers";

export interface NotificationRecord {
  id: string;
  userId: string;
  deliveryId: string | null;
  audience: string;
  notificationType: string;
  channel: string;
  status: string;
  title: string;
  body: string;
  attempts: number;
  failureReason: string | null;
  providerReference: string | null;
  sentAt: string | null;
  readAt: string | null;
  createdAt: string;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function mapNotificationRow(row: DbRow): NotificationRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    deliveryId: asText(row.delivery_id),
    audience: String(row.audience ?? "buyer"),
    notificationType: String(row.notification_type ?? ""),
    channel: String(row.channel ?? "in_app"),
    status: String(row.status ?? "pending"),
    title: String(row.title ?? ""),
    body: String(row.body ?? ""),
    attempts: Number(row.attempts ?? 0),
    failureReason: asText(row.failure_reason),
    providerReference: asText(row.provider_reference),
    sentAt: asText(row.sent_at),
    readAt: asText(row.read_at),
    createdAt: asText(row.created_at) ?? "",
  };
}

/** Actif par défaut : la cloche. Les autres canaux exigent un consentement. */
const DEFAULT_CHANNEL_ENABLED: Record<NotificationChannel, boolean> = {
  in_app: true,
  email: true,
  sms: false,
  push: false,
};

export interface RecipientMap {
  buyer: string | null;
  seller: string | null;
  driver: string | null;
}

async function loadRecipients(supabase: ServiceClient, mission: DbRow): Promise<RecipientMap> {
  const map: RecipientMap = { buyer: null, seller: null, driver: null };

  map.buyer = mission.buyer_id ? String(mission.buyer_id) : null;

  if (mission.seller_id) {
    const sellerRes = await supabase
      .from("seller_profiles")
      .select("user_id")
      .eq("id", String(mission.seller_id))
      .maybeSingle();
    map.seller = sellerRes.data?.user_id ? String(sellerRes.data.user_id) : null;
  }

  if (mission.driver_id) {
    const driverRes = await supabase
      .from("delivery_drivers")
      .select("user_id")
      .eq("id", String(mission.driver_id))
      .maybeSingle();
    map.driver = driverRes.data?.user_id ? String(driverRes.data.user_id) : null;
  }

  return map;
}

async function loadPreferences(
  supabase: ServiceClient,
  userIds: string[],
): Promise<Map<string, boolean>> {
  const map = new Map<string, boolean>();
  if (userIds.length === 0) return map;

  const { data, error } = await supabase
    .from("notification_preferences")
    .select("user_id, channel, enabled")
    .in("user_id", userIds);

  assertDbOk(error, "notification_preferences");

  for (const row of (data ?? []) as DbRow[]) {
    map.set(`${String(row.user_id)}:${String(row.channel)}`, row.enabled === true);
  }
  return map;
}

function isChannelEnabled(
  preferences: Map<string, boolean>,
  userId: string,
  channel: NotificationChannel,
): boolean {
  const key = `${userId}:${channel}`;
  if (preferences.has(key)) return preferences.get(key) === true;
  return DEFAULT_CHANNEL_ENABLED[channel];
}

/* ──────────── Matérialisation depuis le journal (§27, §35) ───────────────── */

/**
 * Crée les notifications dérivées du journal pour une expédition.
 * Idempotent : les doublons sont ignorés par la contrainte d'unicité en base.
 */
export async function materializeNotifications(
  supabase: ServiceClient,
  params: { deliveryId: string; dispatch?: boolean },
): Promise<number> {
  const missionRes = await supabase
    .from("delivery_orders")
    .select("id, order_id, buyer_id, seller_id, driver_id")
    .eq("id", params.deliveryId)
    .maybeSingle();

  assertDbOk(missionRes.error, "delivery_orders");
  if (!missionRes.data) return 0;

  const mission = missionRes.data as DbRow;

  const eventsRes = await supabase
    .from("delivery_events")
    .select("id, event_type, metadata, created_at")
    .eq("delivery_id", params.deliveryId)
    .order("created_at", { ascending: true });

  assertDbOk(eventsRes.error, "delivery_events");
  const events = (eventsRes.data ?? []) as DbRow[];
  if (events.length === 0) return 0;

  const recipients = await loadRecipients(supabase, mission);
  const userIds = [recipients.buyer, recipients.seller, recipients.driver].filter(
    (value): value is string => typeof value === "string",
  );
  const preferences = await loadPreferences(supabase, userIds);

  let created = 0;

  for (const event of events) {
    const jobs = buildNotificationJobs({
      eventType: String(event.event_type),
      metadata:
        event.metadata && typeof event.metadata === "object"
          ? (event.metadata as Record<string, unknown>)
          : {},
    });

    for (const item of jobs) {
      const userId =
        item.audience === "buyer"
          ? recipients.buyer
          : item.audience === "seller"
            ? recipients.seller
            : item.audience === "driver"
              ? recipients.driver
              : null;
      if (!userId) continue;

      for (const channel of item.channels) {
        const enabled = isChannelEnabled(preferences, userId, channel);

        const { error } = await supabase.from("notifications").upsert(
          {
            user_id: userId,
            delivery_id: String(mission.id),
            order_id: mission.order_id ? String(mission.order_id) : null,
            event_id: String(event.id),
            audience: item.audience,
            notification_type: item.notificationType,
            channel,
            status: enabled ? "pending" : "skipped",
            title: item.title,
            body: item.body,
            failure_reason: enabled ? null : "preference_disabled",
            payload: {
              priority: item.priority,
              sourceEvent: item.sourceEvent,
              eventType: String(event.event_type),
            },
          },
          { onConflict: "user_id,channel,notification_type,event_id", ignoreDuplicates: true },
        );

        if (error) {
          console.error("[notifications] insertion:", error.message);
          continue;
        }
        created += 1;
      }
    }
  }

  if (params.dispatch !== false) {
    await dispatchPending(supabase, params.deliveryId);
  }

  return created;
}

/* ───────────────────────── Envoi des canaux (§35) ───────────────────────── */

/**
 * Tente l'envoi des notifications en attente. Un canal non configuré passe en
 * `skipped` : le motif est enregistré tel quel, rien n'est simulé.
 */
export async function dispatchPending(
  supabase: ServiceClient,
  deliveryId: string,
): Promise<{ sent: number; skipped: number; failed: number }> {
  const { data, error } = await supabase
    .from("notifications")
    .select("*")
    .eq("delivery_id", deliveryId)
    .eq("status", "pending")
    .limit(200);

  assertDbOk(error, "notifications");

  const rows = (data ?? []) as DbRow[];
  const counters = { sent: 0, skipped: 0, failed: 0 };

  for (const row of rows) {
    const record = mapNotificationRow(row);

    const result = await dispatchChannel(record.channel as NotificationChannel, {
      to: record.userId,
      title: record.title,
      body: record.body,
      metadata: { deliveryId: record.deliveryId, type: record.notificationType },
    });

    if (result.status === "sent") counters.sent += 1;
    else if (result.status === "skipped") counters.skipped += 1;
    else counters.failed += 1;

    const { error: updateError } = await supabase
      .from("notifications")
      .update({
        status: result.status,
        attempts: record.attempts + 1,
        failure_reason: result.reason ?? null,
        provider_reference: result.providerReference ?? null,
        sent_at: result.status === "sent" ? new Date().toISOString() : null,
      })
      .eq("id", record.id);

    if (updateError) {
      console.error("[notifications] mise à jour:", updateError.message);
    }
  }

  return counters;
}

/* ───────── Matérialisation pour un utilisateur connecté (§35) ───────────── */

/** Matérialise et envoie pour toutes les expéditions visibles par l'utilisateur. */
export async function materializeForUser(
  supabase: ServiceClient,
  userId: string,
): Promise<number> {
  const ids = new Set<string>();

  const buyerRes = await supabase
    .from("delivery_orders")
    .select("id")
    .eq("buyer_id", userId)
    .limit(50);
  for (const row of (buyerRes.data ?? []) as DbRow[]) ids.add(String(row.id));

  const sellerRes = await supabase
    .from("seller_profiles")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();

  if (sellerRes.data?.id) {
    const sellerMissions = await supabase
      .from("delivery_orders")
      .select("id")
      .eq("seller_id", String(sellerRes.data.id))
      .limit(50);
    for (const row of (sellerMissions.data ?? []) as DbRow[]) ids.add(String(row.id));
  }

  const driverRes = await supabase
    .from("delivery_drivers")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();

  if (driverRes.data?.id) {
    const driverMissions = await supabase
      .from("delivery_orders")
      .select("id")
      .eq("driver_id", String(driverRes.data.id))
      .limit(50);
    for (const row of (driverMissions.data ?? []) as DbRow[]) ids.add(String(row.id));
  }

  let created = 0;
  for (const id of ids) {
    created += await materializeNotifications(supabase, { deliveryId: id, dispatch: true });
  }
  return created;
}

/* ─────────────────────────── Lecture & consentement ─────────────────────── */

export async function listNotifications(
  supabase: ServiceClient,
  userId: string,
  options: { limit?: number; unreadOnly?: boolean } = {},
): Promise<NotificationRecord[]> {
  let query = supabase
    .from("notifications")
    .select("*")
    .eq("user_id", userId)
    .eq("channel", "in_app")
    .order("created_at", { ascending: false })
    .limit(options.limit ?? 50);

  if (options.unreadOnly) query = query.is("read_at", null);

  const { data, error } = await query;
  assertDbOk(error, "notifications");
  return ((data ?? []) as DbRow[]).map(mapNotificationRow);
}

export async function countUnread(supabase: ServiceClient, userId: string): Promise<number> {
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("channel", "in_app")
    .is("read_at", null);

  assertDbOk(error, "notifications");
  return count ?? 0;
}

export async function markNotificationsRead(
  supabase: ServiceClient,
  userId: string,
  ids: string[] | null,
): Promise<number> {
  let query = supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("read_at", null);

  if (ids && ids.length > 0) query = query.in("id", ids);

  const { data, error } = await query.select("id");
  assertDbOk(error, "notifications");
  return (data ?? []).length;
}

export interface ChannelPreferenceView {
  channel: NotificationChannel;
  enabled: boolean;
  configured: boolean;
  note: string;
}

/** État des canaux + consentement de l'utilisateur (§34). */
export async function listChannelPreferences(
  supabase: ServiceClient,
  userId: string,
): Promise<ChannelPreferenceView[]> {
  const stored = await loadPreferences(supabase, [userId]);
  const status = describeChannels();

  return status.map((item) => ({
    channel: item.channel,
    enabled: isChannelEnabled(stored, userId, item.channel),
    configured: item.configured,
    note: item.note,
  }));
}

export async function setChannelPreference(
  supabase: ServiceClient,
  params: { userId: string; channel: unknown; enabled: unknown },
): Promise<ChannelPreferenceView[]> {
  const channel = typeof params.channel === "string" ? params.channel : "";
  const allowed = Object.keys(DEFAULT_CHANNEL_ENABLED) as NotificationChannel[];

  if (!(allowed as string[]).includes(channel)) {
    throw new Error("Canal de notification inconnu.");
  }

  const { error } = await supabase.from("notification_preferences").upsert(
    {
      user_id: params.userId,
      channel,
      enabled: params.enabled === true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,channel" },
  );

  assertDbOk(error, "notification_preferences");
  return listChannelPreferences(supabase, params.userId);
}
