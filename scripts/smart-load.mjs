import { rank, initial } from "../app/lib/smart/engine.ts";
import { performance } from "node:perf_hooks";
for (const n of [10000, 100000, 1000000]) {
  const start = performance.now(),
    pool = [];
  for (let i = 1; i <= n; i++) {
    const p = {
      id: String(i),
      seller: "s" + (i % 700),
      category: "c" + (i % 45),
      name: "Article " + i,
      stock: i % 5,
      price: (i % 60000) + 10,
      created_at: "2026-01-01",
      impressions: i % 144,
      sales: i % 20,
    };
    if (i % Math.floor(n / 600) === 0 && pool.length < 600) pool.push(p);
  }
  const prep = performance.now() - start,
    t = [];
  for (let i = 0; i < 30; i++) {
    const a = performance.now();
    const list = rank(pool, [], "session" + i, initial, Date.now(), 60);
    if (list.length !== 60) throw Error("page");
    t.push(performance.now() - a);
  }
  t.sort((a, b) => a - b);
  console.log({
    n,
    prep_ms: Math.round(prep),
    candidates: pool.length,
    p50_ms: t[14].toFixed(2),
    p95_ms: t[28].toFixed(2),
    rss_mib: Math.round(process.memoryUsage().rss / 1048576),
  });
}
