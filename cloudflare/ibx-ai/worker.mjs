// Private Worker. Only the authenticated IBXpress server may supply an owner.
import {
  archiveKey,
  validId,
  getArchive,
  putArchive,
  deleteArchive,
} from "./vault.mjs";
const today = () => new Date().toISOString().slice(0, 10);
const db = (e, q, ...args) => e.DB.prepare(q).bind(...args);
function measured(e, result) {
  if (!e.meter) return result;
  for (const x of Array.isArray(result) ? result : [result]) {
    const m = x.meta;
    if (!m || typeof m.rows_read !== "number") continue;
    e.meter.reads = (e.meter.reads || 0) + m.rows_read;
    e.meter.writes = (e.meter.writes || 0) + m.rows_written;
    if (m.size_after) e.meter.size = m.size_after;
  }
  return result;
}
const all = async (e, ...args) =>
  measured(e, await db(e, ...args).all()).results;
const first = async (e, ...args) => (await all(e, ...args))[0];
const run = async (e, ...args) => measured(e, await db(e, ...args).run());
const batch = async (e, list) => measured(e, await e.DB.batch(list));
async function logUsage(e) {
  const m = e.meter;
  if (m?.reads === undefined) return;
  const ops = Object.entries(m).map(([name, n]) =>
    db(
      e,
      "INSERT INTO usage VALUES(?,?,?) ON CONFLICT(period,metric) DO UPDATE SET n=CASE WHEN metric='d1_size' THEN excluded.n ELSE n+excluded.n END",
      today(),
      "d1_" + name,
      n,
    ),
  );
  await e.DB.batch(ops);
}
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
// Only identifiers are cached. All reads resolve through the current owner-scoped rows.
const matchCache = new Map();
async function nearest(e, o, query, ttl) {
  const key =
    o +
    ":" +
    Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(query)),
      ),
    ).join(".");
  const saved = matchCache.get(key);
  if (saved?.expires > Date.now()) return saved.matches;
  await spend(e, "queries", 1, +e.VECTOR_MONTHLY, today().slice(0, 7));
  const found = await e.INDEX.query(await embedding(e, query), {
    namespace: o,
    topK: 4,
  });
  const matches = found.matches.filter((m) => m.score >= 0.55).map((m) => m.id);
  // An upsert may have been accepted but not yet be searchable.
  if (!matches.length) return matches;
  if (matchCache.size >= 120) matchCache.delete(matchCache.keys().next().value);
  matchCache.set(key, { matches, expires: Date.now() + ttl });
  return matches;
}
async function indexExcerpt(e, o, t, r) {
  const vector = crypto.randomUUID();
  const insert = await run(
    e,
    "INSERT OR IGNORE INTO sources SELECT owner,thread,id,? FROM turns WHERE owner=? AND thread=? AND id=?",
    vector,
    o,
    t,
    r.id,
  );
  if (!insert.meta.changes) return;
  try {
    await spend(e, "vectorWrites", 1, 120);
    await e.INDEX.upsert([
      { id: vector, namespace: o, values: await embedding(e, r.body) },
    ]);
    if (
      !(await first(
        e,
        "SELECT 1 FROM sources WHERE owner=? AND vector=?",
        o,
        vector,
      ))
    )
      await e.INDEX.deleteByIds([vector]);
  } catch {
    await batch(e, [
      db(e, "INSERT OR IGNORE INTO trash VALUES(?,'vector')", vector),
      db(e, "DELETE FROM sources WHERE owner=? AND vector=?", o, vector),
    ]);
  }
}
async function flush(e, scheduled = true) {
  const now = Date.now();
  if (scheduled)
    await batch(e, [
      db(
        e,
        "INSERT OR IGNORE INTO trash SELECT vector,'vector' FROM facts WHERE expires<=? AND vector IS NOT NULL",
        now,
      ),
      db(e, "DELETE FROM facts WHERE expires<=?", now),
    ]);
  let deleted = 0, writtenBytes = 0;
  for (const row of await all(
    e,
    "SELECT * FROM trash LIMIT ?",
    scheduled ? 8 : 2,
  )) {
    if (row.kind === "vector") await e.INDEX.deleteByIds([row.key]);
    else if (row.kind === "archive") {
      await deleteArchive(e, row.key);
      deleted++;
    } else throw Error("unknown cleanup");
    await run(e, "DELETE FROM trash WHERE key=?", row.key);
  }
  for (const r of await all(
    e,
    "SELECT * FROM turns WHERE ready=0 ORDER BY stamp LIMIT ?",
    scheduled ? 6 : 2,
  )) {
    await spend(e, "r2write", 1, 20000);
    await putArchive(e, r);
    writtenBytes += new TextEncoder().encode(r.body).length;
    const ack = await run(
      e,
      "UPDATE turns SET ready=1 WHERE key=? AND owner=? AND thread=? AND id=?",
      r.key,
      r.owner,
      r.thread,
      r.id,
    );
    if (!ack.meta.changes) await deleteArchive(e, r.key);
  }
  if (deleted) await spend(e, "r2_deleted", deleted);
  if (writtenBytes) await spend(e, "r2_bytes_written", writtenBytes, Number.MAX_SAFE_INTEGER);
  if (scheduled)
    await run(
      e,
      "UPDATE turns SET body=NULL WHERE rowid IN (SELECT rowid FROM turns WHERE ready=1 AND body IS NOT NULL AND stamp<? LIMIT 50)",
      Date.now() - 30 * 86400000,
    );
}
export async function operate(e, b) {
  const { owner: o, thread: t, op } = b;
  if (!validId(o)) throw Error("owner");
  if (t !== undefined && !validId(t)) throw Error("thread");
  const time = Date.now();
  if (["remove", "save", "forget", "clear"].includes(op))
    for (const key of matchCache.keys())
      if (key.startsWith(o + ":")) matchCache.delete(key);
  if (op === "stats")
    return {
      limits: {
        requests: +e.REQUEST_DAILY,
        embeddings: +e.EMBED_DAILY,
        queries: +e.VECTOR_MONTHLY,
        d1_reads: +e.ROW_READS,
        d1_writes: +e.ROW_WRITES,
        d1_size: +e.SIZE_BYTES,
        r2write: 20000,
        r2read: 100000,
        vectorWrites: 120,
      },
      usage: await all(
        e,
        "SELECT * FROM usage WHERE period IN (?,?)",
        today(),
        today().slice(0, 7),
      ),
      ...(await first(
        e,
        "SELECT (SELECT count(*) FROM turns) messages,(SELECT count(*) FROM turns WHERE ready=0) pending,(SELECT count(*) FROM facts) memories,((SELECT count(*) FROM facts WHERE vector IS NOT NULL)+(SELECT count(*) FROM sources))*1024 dimensions,(SELECT count(*) FROM trash) cleanup",
      )),
    };
  const deletion = ["forget", "clear", "remove"].includes(op);
  let level = 0;
  if (!deletion) {
    level = await spend(e, "requests", 1, +e.REQUEST_DAILY);
    const totals = await all(
      e,
      "SELECT metric,n FROM usage WHERE period=? AND metric IN ('d1_reads','d1_writes','d1_size')",
      today(),
    );
    const limits = {
      d1_reads: Number(e.ROW_READS || 3500000),
      d1_writes: Number(e.ROW_WRITES || 75000),
      d1_size: Number(e.SIZE_BYTES || 400000000),
    };
    for (const row of totals)
      level = Math.max(level, (100 * row.n) / limits[row.metric]);
  }
  const [cache, delay, classic, hard] = e.THRESHOLDS.split(",").map(Number);
  const vectors = e.VECTORS === "on" && level < classic && e.INDEX && e.AI;
  if (level >= hard) throw Error("quota");
  if (op === "remove" && validId(t)) {
    await batch(e, [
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
  if (op === "verify" && validId(t)) {
    if (
      !Array.isArray(b.rows) ||
      b.rows.length > 30 ||
      b.rows.some((r) => !validId(r.id))
    )
      throw Error("input");
    const wanted = new Map(b.rows.map((r) => [r.id, r]));
    if (!wanted.size) return { verified: 0 };
    const found = await all(
      e,
      `SELECT id,key,stamp FROM turns WHERE owner=? AND thread=? AND ready=1 AND id IN (${Array.from(wanted, () => "?").join(",")})`,
      o,
      t,
      ...wanted.keys(),
    );
    const ready = found.filter((r) => wanted.get(r.id).stamp === r.stamp);
    if (ready.length) await spend(e, "r2read", ready.length, 100000);
    let verified = 0;
    for (const row of ready) {
      if (
        (await getArchive(e, { ...row, owner: o, thread: t })) ===
        wanted.get(row.id).body
      )
        verified++;
    }
    return { verified };
  }
  if (op === "sync" && validId(t)) {
    if (!Array.isArray(b.rows) || b.rows.length > 40) throw Error("input");
    const rows = b.rows.map((r) => {
      if (
        !validId(r.id) ||
        !Number.isFinite(r.stamp) ||
        typeof r.body !== "string"
      )
        throw Error("input");
      return [r.id, r.stamp, r.body.slice(0, 9000), archiveKey(o, t, r.id)];
    });
    // Two D1 statements in one atomic batch, independent of the segment length.
    await batch(e, [
      db(
        e,
        "INSERT INTO threads VALUES(?,?,?,?,0) ON CONFLICT(owner,thread) DO UPDATE SET summary=excluded.summary,updated=excluded.updated WHERE removed=0 AND updated<=excluded.updated",
        o,
        t,
        b.summary.slice(0, 1500),
        Math.max(0, ...b.rows.map((r) => r.stamp)),
      ),
      db(
        e,
        `INSERT OR IGNORE INTO turns(owner,thread,id,stamp,body,key)
        SELECT ?,?,json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),json_extract(value,'$[3]')
        FROM json_each(?) WHERE NOT EXISTS(SELECT 1 FROM threads WHERE owner=? AND thread=? AND removed=1)`,
        o,
        t,
        JSON.stringify(rows),
        o,
        t,
      ),
    ]);
    if (vectors && level < delay) {
      const useful = b.rows.filter(
        (r) =>
          r.body.startsWith("user · ") &&
          r.body.length >= 40 &&
          /décidé|important|objectif|convenu|retenir|préférence|priorité|projet|échéance/i.test(
            r.body,
          ),
      );
      if (useful.length)
        await indexExcerpt(e, o, t, useful.at(-1)).catch(() => {});
    }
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
    if (op === "clear")
      list.push(
        db(
          e,
          "INSERT OR IGNORE INTO trash SELECT vector,'vector' FROM sources WHERE owner=?",
          o,
        ),
        db(e, "DELETE FROM sources WHERE owner=?", o),
        db(e, "UPDATE threads SET summary=NULL WHERE owner=?", o),
      );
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
    await batch(e, list);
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
        await run(e, "INSERT OR IGNORE INTO trash VALUES(?,'vector')", id);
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
    const relevance = (x) =>
      terms.reduce(
        (n, w) =>
          n + Number((x.slot + " " + x.value).toLowerCase().includes(w)),
        0,
      );
    facts.sort((a, b) => relevance(b) - relevance(a));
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
        for (const id of await nearest(
          e,
          o,
          typeof b.semanticQuery === "string" ? b.semanticQuery : b.query,
          level >= cache ? 120000 : 30000,
        )) {
          const fact = await first(
            e,
            "SELECT slot,value FROM facts WHERE owner=? AND vector=? AND (expires IS NULL OR expires>?)",
            o,
            id,
            time,
          );
          if (fact) semantic.push(fact);
          else {
            const source = await first(
              e,
              "SELECT t.id,t.thread,t.key,t.body,t.stamp FROM sources s JOIN turns t ON s.owner=t.owner AND s.thread=t.thread AND s.id=t.id WHERE s.owner=? AND s.vector=?",
              o,
              id,
            );
            if (source) hits.push(source);
          }
        }
      } catch {
        /* lexical fallback */
      }
    }
    for (const h of hits) {
      if (h.body === null)
        try {
          await spend(e, "r2read", 1, 100000);
          h.body = await getArchive(e, { ...h, owner: o });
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
  async scheduled(_, env) {
    const e = { ...env, meter: {} };
    try {
      await flush(e);
      await run(
        e,
        "INSERT INTO usage VALUES(?, 'cron_ok', ?) ON CONFLICT(period,metric) DO UPDATE SET n=excluded.n",
        today(),
        Date.now(),
      );
    } catch (error) {
      await run(
        e,
        "INSERT INTO usage VALUES(?, 'cron_error', ?) ON CONFLICT(period,metric) DO UPDATE SET n=excluded.n",
        today(),
        Date.now(),
      );
      throw error;
    } finally {
      await logUsage(e);
    }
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
      if (
        !validId(b?.owner) ||
        !e.IBX_MEMORY_USERS?.split(",").includes(b.owner)
      )
        return new Response(null, { status: 403 });
      const requestEnv = { ...e, meter: {} };
      const result = await operate(requestEnv, b);
      if (["remove", "sync", "save", "clear", "forget"].includes(b.op))
        ctx.waitUntil(
          flush(requestEnv, false).finally(() => logUsage(requestEnv)),
        );
      else ctx.waitUntil(logUsage(requestEnv));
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
