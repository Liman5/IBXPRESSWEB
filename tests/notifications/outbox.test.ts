import test from "node:test";
import assert from "node:assert/strict";

import {
  OUTBOX_MAX_ATTEMPTS,
  chatDigestKey,
  enqueueChatDigest,
  retryPlan,
} from "../../app/lib/notifications/outbox";

/**
 * OUTBOX – idempotence et tentatives.
 *
 * Les décisions d'envoi sont pures et testées ici ; l'atomicité de la
 * réclamation (`UPDATE … WHERE status=…`) est garantie par SQL et vérifiée en
 * conditions réelles sur la base (voir rapport).
 */

const NOW = new Date("2026-03-10T12:00:00.000Z");

/** Client minimal : enregistre les opérations, ne parle à aucune base. */
function fakeClient(pendingRows: Array<{ id: string }>) {
  const ops: string[] = [];

  const chain = (resolve: () => { data: unknown; error: null }) => {
    const node: Record<string, unknown> = {};
    for (const name of ["select", "eq", "in", "contains", "order", "limit", "lt", "lte"]) {
      node[name] = () => node;
    }
    node.maybeSingle = () => Promise.resolve(resolve());
    node.then = (onFulfilled: (value: unknown) => unknown) => onFulfilled(resolve());
    return node;
  };

  const client = {
    from: () => ({
      select: () => {
        ops.push("select");
        return chain(() => ({ data: pendingRows, error: null }));
      },
      update: () => {
        ops.push("update");
        return chain(() => ({ data: [], error: null }));
      },
      insert: () => {
        ops.push("insert");
        return chain(() => ({ data: [{ id: "nouvelle-ligne" }], error: null }));
      },
    }),
  };

  return { client: client as never, ops };
}

test("outbox : clé de digest par conversation (jamais globale)", () => {
  assert.equal(chatDigestKey("conv-1"), "chat_digest:conv-1");
  assert.notEqual(chatDigestKey("conv-1"), chatDigestKey("conv-2"));
});

test("outbox : deux appels pour le même fil = UNE ligne (mise à jour, pas d'insert)", async () => {
  const { client, ops } = fakeClient([{ id: "ligne-existante" }]);

  const result = await enqueueChatDigest(client, {
    userId: "user-1",
    conversationId: "conv-1",
    groupCount: 9,
    eventKey: "chat.order_message",
    notificationId: "notif-1",
    nextAttemptAt: new Date(NOW.getTime() + 60_000).toISOString(),
    expireAt: new Date(NOW.getTime() + 30 * 60_000).toISOString(),
    now: NOW,
  });

  assert.equal(result.queued, true);
  assert.equal(result.id, "ligne-existante");
  assert.ok(ops.includes("update"), "la ligne existante est mise à jour");
  assert.ok(!ops.includes("insert"), "aucun doublon créé");
});

test("outbox : premier appel = une insertion", async () => {
  const { client, ops } = fakeClient([]);

  const result = await enqueueChatDigest(client, {
    userId: "user-1",
    conversationId: "conv-2",
    groupCount: 3,
    eventKey: "chat.message_received",
    nextAttemptAt: NOW.toISOString(),
    expireAt: new Date(NOW.getTime() + 30 * 60_000).toISOString(),
    now: NOW,
  });

  assert.equal(result.queued, true);
  assert.equal(result.id, "nouvelle-ligne");
  assert.ok(ops.includes("insert"));
  assert.ok(!ops.includes("update"));
});

test("outbox : tentatives limitées et attente croissante", () => {
  assert.equal(OUTBOX_MAX_ATTEMPTS, 3);

  const first = retryPlan(0, NOW);
  assert.equal(first.abandoned, false);
  assert.equal(Date.parse(first.nextAttemptAt) - NOW.getTime(), 120_000, "2 min");

  const second = retryPlan(1, NOW);
  assert.equal(second.abandoned, false);
  assert.equal(Date.parse(second.nextAttemptAt) - NOW.getTime(), 240_000, "4 min");

  const third = retryPlan(2, NOW);
  assert.equal(third.abandoned, true, "3e échec : abandon définitif, motif conservé");

  /* L'attente ne dépasse jamais 15 minutes. */
  assert.ok(Date.parse(retryPlan(99, NOW).nextAttemptAt) - NOW.getTime() <= 900_000);
});
