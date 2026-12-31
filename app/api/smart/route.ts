import { inspect, testers } from "../../lib/smart/notices";
import {
  createServiceClient,
  getRequestUser,
  requireUser,
  requireActivePermission,
} from "../../lib/supabaseServer";
import {
  handleApiError,
  jsonOk,
  HttpError,
  readJsonBody,
} from "../../lib/http";
import { check, uuid } from "../../lib/appearance/validation";
import { loadSellerIdForUser } from "../../lib/delivery/missionService";
import {
  settings,
  feed,
  sanitize,
  candidates,
  day,
  preview,
} from "../../lib/smart/service";
import {
  validate,
  initial,
  rank,
  clean,
  searchTerms,
} from "../../lib/smart/engine";
export const dynamic = "force-dynamic";
function unwrap(r: any) {
  if (r.error)
    throw new HttpError(
      503,
      "Données indisponibles. Vérifiez la migration 201.",
    );
  return r.data;
}
function rules(v: any) {
  try {
    return validate(v);
  } catch (e: any) {
    throw new HttpError(400, "Paramètre incorrect · " + e.message);
  }
}
export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams;
    if (q.get("view") === "admin" || q.get("view") === "seller") {
      const admin = q.get("view") === "admin";
      const { id } = admin
        ? await requireActivePermission(req, "platform.manage")
        : await requireUser(req);
      const db = createServiceClient();
      const seller = admin ? null : await loadSellerIdForUser(db, id);
      if (!admin && !seller) throw new HttpError(403, "Boutique requise");
      const hi = q.has("to") ? Date.parse(q.get("to")!) + day : Date.now(),
        lo = q.has("from") ? Date.parse(q.get("from")!) : hi - 7 * day;
      check(
        hi > lo &&
          hi - lo <= 93 * day &&
          hi <= Date.now() + day &&
          lo >= Date.now() - 366 * day,
      );
      const report = async (a: number, b: number) =>
        unwrap(
          await db.rpc("smart_report", {
            lo: new Date(a).toISOString(),
            hi: new Date(b).toISOString(),
            shop_id: seller,
          }),
        );
      const [current, previous] = await Promise.all([
        report(lo, hi),
        report(2 * lo - hi, lo),
      ]);
      if (!admin) return jsonOk({ current, previous });
      const [versions, flags, pool, s, notices, resources] = await Promise.all([
        db
          .from("smart_versions")
          .select("*")
          .order("id", { ascending: false })
          .limit(30),
        db
          .from("smart_anomalies")
          .select("*")
          .order("day", { ascending: false })
          .limit(30),
        candidates(db),
        settings(db),
        db.rpc("smart_notifications", {
          lo: new Date(lo).toISOString(),
          hi: new Date(hi).toISOString(),
        }),
        db.rpc("smart_resources"),
      ]);
      return jsonOk({
        current,
        previous,
        versions: unwrap(versions),
        flags: unwrap(flags),
        notices: notices.data,
        resources: resources.data,
        testers: await testers(db),
        pool,
        live: s.rules,
        version: s.version,
      });
    }
    const uid = (await getRequestUser(req))?.id;
    const s = await settings(createServiceClient(), uid);
    return jsonOk({
      installed: s.installed,
      enabled: s.enabled,
      version: s.version,
      personal: s.personal,
      alerts: s.alerts,
      reminder: s.reminder,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
const orders = new Map<string, { expires: number; ids: string[] }>();
export async function POST(req: Request) {
  try {
    check(Number(req.headers.get("content-length") || 0) < 32000);
    const started = Date.now();
    const b: any = await readJsonBody(req);
    const op = b.op;
    const admin = [
      "draft",
      "live",
      "restore",
      "stop",
      "simulate",
      "inspect",
      "push",
    ].includes(op);
    check(admin || ["feed", "events", "choice", "find"].includes(op));
    const uid = admin
      ? (await requireActivePermission(req, "platform.manage")).id
      : op === "feed" || op === "find"
        ? (await getRequestUser(req))?.id
        : (await requireUser(req)).id;
    const db = createServiceClient();
    if (op !== "stop") {
      const rate = await db.rpc("consume_rate_limit", {
        p_key: "smart:" + op + ":" + (uid || "public"),
        p_limit: !uid ? 600 : op === "events" ? 15 : 40,
        p_window_seconds: 60,
      });
      if (rate.error || !rate.data)
        throw new HttpError(429, "Réessayez plus tard.");
    }
    if (op === "find") {
      check(
        typeof b.query === "string" &&
          b.query.length <= 70 &&
          Number.isInteger(b.offset ?? 0) &&
          (b.offset ?? 0) >= 0 &&
          (b.offset ?? 0) <= 3600,
      );
      const terms = searchTerms(b.query);
      const result = terms.length
        ? await db.rpc("smart_find", { terms, skip_n: b.offset ?? 0 })
        : { data: [] };
      return jsonOk({ items: result.data || [] });
    }
    if (op === "inspect" || op === "push") {
      check(
        uuid(b.buyer) &&
          (op !== "push" ||
            (b.confirm === true &&
              typeof b.topic === "string" &&
              b.topic.length > 0)),
      );
      return jsonOk(await inspect(db, b.buyer, op === "push", b.topic));
    }
    if (admin) {
      let c = op === "stop" ? initial : rules(b.rules);
      if (op === "simulate") {
        check(Number.isInteger(b.hour) && b.hour >= 0 && b.hour <= 23);
        const pool = await candidates(db);
        const now = Date.now(),
          at = new Date(now).toISOString();
        const sample = pool
          .filter((p) =>
            b.profile === "budget"
              ? p.price < p.median
              : b.profile === "mixed"
                ? true
                : b.profile === "mode"
                  ? /mode|robe|fashion|chaussure/.test(
                      clean(p.name + " " + p.category),
                    )
                  : b.profile === "phone"
                    ? /phone|telephone|mobile/.test(
                        clean(p.name + " " + p.category),
                      )
                    : false,
          )
          .slice(0, 6);
        const products = rank(
          pool,
          sample.map((p) => ({ kind: "cart", product: p.id, at })),
          "simulation",
          c,
          now,
          20,
        );
        const p = products[0];
        const current = p
          ? unwrap(
              await db
                .from("public_products")
                .select("id,price,name,public_stock")
                .eq("id", p.id)
                .maybeSingle(),
            )
          : null;
        const notification = preview(
          current && p
            ? { ...p, ...current, stock: current.public_stock }
            : null,
          c,
          {
            consent: b.consent === true,
            hour: Number(b.hour),
            times: b.sent ? [now - 3600000] : [],
            week: b.sent ? 1 : 0,
            repeat: false,
          },
          now,
        );
        return jsonOk({ products, notification, samples: sample.length });
      }
      check(b.confirm === true && Number.isSafeInteger(b.base));
      if (op === "restore" || op === "live") {
        const v = unwrap(
          await db
            .from("smart_versions")
            .select("*")
            .eq("id", op === "live" ? b.base : b.source)
            .single(),
        );
        check(
          v && (op === "live" ? v.action === "draft" : v.action !== "draft"),
        );
        const saved = rules(v.rules);
        if (op === "live")
          check(
            JSON.stringify(saved) === JSON.stringify(c),
            "Enregistrez le brouillon avant de publier.",
          );
        c = saved;
      }
      return jsonOk({
        id: unwrap(
          await db.rpc("smart_save", {
            who: uid,
            op,
            base: b.base,
            payload: c,
          }),
        ),
      });
    }
    if (op === "choice") {
      check(typeof b.personal === "boolean" && typeof b.alerts === "boolean");
      unwrap(
        await db.rpc("smart_choice", {
          who: uid,
          personalize: b.personal,
          notify_me: b.alerts,
          wipe: b.reset === true,
        }),
      );
      if (b.reminder !== undefined) {
        const saved = await db
          .from("smart_consent")
          .update({
            coin_reminder: !!b.alerts && b.personal && b.reminder === true,
          })
          .eq("buyer", uid);
        if (saved.error && b.reminder)
          throw new HttpError(503, "Rappel indisponible.");
      }
      return jsonOk({ saved: true });
    }
    const state = await settings(db, uid);
    if (!state.enabled) return jsonOk({ enabled: false, ids: [] });
    if (op === "events") {
      check(Array.isArray(b.events) && b.events.length <= 40);
      return jsonOk({
        accepted:
          state.personal && b.owner === uid
            ? unwrap(
                await db.rpc("smart_ingest", {
                  who: uid,
                  items: sanitize(b.events),
                }),
              )
            : 0,
      });
    }
    check(
      Array.isArray(b.ids) &&
        b.ids.length <= 240 &&
        b.ids.every(uuid) &&
        typeof b.seed === "string" &&
        b.seed.length <= 60,
    );
    const key = JSON.stringify([
      uid,
      state.version,
      state.personal,
      state.since,
      b.ids,
      b.seed,
      b.discover,
    ]);
    const cached = orders.get(key);
    const hit = !!cached && cached.expires > Date.now();
    const ids = hit
      ? cached!.ids
      : (await feed(db, uid, state, b.ids, b.seed, b.discover === true)).map(
          (p) => p.id,
        );
    if (!hit) {
      if (orders.size >= 256) orders.delete(orders.keys().next().value!);
      orders.set(key, { ids, expires: Date.now() + 60000 });
    }
    await db
      .from("smart_runtime")
      .insert({ op, hit, ms: Date.now() - started });
    return jsonOk({
      enabled: true,
      ids,
      version: state.version,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
