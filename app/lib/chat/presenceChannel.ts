import { supabase } from "../supabaseClient";

export type ChatActivity = "typing" | "recording" | null;

export interface ConversationPresence {
  activity: (kind: ChatActivity) => void;
  close: () => void;
}

const ACTIVITY_TTL_MS = 4500;
const MIN_PUBLISH_INTERVAL_MS = 1200;

export function joinConversationPresence(
  conversationId: string,
  myUserId: string,
  otherUserId: string,
  onChange: (online: boolean, activity: ChatActivity) => void,
): ConversationPresence {
  const client = supabase;
  const noop = { activity: () => {}, close: () => {} };
  if (!client) return noop;

  const channel = client.channel(`presence-conversation-${conversationId}`, {
    config: { presence: { key: myUserId } },
  });
  let closed = false;
  let subscribed = false;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let lastKind: ChatActivity = null;
  let lastPublished = 0;

  function refresh() {
    if (closed) return;
    clearTimeout(expiry);
    const state = channel.presenceState<{ activity?: string; expiresAt?: number }>();
    const entries = state[otherUserId] ?? [];
    const now = Date.now();
    const current = entries.find(({ activity, expiresAt }) =>
      (activity === "typing" || activity === "recording") &&
      typeof expiresAt === "number" && expiresAt > now && expiresAt <= now + ACTIVITY_TTL_MS * 2
    );
    onChange(entries.length > 0, (current?.activity as ChatActivity) ?? null);
    if (current?.expiresAt) expiry = setTimeout(refresh, current.expiresAt - now + 10);
  }

  function publish(kind: ChatActivity) {
    if (closed || !subscribed) return;
    const now = Date.now();
    if (kind === lastKind && now - lastPublished < MIN_PUBLISH_INTERVAL_MS) return;
    if (kind === null && lastKind === null && lastPublished > 0) return;
    lastKind = kind;
    lastPublished = now;
    void channel.track({ online_at: new Date(now).toISOString(), activity: kind, expiresAt: now + ACTIVITY_TTL_MS });
  }

  channel.on("presence", { event: "sync" }, refresh).subscribe((status) => {
    subscribed = status === "SUBSCRIBED" && !closed;
    if (subscribed) {
      lastPublished = 0;
      publish(null);
    }
  });

  return {
    activity: publish,
    close: () => {
      closed = true;
      clearTimeout(expiry);
      void client.removeChannel(channel);
    },
  };
}
