import assert from "node:assert/strict";
import test from "node:test";

import {
  createRealtimeHub,
  normalizeRealtimeStatus,
  openRealtimeTopics,
  realtimeFlagEnabled,
  subscribeToConversation,
  subscribeToUserConversations,
  type RealtimeChannelLike,
  type RealtimeClientLike,
  type RealtimeHandlers,
} from "../../app/lib/chat/realtime";

/**
 * IBXpress – Temps réel du chat : garde-fous.
 *
 * Aucun réseau ici : le registre reçoit un client SIMULÉ. Ces tests protègent les
 * règles coûteuses à casser :
 *   * UN SEUL canal par sujet (sinon un onglet ouvre autant de canaux que d'écrans) ;
 *   * les bons filtres (un fil ne doit rien recevoir d'un autre) ;
 *   * l'état annoncé aux abonnés tardifs (sinon leur interface attend indéfiniment) ;
 *   * la fermeture RÉELLE quand le dernier abonné part.
 */

interface FakeChannel extends RealtimeChannelLike {
  topic: string;
  filters: Record<string, unknown>[];
  callbacks: Array<() => void>;
  statusCallback: ((status: string) => void) | null;
  emitStatus: (status: string) => void;
  emitEvent: (index?: number) => void;
}

function createFakeClient() {
  const created: FakeChannel[] = [];
  const removed: string[] = [];

  const client: RealtimeClientLike = {
    channel(topic) {
      const channel: FakeChannel = {
        topic,
        filters: [],
        callbacks: [],
        statusCallback: null,
        on(_type, filter, callback) {
          channel.filters.push(filter);
          channel.callbacks.push(callback);
          return channel;
        },
        subscribe(callback) {
          channel.statusCallback = callback;
          return channel;
        },
        emitStatus(status) {
          channel.statusCallback?.(status);
        },
        emitEvent(index = 0) {
          channel.callbacks[index]?.();
        },
      };
      created.push(channel);
      return channel;
    },
    removeChannel(channel) {
      removed.push((channel as FakeChannel).topic);
      return Promise.resolve("ok");
    },
  };

  return { client, created, removed };
}

/* ───────────────────────── Interrupteur et états ───────────────────────── */

test("realtimeFlagEnabled – activé par défaut", () => {
  assert.equal(realtimeFlagEnabled(undefined), true);
  assert.equal(realtimeFlagEnabled(null), true);
  assert.equal(realtimeFlagEnabled(""), true);
  assert.equal(realtimeFlagEnabled("1"), true);
  assert.equal(realtimeFlagEnabled(" TRUE "), true);
});

test("realtimeFlagEnabled – désactivation explicite", () => {
  for (const value of ["0", "false", "FALSE", "off", "no", "non", "disabled"]) {
    assert.equal(realtimeFlagEnabled(value), false, `« ${value} » doit désactiver`);
  }
});

test("normalizeRealtimeStatus – trois états seulement", () => {
  assert.equal(normalizeRealtimeStatus("SUBSCRIBED"), "live");
  assert.equal(normalizeRealtimeStatus("CHANNEL_ERROR"), "unavailable");
  assert.equal(normalizeRealtimeStatus("TIMED_OUT"), "unavailable");
  assert.equal(normalizeRealtimeStatus("CLOSED"), "unavailable");
  assert.equal(normalizeRealtimeStatus("JOINING"), "connecting");
});

/* ────────────────────────────── Le registre ────────────────────────────── */

test("un seul canal par sujet, avec les bons filtres", () => {
  const { client, created } = createFakeClient();
  const hub = createRealtimeHub(client);

  hub.subscribe(
    "chat-conversation-abc",
    [
      { table: "messages", filter: "conversation_id=eq.abc", kind: "messages" },
      { table: "chat_invoices", filter: "conversation_id=eq.abc", kind: "invoices" },
    ],
    {},
  );

  assert.equal(created.length, 1);
  assert.equal(created[0].topic, "chat-conversation-abc");
  assert.equal(created[0].filters.length, 2, "messages + factures");
  assert.deepEqual(created[0].filters[0], {
    event: "*",
    schema: "public",
    table: "messages",
    filter: "conversation_id=eq.abc",
  });
});

test("deux écrans sur le même fil partagent UN canal", () => {
  const { client, created } = createFakeClient();
  const hub = createRealtimeHub(client);

  const specs = [{ table: "messages", kind: "messages" as const }];
  let first = 0;
  let second = 0;

  hub.subscribe("chat-conversation-abc", specs, { onMessagesChanged: () => (first += 1) });
  hub.subscribe("chat-conversation-abc", specs, { onMessagesChanged: () => (second += 1) });

  assert.equal(created.length, 1, "le second abonné rejoint le canal existant");
  assert.equal(hub.openTopics().length, 1);

  created[0].emitEvent(0);
  assert.equal(first, 1);
  assert.equal(second, 1, "les deux abonnés sont prévenus");
});

test("les événements sont aiguillés vers le bon rappel", () => {
  const { client, created } = createFakeClient();
  const hub = createRealtimeHub(client);

  let messages = 0;
  let invoices = 0;
  let conversations = 0;

  hub.subscribe(
    "chat-conversation-abc",
    [
      { table: "messages", kind: "messages" },
      { table: "chat_invoices", kind: "invoices" },
    ],
    { onMessagesChanged: () => (messages += 1), onInvoiceChanged: () => (invoices += 1) },
  );
  hub.subscribe("chat-user-conversations", [{ table: "conversations", kind: "conversations" }], {
    onConversationsChanged: () => (conversations += 1),
  });

  created[0].emitEvent(0);
  created[0].emitEvent(1);
  created[1].emitEvent(0);

  assert.equal(messages, 1);
  assert.equal(invoices, 1);
  assert.equal(conversations, 1);
});

test("l'abonné tardif reçoit immédiatement l'état courant", () => {
  const { client, created } = createFakeClient();
  const hub = createRealtimeHub(client);

  const statuses: string[] = [];
  const specs = [{ table: "messages", kind: "messages" as const }];

  hub.subscribe("chat-conversation-abc", specs, { onStatus: (s) => statuses.push(s) });
  assert.deepEqual(statuses, ["connecting"], "état initial annoncé tout de suite");

  created[0].emitStatus("SUBSCRIBED");

  // Le deuxième écran arrive APRÈS la connexion : il doit savoir qu'on est en direct
  // sans attendre un nouvel événement.
  const late: string[] = [];
  hub.subscribe("chat-conversation-abc", specs, { onStatus: (s) => late.push(s) });
  assert.deepEqual(late, ["live"]);
});

test("l'état est diffusé à tous les abonnés", () => {
  const { client, created } = createFakeClient();
  const hub = createRealtimeHub(client);

  const a: string[] = [];
  const b: string[] = [];
  const specs = [{ table: "messages", kind: "messages" as const }];

  hub.subscribe("t", specs, { onStatus: (s) => a.push(s) });
  hub.subscribe("t", specs, { onStatus: (s) => b.push(s) });

  created[0].emitStatus("SUBSCRIBED");
  created[0].emitStatus("CHANNEL_ERROR");

  assert.deepEqual(a, ["connecting", "live", "unavailable"]);
  assert.deepEqual(b, ["connecting", "live", "unavailable"]);
});

test("le canal n'est fermé que quand le DERNIER abonné part", () => {
  const { client, created, removed } = createFakeClient();
  const hub = createRealtimeHub(client);

  const specs = [{ table: "messages", kind: "messages" as const }];
  const first = hub.subscribe("t", specs, {});
  const second = hub.subscribe("t", specs, {});

  assert.equal(created.length, 1);

  first.close();
  assert.deepEqual(removed, [], "le canal reste ouvert pour le second abonné");
  assert.equal(hub.openTopics().length, 1);

  second.close();
  assert.deepEqual(removed, ["t"]);
  assert.deepEqual(hub.openTopics(), []);

  // Fermer deux fois ne provoque rien.
  second.close();
  assert.deepEqual(removed, ["t"]);
});

test("un événement tardif d'un canal fermé n'est pas diffusé", () => {
  const { client, created } = createFakeClient();
  const hub = createRealtimeHub(client);

  let calls = 0;
  const subscription = hub.subscribe("t", [{ table: "messages", kind: "messages" }], {
    onMessagesChanged: () => (calls += 1),
  });

  subscription.close();
  created[0].emitEvent(0);
  created[0].emitStatus("SUBSCRIBED");

  assert.equal(calls, 0);
});

test("closeAll ferme tous les canaux", () => {
  const { client, removed } = createFakeClient();
  const hub = createRealtimeHub(client);

  hub.subscribe("a", [{ table: "messages", kind: "messages" }], {});
  hub.subscribe("b", [{ table: "conversations", kind: "conversations" }], {});
  hub.closeAll();

  assert.deepEqual(removed.sort(), ["a", "b"]);
  assert.deepEqual(hub.openTopics(), []);
});

test("un client cassé ne fait pas planter l'interface", () => {
  const client: RealtimeClientLike = {
    channel() {
      throw new Error("Realtime indisponible");
    },
    removeChannel() {
      return Promise.resolve();
    },
  };

  const statuses: string[] = [];
  const subscription = createRealtimeHub(client).subscribe("t", [], {
    onStatus: (s) => statuses.push(s),
  });

  assert.deepEqual(statuses, ["unavailable"]);
  subscription.close(); // ne doit pas lever
});

/* ─────────── Sans Supabase configuré : repli, jamais d'erreur ─────────── */

test("sans client Realtime, l'abonnement est un repli silencieux", () => {
  const statuses: string[] = [];
  const handlers: RealtimeHandlers = { onStatus: (s) => statuses.push(s) };

  // Aucune variable NEXT_PUBLIC_SUPABASE_* dans l'environnement de test → pas de hub.
  const conversation = subscribeToConversation("abc", handlers);
  const list = subscribeToUserConversations(handlers);

  assert.deepEqual(statuses, ["unavailable", "unavailable"]);
  assert.deepEqual(openRealtimeTopics(), []);
  conversation.close();
  list.close();

  // Sans identifiant de fil, on annonce aussi l'indisponibilité.
  const none: string[] = [];
  subscribeToConversation(null, { onStatus: (s) => none.push(s) });
  assert.deepEqual(none, ["unavailable"]);
});
