// Private Worker. Only the authenticated IBXpress server may supply an owner.
const uuid = /^[a-f0-9-]{36}$/i;
const today = () => new Date().toISOString().slice(0, 10);
const db = (e, q, ...args) => e.DB.prepare(q).bind(...args);
const all = async (e, ...args) => (await db(e, ...args).all()).results;
const first = (e, ...args) => db(e, ...args).first();
const run = (e, ...args) => db(e, ...args).run();
const spend = async (e, metric, n = 1, max = 1e8, period = today()) => {
  if (!(n <= max)) throw Error("quota");
  const r = await first(
    e,
    "INSERT INTO usage VALUES(?,?,?) ON CONFLICT(period,metric) DO UPDATE SET n=n+excluded.n WHERE n+excluded.n<=? RETURNING n",
    period,
    metric,
    n,
    max,
  );
  if (!r) throw Error("quota");
  return (r.n * 100) / max;
};
const words = (q) => [...new Set(q.match(/[\p{L}\d]{4,}/gu) || [])].slice(-10);
async function embedding(e, q) {
  await spend(e, "embeddings", 1, +e.EMBED_DAILY);
  const result = await e.AI.run("@cf/baai/bge-m3", { text: [q.slice(0, 512)] });
  if (result.data[0].length !== 1024) throw Error("dimensions");
  return result.data[0];
}
async function flush(e) {
  const now=Date.now()
  await e.DB.batch([
    db(e,"INSERT OR IGNORE INTO trash SELECT vector,'vector' FROM facts WHERE expires<=? AND vector IS NOT NULL",now),
    db(e,"DELETE FROM facts WHERE expires<=?",now)
  ])
  for (const row of await all(e, "SELECT * FROM trash LIMIT 8")) {
    if (row.kind === "vector") await e.INDEX.deleteByIds([row.key]);
    else await e.VAULT.delete(row.key);
    await run(e, "DELETE FROM trash WHERE key=?", row.key);
  }
  for (const r of await all(
    e,
    "SELECT * FROM turns WHERE ready=0 ORDER BY stamp LIMIT 6",
  )) {
    await spend(e, "r2write", 1, 20000);
    await e.VAULT.put(r.key, r.body);
    const ack = await run(
      e,
      "UPDATE turns SET ready=1 WHERE key=? AND owner=? AND thread=? AND id=?",
      r.key,
      r.owner,
      r.thread,
      r.id,
    );
    if (!ack.meta.changes) await e.VAULT.delete(r.key);
  }
  await run(
    e,
    "UPDATE turns SET body=NULL WHERE rowid IN (SELECT rowid FROM turns WHERE ready=1 AND body IS NOT NULL AND stamp<? LIMIT 50)",
    Date.now() - 30 * 86400000,
  );
}
export async function operate(e, b) {
  const { owner: o, thread: t, op } = b;
  if (!uuid.test(o)) throw Error("owner");
  const time = Date.now();
  if (op === "stats")
    return {
      usage: await all(
        e,
        "SELECT * FROM usage WHERE period IN (?,?)",
        today(),
        today().slice(0, 7),
      ),
      ...(await first(
        e,
        "SELECT (SELECT count(*) FROM turns) messages,(SELECT count(*) FROM turns WHERE ready=0) pending,(SELECT count(*) FROM facts) memories,(SELECT count(*) FROM facts WHERE vector IS NOT NULL)*1024 dimensions,(SELECT count(*) FROM trash) cleanup",
      )),
    };
  const deletion = ["forget", "clear", "remove"].includes(op);
  const level = deletion ? 0 : await spend(e, "requests", 1, +e.REQUEST_DAILY);
  const [cache, delay, classic, hard] = e.THRESHOLDS.split(",").map(Number);
  const vectors = e.VECTORS === "on" && level < classic && e.INDEX && e.AI;
  if (level >= hard) throw Error("quota");
  if (op === "remove" && uuid.test(t)) {
    await e.DB.batch([
      db(e, "INSERT OR REPLACE INTO threads VALUES(?,?,NULL,?,1)", o, t, time),
      db(
        e,
        "INSERT OR IGNORE INTO trash SELECT key,'archive' FROM turns WHERE owner=? AND thread=?",
        o,
        t,
      ),
      db(e, "DELETE FROM turns WHERE owner=? AND thread=?", o, t),
    ]);
    return { removed: true };
  }
  if(op==="verify"&&uuid.test(t)){
    let verified=0
    for(const r of b.rows.slice(0,30)){
      const found=await first(e,"SELECT key FROM turns WHERE owner=? AND thread=? AND id=? AND stamp=? AND ready=1",o,t,r.id,r.stamp)
      if(!found)continue
      await spend(e,"r2read",1,100000)
      if(await (await e.VAULT.get(found.key))?.text()===r.body)verified++
    }
    return {verified}
  }
  if (op === "sync" && uuid.test(t)) {
    const inserts = b.rows.slice(0, 40).map((r) => {
      if (
        !uuid.test(r.id) ||
        !Number.isFinite(r.stamp) ||
        typeof r.body !== "string"
      )
        throw Error("input");
      return db(
        e,
        "INSERT OR IGNORE INTO turns(owner,thread,id,stamp,body,key) SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM threads WHERE owner=? AND thread=? AND removed=1)",
        o,
        t,
        r.id,
        r.stamp,
        r.body.slice(0, 9000),
        o + "/" + t + "/" + r.id + ".txt",
        o,
        t,
      );
    });
    await e.DB.batch([
      db(
        e,
        "INSERT INTO threads VALUES(?,?,?,?,0) ON CONFLICT(owner,thread) DO UPDATE SET summary=excluded.summary,updated=excluded.updated WHERE removed=0 AND updated<=excluded.updated",
        o,
        t,
        b.summary.slice(0, 1500),
        Math.max(0, ...b.rows.map((r) => r.stamp)),
      ),
      ...inserts,
    ]);
    return await first(
      e,
      "SELECT count(*) total,sum(ready) archived FROM turns WHERE owner=? AND thread=?",
      o,
      t,
    );
  }
  if (["save", "clear", "forget"].includes(op)) {
    const slot = String(b.slot || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
    if (op !== "clear" && (!slot || slot.length > 80)) throw Error("slot");
    const list = [
      db(
        e,
        "INSERT OR IGNORE INTO trash SELECT vector,'vector' FROM facts WHERE owner=? AND (slot=? OR ?='clear') AND vector IS NOT NULL",
        o,
        slot,
        op,
      ),
      db(
        e,
        "DELETE FROM facts WHERE owner=? AND (slot=? OR ?='clear')",
        o,
        slot,
        op,
      ),
    ];
    const id = crypto.randomUUID();
    if (op === "save") {
      if (!b.value?.trim() || b.value.length > 512) throw Error("value");
      list.push(
        db(
          e,
          "INSERT INTO facts VALUES(?,?,?,?,?,?,?)",
          o,
          slot,
          b.value,
          Math.min(5, Math.max(1, Number(b.priority) || 3)),
          time,
          b.days ? time + 86400000 * Math.min(365, +b.days) : null,
          vectors && level < delay ? id : null,
        ),
      );
    }
    await e.DB.batch(list);
    if (op === "save" && vectors && level < delay) {
      try {
        await spend(e, "vectorWrites", 1, 120);
        await e.INDEX.upsert([
          {
            id,
            namespace: o,
            values: await embedding(e, slot + " " + b.value),
          },
        ]);
        if (
          !(await first(
            e,
            "SELECT 1 FROM facts WHERE owner=? AND vector=?",
            o,
            id,
          ))
        )
          await e.INDEX.deleteByIds([id]);
      } catch {
        await run(e,"INSERT OR IGNORE INTO trash VALUES(?,'vector')",id)
        await run(
          e,
          "UPDATE facts SET vector=NULL WHERE owner=? AND vector=?",
          o,
          id,
        );
      }
    }
    return { ok: true };
  }
  if (op === "list" || op === "recall") {
    const facts = await all(
      e,
      "SELECT slot,value,priority,updated,expires FROM facts WHERE owner=? AND (expires IS NULL OR expires>?) ORDER BY priority DESC,updated DESC,slot LIMIT 50 OFFSET ?",
      o,
      time,
      op === "list" ? Math.max(0, Number(b.offset) || 0) : 0,
    );
    if (op === "list") return { facts };
    const terms = words(b.query);
    const relevance=x=>terms.reduce((n,w)=>n+Number((x.slot+" "+x.value).toLowerCase().includes(w)),0)
    facts.sort((a,b)=>relevance(b)-relevance(a))
    const hits = terms.length
      ? await all(
          e,
          "SELECT t.id,t.thread,t.key,t.body,t.stamp FROM passages JOIN turns t ON passages.rowid=t.rowid WHERE passages MATCH ? AND t.owner=? ORDER BY rank LIMIT ?",
          terms.map((x) => x + "*").join(" OR "),
          o,
          level >= cache ? 1 : 4,
        )
      : [];
    let semantic = [];
    if (!hits.length && vectors && b.semantic && terms.length) {
      try {
        await spend(e, "queries", 1, +e.VECTOR_MONTHLY, today().slice(0, 7));
        const found = await e.INDEX.query(await embedding(e, b.query), {
          namespace: o,
          topK: 4,
        });
        for (const m of found.matches.filter((m) => m.score >= 0.55)) {
          const fact = await first(
            e,
            "SELECT slot,value FROM facts WHERE owner=? AND vector=? AND (expires IS NULL OR expires>?)",
            o,
            m.id,
            time,
          );
          if (fact) semantic.push(fact);
        }
      } catch {
        /* lexical fallback */
      }
    }
    for (const h of hits) {
      if (h.body === null)
        try {
          await spend(e, "r2read", 1, 100000);
          h.body = await (await e.VAULT.get(h.key))?.text();
        } catch {}
      delete h.key;
    }
    return {
      facts: [
        ...new Map([...semantic, ...facts].map((x) => [x.slot, x])).values(),
      ].slice(0, 10),
      hits: hits.filter((x) => x.body),
    };
  }
  throw Error("op");
}
export default {
  async scheduled(_, e) {
    await flush(e);
  },
  async fetch(req, e, ctx) {
    if (
      req.method !== "POST" ||
      !e.SERVER_KEY ||
      req.headers.get("authorization") !== "Bearer " + e.SERVER_KEY
    )
      return new Response(null, { status: 403 });
    try {
      const b = await req.json();
      const result = await operate(e, b);
      if (["remove", "sync", "save", "clear", "forget"].includes(b.op))
        ctx.waitUntil(flush(e).catch(() => {}));
      return Response.json(result, {
        headers: { "cache-control": "no-store" },
      });
    } catch (err) {
      return new Response(null, {
        status: err.message === "quota" ? 429 : 503,
      });
    }
  },
};
