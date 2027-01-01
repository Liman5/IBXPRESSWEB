import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker, { operate } from "../cloudflare/ibx-ai/worker.mjs";
import {
  enrolled,
  contactChoice,
  compress,
  expand,
  segment,
  simple,
  safeText,
} from "../app/lib/ibx-ai/continuity.ts";
const sql = new DatabaseSync(":memory:");
for (let i = 0; i < 2; i++)
  sql.exec(
    readFileSync("cloudflare/ibx-ai/migrations/0001_memory.sql", "utf8"),
  );
for (let i = 0; i < 2; i++)
  sql.exec(
    readFileSync("cloudflare/ibx-ai/migrations/0002_semantic.sql", "utf8"),
  );
const objects = new Map(),
  vectors = new Map();
let broken = true;
const e = {
  DB: {
    prepare(q) {
      const s = sql.prepare(q);
      return {
        bind(...a) {
          return {
            run: () => ({ meta: s.run(...a) }),
            first: () => s.get(...a),
            all: () => ({
              results: s.all(...a),
              meta: { rows_read: 1, rows_written: 0, size_after: 4096 },
            }),
          };
        },
      };
    },
    batch(list) {
      sql.exec("begin");
      try {
        const results = list.map((x) => x.run());
        sql.exec("commit");
        return results;
      } catch (err) {
        sql.exec("rollback");
        throw err;
      }
    },
  },
  VAULT: {
    put(k, v) {
      if (broken) throw Error("network");
      objects.set(k, v);
    },
    delete: (k) => objects.delete(k),
    get: (k) => ({ text: () => objects.get(k) }),
  },
  AI: { run: () => ({ data: [Array(1024).fill(0.03)] }) },
  INDEX: {
    upsert: (rows) => rows.forEach((x) => vectors.set(x.id, x)),
    deleteByIds: (ids) => ids.forEach((id) => vectors.delete(id)),
    query: () => ({
      matches: [...vectors.keys()].map((id) => ({ id, score: 0.9 })),
    }),
  },
  VECTORS: "on",
  REQUEST_DAILY: 1000,
  EMBED_DAILY: 100,
  VECTOR_MONTHLY: 1000,
  THRESHOLDS: "70,85,95,100",
};
const id = () => crypto.randomUUID(),
  owner = id(),
  other = id(),
  thread = id(),
  request = (op, b = {}, o = owner) =>
    operate(e, { op, owner: o, thread, ...b });
const messages = Array.from({ length: 70 }, (_, i) => ({
  role: "user",
  id: id(),
  createdAt: new Date(Date.now() - 4000000000 + i).toISOString(),
  content:
    i === 0
      ? "Important, toujours vérifier les marchandises de Chine"
      : "Produit numéro " + i,
}));
assert(compress(messages).includes("Chine"));
assert(simple("Bonjour !"));
assert.equal(
  segment([{ ...messages[0], payload: { temporary: true } }]).length,
  0,
);
assert(!safeText("code de paiement 1234").includes("1234"));
for (let i = 0; i < 2; i++)
  for (let start = 0; start < 70; start += 35)
    await request("sync", {
      summary: "",
      rows: segment(messages.slice(start, start + 35)),
    });
assert.equal((await request("stats")).messages, 70);
await assert.rejects(worker.scheduled(null, e));
assert.equal((await request("stats")).pending, 70);
broken = false;
for (let i = 0; i < 12; i++) await worker.scheduled(null, e);
assert.equal(objects.size, 70);
assert.equal(
  (await request("verify", { rows: segment(messages.slice(0, 3)) })).verified,
  3,
);
assert.equal(
  (await request("verify", { rows: segment(messages.slice(0, 3)) }, other))
    .verified,
  0,
);
const query = expand("Qu’avait-on dit concernant mes colis asiatiques ?").join(
  " ",
);
assert.match((await request("recall", { query })).hits[0].body, /Chine/);
const indexed = e.INDEX.query;
e.INDEX.query = () => ({ matches: [] });
const delayed = { query: "arrivage", semantic: true };
assert.equal((await request("recall", delayed)).hits.length, 0);
e.INDEX.query = indexed;
assert.match((await request("recall", delayed)).hits[0].body, /Chine/);
assert.equal((await request("recall", { query }, other)).hits.length, 0);
assert.match(
  (await request("recall", { query: "approvisionnement", semantic: true }))
    .hits[0].body,
  /Chine/,
);
assert.equal(
  (
    await request(
      "recall",
      { query: "approvisionnement", semantic: true },
      other,
    )
  ).hits.length,
  0,
);
await request("save", { slot: "Devise", value: "USD" });
await request("save", { slot: "devise", value: "XOF" });
assert.deepEqual(
  (await request("list")).facts.map((x) => x.value),
  ["XOF"],
);
assert.equal(
  (await request("recall", { query: "argent", semantic: true }, other)).facts
    .length,
  0,
);
e.INDEX.query = () => {
  throw Error();
};
assert.equal(
  (await request("recall", { query: "argent", semantic: true })).facts[0].value,
  "XOF",
);
await request("forget", { slot: "devise" });
await request("clear");
assert.equal((await request("stats")).dimensions, 0);
await request("remove");
await request("sync", { rows: segment(messages.slice(0, 3)), summary: "" });
for (let i = 0; i < 10; i++) await worker.scheduled(null, e);
assert.equal(
  objects.size + vectors.size + (await request("stats")).messages,
  0,
);
assert.equal((await request("recall", { query })).hits.length, 0);
assert.equal(
  (await request("recall", { query: "approvisionnement", semantic: true })).hits
    .length,
  0,
);
const list = [
  {
    role: "assistant",
    payload: { kind: "conversations", items: [{ id: owner }, { id: other }] },
  },
];
assert.equal(contactChoice(list, "Le deuxième").id, other);
assert.equal(contactChoice(list, "", { kind: "contact", id: owner }).id, owner);
assert.throws(() => contactChoice(list, "", { kind: "contact", id: id() }));
assert.throws(() =>
  contactChoice([...list, { role: "assistant" }], "", {
    kind: "contact",
    id: owner,
  }),
);
assert.equal(
  (await worker.fetch(new Request("https://example.org"), e, {})).status,
  403,
);
await assert.rejects(
  operate({ ...e, REQUEST_DAILY: 1 }, { op: "list", owner }),
  /quota/,
);
for (const [authorization, principal, allow] of [
  [undefined, owner, owner],
  ["Bearer wrong", owner, owner],
  ["Bearer demo", other, owner],
  ["Bearer demo", owner, "*"],
  ["Bearer demo", owner, ""],
  ["Bearer demo", owner + "/../", owner],
]) {
  const req = new Request("https://pilot.invalid", {
    method: "POST",
    headers: authorization ? { authorization } : {},
    body: JSON.stringify({ owner: principal, op: "list" }),
  });
  assert.equal(
    (
      await worker.fetch(
        req,
        { ...e, SERVER_KEY: "demo", IBX_MEMORY_USERS: allow },
        {},
      )
    ).status,
    403,
  );
}
process.env.IBX_MEMORY_URL = "https://pilot.invalid";
process.env.IBX_MEMORY_KEY = "demo";
process.env.IBX_MEMORY_USERS = "*";
assert.equal(enrolled(owner), false);
process.env.IBX_MEMORY_USERS = owner;
assert.equal(enrolled(owner), true);
assert.equal(enrolled(other), false);
objects.set("orders/private", "preserve");
sql.prepare("INSERT INTO trash VALUES(?, 'archive')").run("orders/private");
await assert.rejects(worker.scheduled(null, e), /archive prefix/);
assert.equal(objects.get("orders/private"), "preserve");
sql.prepare("DELETE FROM trash WHERE key=?").run("orders/private");
const wait = [];
const resp = await worker.fetch(
  new Request("https://example.org", {
    method: "POST",
    headers: { Authorization: "Bearer demo" },
    body: JSON.stringify({ owner, op: "list" }),
  }),
  { ...e, SERVER_KEY: "demo", IBX_MEMORY_USERS: owner },
  { waitUntil: (p) => wait.push(p) },
);
assert.equal(resp.status, 200);
await Promise.all(wait);
assert(
  (await request("stats")).usage.some(
    (x) => x.metric === "d1_reads" && x.n > 0,
  ),
);
await assert.rejects(
  operate({ ...e, ROW_READS: 1 }, { op: "list", owner }),
  /quota/,
);
sql.close();
console.log(
  "OK SQLite FTS5, 70 messages, replay, isolation, interruption, reprise, correction, oubli, suppression, sélection et quota. R2 et vecteurs simulés.",
);
