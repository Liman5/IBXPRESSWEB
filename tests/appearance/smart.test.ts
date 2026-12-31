import test from "node:test";
import assert from "node:assert/strict";
import {
  initial,
  rank,
  validate,
  relevance,
  keyword,
} from "../../app/lib/smart/engine";
import {
  sanitize,
  preview,
  personalize,
  settings,
} from "../../app/lib/smart/service";
import { GET, POST } from "../../app/api/smart/route";
const now = Date.UTC(2026, 11, 25, 10),
  at = new Date(now).toISOString();
const pool = Array.from({ length: 100 }, (_, i) => ({
  id: String(i),
  name: i % 2 ? "Téléphone Motorola" : "Chaussures",
  category: i % 2 ? "mobile" : "mode",
  seller: String(i % 7),
  stock: 5,
  price: 10000,
  created_at: i % 3 ? at : "2024-01-01",
  sales: i % 4,
  stars: 5,
  reviews: 8,
  impressions: i % 4,
}));
test("Configuration bornée, arrêt par défaut", () => {
  assert.equal(validate(initial).rollout, 0);
  for (const patch of [
    { daily: 4 },
    { view: NaN },
    { sellerCap: 0 },
    { quality: 40 },
    { rotation: 200 },
    { quietEnd: 22 },
    { template: "<script>" },
  ])
    assert.throws(() => validate({ ...initial, ...patch }));
});
test("Classement stable, rotation, exploration, diversité et pagination sans doublon", () => {
  const list = rank(pool, [], "a", initial, now);
  assert.deepEqual(list, rank(pool, [], "a", initial, now));
  assert.notDeepEqual(list, rank(pool, [], "b", initial, now));
  assert.equal(new Set(list.map((x) => x.id)).size, 100);
  for (let i = 0; i < 40; i++) {
    const w = list.slice(i, i + 10);
    for (const p of w)
      assert.ok(w.filter((x) => x.seller === p.seller).length <= 3);
  }
  const head = list.slice(0, 20);
  assert.ok(head.some((x) => x.age > 100));
  assert.ok(head.some((x) => x.age === 0));
  assert.equal(head.filter((x) => x.lane === "rotation").length, 3);
});
test("Achat et refus, rupture, doublons, pertinence du profil", () => {
  const list = rank(
    [...pool, ...pool, { ...pool[0], id: "x", stock: 0 }],
    [
      { kind: "purchase", at, product: "1" },
      { kind: "ignore", at, product: "2" },
    ],
    "a",
    initial,
    now,
  );
  assert.equal(list.length, 98);
  assert.ok(!list.some((p) => ["1", "2", "x"].includes(p.id)));
  assert.ok(
    list.find((x) => x.id === "3")!.interest >
      list.find((x) => x.id === "4")!.interest,
  );
  assert.deepEqual(rank([], [], "a"), []);
});
test("Recherche pertinente avec fautes et synonymes, aucune donnée personnelle", () => {
  assert.ok(relevance(pool[1], "motrola") > 0);
  assert.ok(relevance(pool[1], "smartphone") > 0);
  assert.equal(relevance(pool[1], "sac rose"), 0);
  assert.equal(keyword("contact@example.org"), "");
  assert.deepEqual(
    sanitize([
      { kind: "purchase", product: pool[0].id },
      { kind: "empty", term: "22890000000" },
      { kind: "search", term: "secret" },
    ]),
    [],
  );
  assert.equal(
    sanitize([{ kind: "search", term: "Téléphone", price: 1 }])[0].term,
    "telephone",
  );
});
test("Simulation seule, politique FCM plus restrictive, repos, seuil et stock", () => {
  const p = { ...pool[0], score: 80 };
  const ctx = {
    hour: 10,
    week: 0,
    times: [] as number[],
    repeat: false,
    consent: true,
  };
  assert.equal(preview(p, initial, ctx, now).reason, null);
  for (const patch of [
    { consent: false },
    { week: 10 },
    { hour: 23 },
    { hour: 6 },
    { times: [now - 9 * 3600000] },
    { repeat: true },
  ])
    assert.ok(preview(p, initial, { ...ctx, ...patch }, now).reason);
  for (const daily of [0, 1, 2, 3]) {
    const test = (n: number) =>
      preview(
        p,
        { ...initial, daily, gap: 120 },
        {
          ...ctx,
          times: Array.from(
            { length: n },
            (_, i) => now - (i + 1) * 3 * 3600000,
          ),
        },
        now,
      );
    assert.equal(test(daily).reason, "Quota");
    if (daily) assert.equal(test(daily - 1).reason, null);
  }
  for (const patch of [{ score: 0 }, { stock: 0 }])
    assert.ok(preview({ ...p, ...patch }, initial, ctx, now).reason);
});
test("Panne du serveur · ordre commercial conservé", async () => {
  assert.equal(await personalize({}, "user", pool, (x) => x.id), pool);
});
test("Lecture et écriture réservées aux administrateurs", async () => {
  const url = "http://localhost/api/smart?view=admin";
  for (const res of [
    await GET(new Request(url)),
    await POST(
      new Request(url, {
        method: "POST",
        body: JSON.stringify({ op: "stop", base: 0, confirm: true }),
      }),
    ),
  ])
    assert.ok([401, 403].includes(res.status));
});
