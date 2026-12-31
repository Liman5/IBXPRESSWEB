import { notifyEvent } from "../notifications/service";
import { loadQuietHoursSettings } from "../notifications/preferences";
import { settings, feed, day } from "./service";
import { HttpError } from "../http";
const artwork = (name: string) =>
  "https://ibxpressweb.vercel.app/benefits/" + name + ".webp";
export async function testers(db: any) {
  const { data } = await db
    .from("smart_testers")
    .select("alias,buyer,automatic")
    .limit(10);
  return data || [];
}
async function endpoint(db: any, uid: string) {
  const { data: t } = await db
    .from("smart_testers")
    .select("*")
    .eq("buyer", uid)
    .single();
  if (!t) throw new HttpError(403, "Compte hors liste Preview.");
  const { data: d } = await db
    .from("push_tokens")
    .select("id,token,last_seen_at,device_name")
    .eq("platform", "android")
    .eq("id", t.device)
    .eq("user_id", uid)
    .eq("is_active", true)
    .single();
  if (!d || !/^Expo(nent)?PushToken\[.+\]$/.test(d.token))
    throw new HttpError(409, "Aucun appareil Android actif.");
  const { data: linked } = await db
    .from("push_tokens")
    .select("user_id,last_seen_at")
    .eq("token", d.token)
    .eq("is_active", true)
    .order("last_seen_at", { ascending: false })
    .limit(2);
  if (
    !linked?.length ||
    linked[0].user_id !== uid ||
    linked[0].last_seen_at === linked[1]?.last_seen_at
  )
    throw new HttpError(409, "Reconnectez le compte test sur cet appareil.");
  return { ...t, name: d.device_name };
}
export async function inspect(
  db: any,
  uid: string,
  send = false,
  expected?: string,
) {
  const t = await endpoint(db, uid);
  const s = await settings(db, uid),
    c = s.rules;
  const [interests, history, flag, quiet, gate] = await Promise.all([
    db
      .from("smart_interest")
      .select("kind,strength,product")
      .eq("buyer", uid)
      .order("at", { ascending: false })
      .limit(15),
    db
      .from("notifications")
      .select("status,created_at,payload")
      .eq("user_id", uid)
      .eq("channel", "push")
      .eq("event_key", "recommendation.digest")
      .order("created_at", { ascending: false })
      .limit(6),
    db.from("ibx_preview_flags").select("pushes").single(),
    loadQuietHoursSettings(db, [uid]),
    db
      .from("notification_category_settings")
      .select("*")
      .eq("category", "recommendations")
      .maybeSingle(),
  ]);
  const report: any = {
    name: t.name,
    automatic: t.automatic,
    interests: (interests.data || []).map(
      (x: any) => x.kind + " × " + Math.round(x.strength),
    ),
    history: (history.data || []).map((x: any) => ({
      at: x.created_at,
      status: x.status,
      fcm: x.payload?.receipt?.status,
      received: x.payload?.received_at,
      opened: x.payload?.opened_at,
    })),
  };
  if (!s.enabled || !s.personal || !s.alerts)
    return { ...report, reason: "Diffusion ou consentement inactif" };
  const list = await feed(
    db,
    uid,
    s,
    [],
    "preview" + Math.floor(Date.now() / day),
    true,
  );
  report.products = list.slice(0, 6).map((x) => x.name);
  const local = new Date(
    Date.now() + (quiet.get(uid)?.offsetMinutes || 0) * 60000,
  ).getUTCHours();
  const rest =
    c.quietStart > c.quietEnd
      ? local >= c.quietStart || local < c.quietEnd
      : local >= c.quietStart && local < c.quietEnd;
  const eligible = list.filter((x) => x.score >= c.threshold);
  const allowed = new Set(c.triggers.split(","));
  let reason = "digest",
    topic = "",
    path = "",
    image = "",
    body = "",
    title = c.heading;
  const coin =
    s.reminder && allowed.has("coins")
      ? (await db.rpc("ibx_cycle", { actor: uid })).data
      : null;
  if (coin?.available > 0) {
    reason = "coins";
    topic = "coins-" + coin.today;
    path = "/coins";
    image = artwork("coins");
    title = "IBX Coins";
    body =
      "Jour " +
      (coin.day + 1) +
      " · " +
      coin.available +
      " pièces disponibles à la collecte.";
  } else if (eligible.length) {
    const changes =
      (
        await db
          .from("smart_changes")
          .select("*")
          .in(
            "product",
            eligible.slice(0, 30).map((p) => p.id),
          )
          .gte(
            "at",
            new Date(
              Math.max(Date.now() - day, Date.parse(t.since)),
            ).toISOString(),
          )
          .order("at", { ascending: false })
          .limit(30)
      ).data || [];
    const change = changes.find((x: any) => allowed.has(x.kind));
    const p = eligible.find((x) => x.id === change?.product) || eligible[0];
    const { data: fresh } = await db
      .from("public_products")
      .select("id,name,public_stock,price,old_price,image_url,seller_id")
      .eq("id", p.id)
      .gt("public_stock", 0)
      .gt("price", 0)
      .single();
    if (!fresh) return { ...report, reason: "Article indisponible" };
    topic = p.id;
    path = "/marketplace/product/" + p.id;
    image = fresh.image_url || "";
    body = c.template
      .replaceAll("{name}", () => fresh.name)
      .replaceAll("{price}", String(fresh.price));
    if (
      change?.kind === "price" &&
      +change.old_price > fresh.price &&
      +change.new_price === +fresh.price
    ) {
      reason = "price";
      title = "Baisse de prix";
      body = fresh.name + " · " + change.old_price + " → " + fresh.price + " F";
    } else if (change?.kind === "stock") {
      reason = "stock";
      title = "De retour en stock";
    } else if (change?.kind === "new") {
      reason = "new";
      title = "Nouveauté IBXpress";
      if (
        allowed.has("follow") &&
        (
          await db
            .from("seller_follows")
            .select("seller_id")
            .eq("user_id", uid)
            .eq("seller_id", fresh.seller_id)
            .maybeSingle()
        ).data
      ) {
        title = "Une boutique suivie vient de publier";
        reason = "follow";
      }
    } else if (allowed.has("coupon")) {
      const { data: items } = await db.rpc("ibx_tickets", { actor: uid });
      const ticket = items
        ?.map((x: any) => x.ticket || x)
        .find(
          (x: any) =>
            x.available &&
            !x.saved &&
            !x.used &&
            x.issuer === "seller" &&
            !x.coin_offer &&
            x.visibility === "public" &&
            x.seller_id === fresh.seller_id &&
            x.product_ids?.includes(p.id) &&
            (+x.min_order || 0) <= fresh.price &&
            x.stack &&
            new Date(x.updated_at ?? x.created_at).getTime() > Date.now() - day,
        );
      if (ticket) {
        reason = "coupon";
        topic = ticket.id;
        path = "/coupons";
        title = "Coupon disponible";
        body = ticket.label + " · " + fresh.name;
        image = artwork("coupons");
      }
    }
    if (reason === "digest" && allowed.has("offer")) {
      const { data: active } = await db
        .from("ibx_preview_flags")
        .select("checkout")
        .single();
      const { data: a } = active?.checkout
        ? await db
            .from("ibx_coin_authority")
            .select("*")
            .eq("approved", true)
            .eq("paused", false)
            .eq("platform_percent", 0)
            .maybeSingle()
        : { data: null };
      if (a && fresh.price > 1) {
        const d = new Date().toISOString().slice(0, 10);
        const { data: offers } = await db
          .from("ibx_coin_offers")
          .select("*")
          .eq("seller_id", fresh.seller_id)
          .eq("phase", "published")
          .eq("is_active", true)
          .lte("start_on", d)
          .gte("end_date", d)
          .contains("product_ids", [p.id])
          .limit(10);
        const balance = (await db.rpc("ibx_coin_balance", { actor: uid })).data;
        const offer = offers?.find(
          (o: any) =>
            o.used < o.max_uses &&
            o.spent < o.budget &&
            Math.min(
              Math.floor((fresh.price * o.discount) / 100),
              o.cap,
              a.per_order,
              Math.floor((balance * a.unit) / 1000),
              o.budget - o.spent,
            ) > 0,
        );
        if (
          offer &&
          !(fresh.old_price > fresh.price) &&
          a.unit > 0 &&
          a.budget != null
        ) {
          reason = "offer";
          title = "IBX Coins";
          path = "/coins";
          body = "Consultez les conditions de l’offre sur " + fresh.name;
        }
      }
    }
    if (reason === "digest" && allowed.has("live")) {
      const live = (
        await db
          .from("live_sessions")
          .select("id")
          .eq("product_id", p.id)
          .eq("seller_id", fresh.seller_id)
          .eq("status", "live")
          .is("ended_at", null)
          .order("started_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      ).data;
      if (live) {
        reason = "live";
        path = "/live/" + live.id;
        title = "En direct sur IBXpress";
      }
    }
  }
  if (!topic || !allowed.has(reason))
    return { ...report, reason: "Aucune sélection admissible" };
  if (!/^https:\/\/[^\s]{1,680}$/.test(image) || image.includes("?"))
    image = "";
  report.card = { title, body, image, path, topic, reason };
  if (!flag.data?.pushes || !c.daily || rest || !gate.data?.push)
    return {
      ...report,
      reason: "Envoi fermé, plage de repos ou catégorie push désactivée",
    };
  if (!send) return report;
  if (expected && expected !== topic)
    return { ...report, reason: "Sélection modifiée, actualisez." };
  const reserve = await db.rpc("smart_reserve_notice", {
    who: uid,
    topic,
    reason,
    version_id: s.version,
  });
  if (reserve.data !== true)
    return { ...report, reason: "Quota, répétition ou autorisation" };
  report.result = await notifyEvent(db, {
    eventKey: "recommendation.digest",
    recipients: [{ userId: uid, audience: "buyer" }],
    params: { deepLink: path, imageUrl: image },
    preview: {
      deviceId: t.device,
      title,
      body,
      imageUrl: image,
      daily: c.daily,
      gap: c.gap,
    },
  });
  return report;
}
export async function processPreview(db: any) {
  if (
    !(await db.from("ibx_preview_flags").select("pushes").single()).data?.pushes
  )
    return { disabled: true };
  let sent = 0,
    errors = 0;
  for (const row of (await testers(db))
    .filter((x: any) => x.automatic)
    .slice(0, 5)) {
    try {
      const t = await endpoint(db, row.buyer);
      if (!t.automatic) continue;
      const { data: events } = await db
        .from("smart_service_events")
        .select("kind,state,subject")
        .eq("buyer", t.buyer)
        .eq("taken", false)
        .gte("at", new Date(Date.now() - day).toISOString())
        .order("at", { ascending: false })
        .limit(1);
      const e = events?.[0];
      if (!e) {
        const x = await inspect(db, t.buyer, true);
        sent += x.result?.pushSent || 0;
        continue;
      }
      const claimed = await db
        .from("smart_service_events")
        .update({ taken: true })
        .eq("buyer", t.buyer)
        .eq("kind", e.kind)
        .eq("subject", e.subject)
        .eq("state", e.state)
        .eq("taken", false)
        .select("taken")
        .maybeSingle();
      if (!claimed.data) continue;
      const withdrawal = e.kind === "withdrawal";
      const result = await notifyEvent(db, {
        eventKey: "commercial." + e.kind,
        recipients: [{ userId: t.buyer, audience: "buyer" }],
        params: { deepLink: withdrawal ? "/wallet" : "/affiliation" },
        preview: {
          deviceId: t.device,
          title: withdrawal ? "Suivi du retrait" : "IBX Affiliation",
          body: withdrawal
            ? "Le statut de votre demande a changé. Consultez le portefeuille."
            : e.kind === "approval"
              ? "Votre inscription est approuvée."
              : "Votre commission a été créditée.",
          imageUrl: withdrawal ? undefined : artwork("affiliation"),
        },
      });
      sent += result.pushSent;
    } catch {
      errors++;
    }
  }
  return { sent, errors };
}
