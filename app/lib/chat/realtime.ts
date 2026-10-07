"use client";

/**
 * IBXpress – Chat : temps réel (Supabase Realtime).
 *
 * Les nouveaux messages, les changements de facture et l'agitation de la liste
 * arrivent par le canal Realtime : plus besoin d'attendre un rafraîchissement.
 * Le sondage périodique n'est plus qu'un FILET DE SÉCURITÉ, et il ralentit
 * automatiquement dès que le canal est « live ».
 *
 * CE QUE CE MODULE GARANTIT
 *   1. **un seul canal par sujet** : fenêtre flottante, page Messages et pastilles
 *      partagent le même abonnement (registre plus bas). Sans cela, chaque écran
 *      ouvrait son propre canal ;
 *   2. **aucune donnée n'est lue dans l'événement** : il dit seulement « quelque
 *      chose a changé », le serveur reste la seule source (le client redemande les
 *      messages par `/api/chat/*`). Une donnée périmée ne peut pas s'afficher ;
 *   3. **aucun échec visible** : Realtime indisponible (projet sans Realtime,
 *      migration 81 non exécutée, réseau, onglet rouvert) → repli sur le sondage ;
 *   4. **l'abonné qui arrive après coup** reçoit immédiatement l'état courant du
 *      canal, sinon son interface attendrait un événement qui ne viendra pas.
 *
 * SÉCURITÉ : le canal est ouvert avec le jeton de la personne connectée (le JWT
 * est transmis automatiquement au socket par supabase-js). Ce sont donc les
 * politiques RLS qui décident de ce qui est livré : un fil n'est poussé qu'à ses
 * deux participants. Aucun identifiant d'autrui n'est utilisé côté navigateur.
 *
 * PRÉREQUIS BASE (`prisma/sql/81_chat_realtime.sql`)
 *   * tables présentes dans la publication `supabase_realtime` ;
 *   * `REPLICA IDENTITY FULL` : sans lui, les UPDATE/DELETE ne transportent que
 *     la clé primaire et le filtre `conversation_id=eq.…` est inévaluable — donc
 *     ces événements seraient perdus.
 */

import { supabase } from "../supabaseClient";

export type RealtimeStatus = "connecting" | "live" | "unavailable";

export interface ConversationSubscription {
  /** Ferme l'abonnement (à appeler au démontage). */
  close: () => void;
}

export interface RealtimeHandlers {
  /** Un message a été créé, modifié ou supprimé dans ce fil. */
  onMessagesChanged?: () => void;
  /** Une facture du fil a changé d'état. */
  onInvoiceChanged?: () => void;
  /** La liste des fils a bougé (nouveau message, état de lecture, archivage). */
  onConversationsChanged?: () => void;
  /** État de la connexion, pour afficher « en direct » ou non. */
  onStatus?: (status: RealtimeStatus) => void;
}

/* ─────────── Client minimal attendu (permet de tester sans réseau) ─────────── */

export interface RealtimeChannelLike {
  on(
    type: string,
    filter: Record<string, unknown>,
    callback: () => void,
  ): RealtimeChannelLike;
  subscribe(callback: (status: string) => void): RealtimeChannelLike;
}

export interface RealtimeClientLike {
  channel(topic: string): RealtimeChannelLike;
  removeChannel(channel: RealtimeChannelLike): Promise<unknown> | unknown;
}

/** Une table surveillée, son filtre éventuel, et le rappel à déclencher. */
export interface RealtimeSpec {
  table: string;
  filter?: string;
  kind: "messages" | "invoices" | "conversations";
}

/** Interrupteur d'exploitation : `NEXT_PUBLIC_CHAT_REALTIME=0` force le repli. */
export function realtimeFlagEnabled(value: string | null | undefined): boolean {
  const raw = (value ?? "").trim().toLowerCase();
  if (raw === "") return true; // par défaut : temps réel ACTIVÉ
  return !["0", "false", "off", "no", "non", "disabled"].includes(raw);
}

export function realtimeAllowed(): boolean {
  return realtimeFlagEnabled(process.env.NEXT_PUBLIC_CHAT_REALTIME);
}

/** Traduit l'état du socket en trois états exploitables par l'interface. */
export function normalizeRealtimeStatus(raw: string): RealtimeStatus {
  if (raw === "SUBSCRIBED") return "live";
  if (raw === "CHANNEL_ERROR" || raw === "TIMED_OUT" || raw === "CLOSED") return "unavailable";
  return "connecting";
}

/* ──────────────────────────────── Le registre ──────────────────────────────── */

export interface RealtimeHub {
  /** Rejoint (ou crée) l'abonnement du sujet et annonce l'état courant. */
  subscribe: (
    topic: string,
    specs: RealtimeSpec[],
    handlers: RealtimeHandlers,
  ) => ConversationSubscription;
  /** Sujets réellement ouverts (diagnostic et tests). */
  openTopics: () => string[];
  /** Ferme tous les canaux (déconnexion, changement de compte). */
  closeAll: () => void;
}

interface ChannelEntry {
  topic: string;
  channel: RealtimeChannelLike | null;
  status: RealtimeStatus;
  listeners: Set<RealtimeHandlers>;
}

const NOOP_SUBSCRIPTION: ConversationSubscription = { close: () => undefined };

/**
 * Registre d'abonnements : UN canal par sujet, partagé par tous les abonnés.
 * Aucun accès réseau direct : le client est injecté, ce qui le rend testable.
 */
export function createRealtimeHub(client: RealtimeClientLike): RealtimeHub {
  const entries = new Map<string, ChannelEntry>();

  function notify(entry: ChannelEntry, status: RealtimeStatus): void {
    entry.status = status;
    for (const listener of entry.listeners) listener.onStatus?.(status);
  }

  function open(topic: string, specs: RealtimeSpec[]): ChannelEntry {
    const existing = entries.get(topic);
    if (existing) return existing;

    const entry: ChannelEntry = {
      topic,
      channel: null,
      status: "connecting",
      listeners: new Set(),
    };
    entries.set(topic, entry);

    const channel = client.channel(topic);
    for (const spec of specs) {
      const filter: Record<string, unknown> = { event: "*", schema: "public", table: spec.table };
      if (spec.filter) filter.filter = spec.filter;

      channel.on("postgres_changes", filter, () => {
        for (const listener of entry.listeners) {
          if (spec.kind === "messages") listener.onMessagesChanged?.();
          else if (spec.kind === "invoices") listener.onInvoiceChanged?.();
          else listener.onConversationsChanged?.();
        }
      });
    }

    entry.channel = channel;
    channel.subscribe((status) => {
      // Un canal fermé entre-temps ne doit pas ressusciter l'entrée.
      if (entries.get(topic) !== entry) return;
      notify(entry, normalizeRealtimeStatus(status));
    });

    return entry;
  }

  return {
    subscribe(topic, specs, handlers) {
      let entry: ChannelEntry;
      try {
        entry = open(topic, specs);
      } catch {
        // Client Realtime cassé : on le dit, l'interface basculera sur le sondage.
        handlers.onStatus?.("unavailable");
        return NOOP_SUBSCRIPTION;
      }

      entry.listeners.add(handlers);
      // L'état courant est annoncé TOUT DE SUITE : un abonné tardif sait s'il est
      // en direct, sans attendre un événement qui pourrait ne jamais venir.
      handlers.onStatus?.(entry.status);

      let closed = false;
      return {
        close() {
          if (closed) return;
          closed = true;

          entry.listeners.delete(handlers);
          if (entry.listeners.size > 0) return;

          // Dernier abonné parti : le canal n'a plus de raison d'exister.
          entries.delete(entry.topic);
          if (!entry.channel) return;
          try {
            void client.removeChannel(entry.channel);
          } catch {
            // Fermer un canal déjà fermé n'est pas un problème.
          }
        },
      };
    },

    openTopics() {
      return [...entries.keys()];
    },

    closeAll() {
      for (const entry of [...entries.values()]) {
        entries.delete(entry.topic);
        if (!entry.channel) continue;
        try {
          void client.removeChannel(entry.channel);
        } catch {
          // idem
        }
      }
    },
  };
}

/** Canal partagé du navigateur (null si Supabase n'est pas configuré). */
const hub = supabase ? createRealtimeHub(supabase as unknown as RealtimeClientLike) : null;

/**
 * S'abonne aux changements d'UN fil (messages et factures).
 * Renvoie toujours un objet : un abonnement impossible n'est pas une erreur.
 */
export function subscribeToConversation(
  conversationId: string | null,
  handlers: RealtimeHandlers,
): ConversationSubscription {
  if (!conversationId) {
    handlers.onStatus?.("unavailable");
    return NOOP_SUBSCRIPTION;
  }
  if (!hub || !realtimeAllowed()) {
    handlers.onStatus?.("unavailable");
    return NOOP_SUBSCRIPTION;
  }

  return hub.subscribe(
    `chat-conversation-${conversationId}`,
    [
      { table: "messages", filter: `conversation_id=eq.${conversationId}`, kind: "messages" },
      { table: "chat_invoices", filter: `conversation_id=eq.${conversationId}`, kind: "invoices" },
    ],
    handlers,
  );
}

/**
 * S'abonne aux changements de TOUS les fils de la personne connectée : c'est ce
 * qui rend la pastille « Messages » et la liste instantanées (au lieu d'un
 * sondage toutes les minutes sur chaque page).
 *
 * AUCUN FILTRE n'est posé volontairement : le filtre est justement la politique
 * RLS de `conversations` — seuls les fils où la personne est acheteur ou vendeur
 * sont transmis. Un filtre fabriqué côté navigateur exigerait de connaître
 * l'identifiant du vendeur, ce que le client n'a pas à faire.
 */
export function subscribeToUserConversations(
  handlers: RealtimeHandlers,
): ConversationSubscription {
  if (!hub || !realtimeAllowed()) {
    handlers.onStatus?.("unavailable");
    return NOOP_SUBSCRIPTION;
  }

  return hub.subscribe("chat-user-conversations", [{ table: "conversations", kind: "conversations" }], handlers);
}

/** Ferme tous les canaux du chat (déconnexion, changement de compte). */
export function closeAllRealtimeChannels(): void {
  hub?.closeAll();
}

/** Diagnostic : canaux du chat réellement ouverts. */
export function openRealtimeTopics(): string[] {
  return hub?.openTopics() ?? [];
}
