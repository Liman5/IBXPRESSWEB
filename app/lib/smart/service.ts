import {
  initial,
  rank,
  validate,
  stable,
  keyword,
  type Rules,
  type Item,
  type Signal,
} from "./engine";
import { evaluateQuota } from "../notifications/quotas";
import { renderNotification } from "../notifications/render";
import { uuid } from "../appearance/validation";
export const day = 86400000;
export function sanitize(events: any[]) {
  return events.slice(0, 40).flatMap((e: any) => {
    if (
      !e ||
      ![
        "search",
        "empty",
        "impression",
        "click",
        "view",
        "cart",
        "remove",
        "favorite",
        "share",
        "category",
        "ignore",
        "coins",
        "coupon",
        "open",
        "ad",
      ].includes(e.kind)
    )
      return [];
    const search = ["search", "empty"].includes(e.kind);
    const term = search && typeof e.term === "string" ? keyword(e.term) : "";
    if (search ? !term : !uuid(e.product)) return [];
    return [
      {
        kind: e.kind,
        place: [
          "recommend",
          "home",
          "search",
          "detail",
          "cart",
          "coins",
          "coupon",
          "affiliate",
          "favorite",
          "category",
        ].includes(e.place)
          ? e.place
          : "other",
        product: search ? null : e.product,
        term,
      },
    ];
  });
}
export async function settings(db: any, uid?: string) {
  const [v, p] = await Promise.all([
    db
      .from("smart_versions")
      .select("id,rules,action")
      .neq("action", "draft")
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    uid
      ? db.from("smart_consent").select("*").eq("buyer", uid).maybeSingle()
      : null,
  ]);
  const rules = v.data ? validate(v.data.rules) : initial;
  return {
    installed: !v.error,
    enabled:
      !!v.data &&
      v.data.action !== "stop" &&
      stable(uid || "anonymous") * 100 < rules.rollout,
    version: v.data?.id || 0,
    rules,
    personal: !!p?.data?.personal,
    alerts: !!p?.data?.alerts,
    reminder: !!p?.data?.coin_reminder,
    since: p?.data?.since,
  };
}
export async function candidates(
  db: any,
  ids: string[] = [],
  history: string[] = [],
): Promise<Item[]> {
  const select = () => db.from("smart_pool").select("*");
  const extra = Array.from(new Set([...history, ...ids])).slice(0, 300);
  const rows = await Promise.all([
    select()
      .order("impressions")
      .order("last_seen", { nullsFirst: true })
      .order("rotation_key")
      .limit(180),
    select().order("recent", { ascending: false }).order("id").limit(140),
    select().order("created_at", { ascending: false }).limit(100),
    ...(extra.length ? [select().in("id", extra)] : []),
  ]);
  if (rows.some((x) => x.error)) throw Error("catalogue");
  return [
    ...new Map<string, Item>(
      rows.flatMap((x) => x.data).map((p) => [p.id, p]),
    ).values(),
  ];
}
export async function feed(
  db: any,
  uid: string | undefined,
  state: Awaited<ReturnType<typeof settings>>,
  ids: string[],
  seed: string,
  discover = false,
) {
  const events: Signal[] = [];
  if (uid && state.personal) {
    const since = new Date(
      Math.max(
        Date.parse(state.since),
        Date.now() - state.rules.retention * day,
      ),
    ).toISOString();
    const [interests, hist, paid] = await Promise.all([
      db
        .from("smart_interest")
        .select("product,kind,at,strength")
        .eq("buyer", uid)
        .order("at", { ascending: false })
        .limit(150),
      db
        .from("smart_events")
        .select("product,kind,at,term")
        .eq("buyer", uid)
        .gte("at", since)
        .eq("kind", "search")
        .order("at", { ascending: false })
        .limit(200),
      db
        .from("smart_paid")
        .select("product,at")
        .eq("buyer", uid)
        .gte("at", since)
        .order("at", { ascending: false })
        .limit(50),
    ]);
    if (hist.error || paid.error) throw Error("historique");
    events.push(
      ...paid.data.map((x: any) => ({ ...x, kind: "purchase" })),
      ...(interests.data || []),
      ...hist.data.slice(0, 50),
    );
  }
  const pool = await candidates(
    db,
    ids,
    events
      .map((x) => x.product!)
      .filter(Boolean)
      .slice(0, 60),
  );
  const scope = new Set(ids);
  return rank(
    pool,
    events,
    seed,
    state.rules,
    Date.now(),
    ids.length && !discover ? pool.length : 144,
  ).filter((x) => discover || !scope.size || scope.has(x.id));
}
export async function personalize(
  db: any,
  uid: string,
  items: any[],
  id: (x: any) => string,
) {
  try {
    const s = await settings(db, uid);
    if (!s.enabled || !s.personal || !items.length) return items;
    const ids = items.map(id).filter(uuid).slice(0, 100);
    if (!ids.length) return items;
    const positions = new Map(
      (
        await feed(db, uid, s, ids, "commerce" + Math.floor(Date.now() / day))
      ).map((p, i) => [p.id, i]),
    );
    return [...items].sort(
      (a, b) => (positions.get(id(a)) ?? 999) - (positions.get(id(b)) ?? 999),
    );
  } catch {
    return items;
  }
}
export function preview(
  p: any,
  c: Rules,
  ctx: {
    consent: boolean;
    hour: number;
    week: number;
    times: number[];
    repeat: boolean;
  },
  now = Date.now(),
) {
  const { hour, week, times } = ctx;
  const quiet =
    c.quietStart > c.quietEnd
      ? hour >= c.quietStart || hour < c.quietEnd
      : hour >= c.quietStart && hour < c.quietEnd;
  const quota = evaluateQuota({
    smartLimit: c,
    category: "recommendations",
    level: "marketing",
    now: new Date(now),
    state: {
      countLastHour: times.filter((t) => now - t < 3600000).length,
      countLastDay: times.filter((t) => now - t < day).length,
      lastSentAt: times.length
        ? new Date(Math.max(...times)).toISOString()
        : null,
    },
  });
  const reason = !ctx.consent
    ? "Consentement absent"
    : !p || p.stock <= 0 || p.price <= 0
      ? "Indisponible"
      : p.score < c.threshold
        ? "Pertinence"
        : quiet
          ? "Repos"
          : ctx.repeat
            ? "Déjà proposé"
            : !quota.allowed ||
                week >= c.weekly ||
                times.filter((t) => now - t < day).length >= c.daily ||
                times.some((t) => now - t < c.gap * 60000)
              ? "Quota"
              : null;
  if (reason) return { reason };
  return {
    ...renderNotification("recommendation.digest", {
      deepLink: "/marketplace/product/" + p.id,
    }),
    body: c.template
      .replaceAll("{name}", () => p.name)
      .replaceAll("{price}", String(p.price)),
    reason: null,
  };
}
