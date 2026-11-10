"use client";

/**
 * IBXpress – Chat : PRÉSENCE dans une conversation (Supabase Realtime Presence).
 *
 * « En ligne » doit dire que l'autre personne a réellement ce fil ouvert, pas
 * qu'elle a lu il y a deux minutes. Realtime Presence est déjà inclus dans
 * Supabase (aucun service, aucune table, aucun coût en plus).
 *
 * PORTÉE LIMITÉE : on ne suit la présence que dans la conversation affichée —
 * pas de présence globale du compte.
 */

import { supabase } from "../supabaseClient";

export interface ConversationPresence {
  close: () => void;
}

export function joinConversationPresence(
  conversationId: string | null,
  myUserId: string | null,
  onChange: (otherOnline: boolean) => void,
): ConversationPresence {
  const noop: ConversationPresence = { close: () => undefined };
  const client = supabase;
  if (!client || !conversationId || !myUserId) return noop;

  let closed = false;

  try {
    const channel = client.channel(`presence-conversation-${conversationId}`, {
      config: { presence: { key: myUserId } },
    });

    const publish = () => {
      if (closed) return;
      const state = channel.presenceState() as Record<string, unknown[]>;
      onChange(Object.keys(state).some((key) => key !== myUserId));
    };

    channel
      .on("presence", { event: "sync" }, publish)
      .on("presence", { event: "join" }, publish)
      .on("presence", { event: "leave" }, publish)
      .subscribe((status: string) => {
        if (status === "SUBSCRIBED") {
          void channel.track({ online_at: new Date().toISOString() });
        }
      });

    return {
      close: () => {
        closed = true;
        try {
          void client.removeChannel(channel);
        } catch {
          /* canal déjà fermé */
        }
      },
    };
  } catch {
    return noop;
  }
}
