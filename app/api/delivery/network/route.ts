import {recommendations} from "../../../lib/trust/scores"
import { findOrCreateConversation } from "../../../lib/chat/service";
import { notifyUser } from "../../../lib/notifications/service";
import {
  createServiceClient,
  requireSeller,
  requireDriver,
  requireAdmin,
  assertDbOk,
} from "../../../lib/supabaseServer";
import { handleApiError, jsonOk, jsonError, readJsonBody } from "../../../lib/http";
import { loadMission, notifyDriversMissionAvailable } from "../../../lib/delivery/missionService";
import { writeAudit } from "../../../lib/admin/adminService";
export const dynamic = "force-dynamic";
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams,
      role = params.get("role");
    const db = createServiceClient();
    if (role === "hours") {
      const { driverId, isAvailable } = await requireDriver(request);
      const h = await db.from("delivery_hours").select("*").eq("driver_id", driverId).maybeSingle();
      assertDbOk(h.error, "delivery_hours");
      return jsonOk({ enabled: isAvailable, hours: h.data });
    }
    if (role === "admin") {
      await requireAdmin(request);
      const settings = await db.from("delivery_network_settings").select("*").single();
      assertDbOk(settings.error, "delivery_network_settings");
      return jsonOk(settings.data);
    }
    if (role === "seller") {
      const { sellerId } = await requireSeller(request);
      const [people, offers] = await Promise.all([
        db.rpc("delivery_people", {
          p_seller: sellerId,
          p_tab: params.get("tab") || "discover",
          p_query: (params.get("q") || "").trim().slice(0, 80),
          p_city: (params.get("city") || "").trim().slice(0, 80),
          p_vehicle: (params.get("vehicle") || "").slice(0, 30),
          p_available: params.has("available"),
          p_min: Math.min(50, Math.max(0, parseInt(params.get("min") || "0") || 0)),
          p_page: Math.max(0, Math.min(500, parseInt(params.get("page") || "0") || 0)),
        }),
        db
          .from("delivery_direct")
          .select("delivery_id,driver_id,state,expires_at,delivery_orders!inner(seller_id,status)")
          .eq("delivery_orders.seller_id", sellerId)
          .eq("delivery_orders.status", "waiting_for_driver"),
      ]);
      assertDbOk(people.error, "delivery_directory");
      assertDbOk(offers.error, "delivery_direct");
      let entries=people.data?.slice(0,16)??[]
      if(process.env.TRUST_RECOMMENDATIONS==="enabled" && entries.length && (params.get("tab")||"discover")==="discover"){
        const [c,r]=await Promise.all([db.from("trust_config").select("values_json").maybeSingle(),db.rpc("trust_sample",{p_drivers:entries.map((x:{id:string})=>x.id)})])
        if(c.data&&!r.error)entries=recommendations(entries,r.data??[],c.data.values_json)
      }
      return jsonOk({
        people: entries,
        more: people.data?.length > 16,
        offers: offers.data?.map((o) => ({
          ...o,
          state: o.state === "pending" && Date.parse(o.expires_at) <= Date.now() ? "expired" : o.state,
        })),
      });
    }
    const { driverId } = await requireDriver(request);
    const links = await db
      .from("delivery_connections")
      .select("seller_id,state,seller_profiles(shop_name)")
      .eq("driver_id", driverId)
      .in("state", ["pending", "accepted"]);
    assertDbOk(links.error, "delivery_connections");
    const offers = await db
      .from("delivery_direct")
      .select("state,expires_at,delivery_orders!inner(seller_id,status)")
      .eq("driver_id", driverId)
      .eq("state", "pending")
      .gt("expires_at", new Date().toISOString())
      .eq("delivery_orders.status", "waiting_for_driver");
    assertDbOk(offers.error, "delivery_direct");
    const history = await db
      .from("delivery_orders")
      .select("id,seller_id,delivered_at,pickup_city,dropoff_city")
      .eq("driver_id", driverId)
      .eq("status", "delivered")
      .order("delivered_at", { ascending: false })
      .limit(100);
    assertDbOk(history.error, "delivery_orders");
    return jsonOk({
      people: links.data?.map((l) => ({
        id: l.seller_id,
        offersCount: offers.data?.filter(
          (o) => (o.delivery_orders as unknown as { seller_id: string }).seller_id === l.seller_id,
        ).length,
        recent: history.data
          ?.filter((row) => row.seller_id === l.seller_id && row.delivered_at)
          .slice(0, 5)
          .map((row) => ({
            reference: row.id.slice(0, 8),
            date: row.delivered_at,
            from: row.pickup_city,
            to: row.dropoff_city,
          })),
        lastDelivery: history.data?.find((row) => row.seller_id === l.seller_id)?.delivered_at ?? null,
        name: (l.seller_profiles as unknown as { shop_name: string })?.shop_name || "Boutique",
        state: l.state,
        contact: l.state === "accepted" ? l.seller_id : null,
      })),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(request: Request) {
  try {
    const b = await readJsonBody(request),
      db = createServiceClient(),
      action = b.action === "offer" && String(b.id).startsWith("urgent:") ? "urgent" : String(b.action),
      id = String(b.id).replace(/^urgent:/, "");
    if (action === "discuss" && uuid.test(id)) {
      if (b.seller === true) {
        const { user, sellerId } = await requireSeller(request);
        const directory = await db.rpc("delivery_directory", { p_seller: sellerId });
        const person = directory.data?.find((p: { id: string }) => p.id === id);
        if (
          !person ||
          (!person.nearby && person.state !== "accepted") ||
          ["declined", "ended"].includes(person.state)
        )
          return jsonError(403, "Contact professionnel indisponible.");
        const driver = await db
          .from("delivery_drivers")
          .select("user_id")
          .eq("status", "approved")
          .eq("id", id)
          .single();
        if (!driver.data) return jsonError(403, "Livreur indisponible.");
        const conversation = await findOrCreateConversation(db, {
          userId: user.id,
          buyerId: driver.data.user_id,
          deliveryContact: true,
        });
        return jsonOk({ conversation: { id: conversation.id } });
      }
      const { driverId, user } = await requireDriver(request);
      const link = await db
        .from("delivery_connections")
        .select("state")
        .match({ driver_id: driverId, seller_id: id, state: "accepted" })
        .maybeSingle();
      if (!link.data) return jsonError(403, "Partenariat inactif.");
      const conversation = await findOrCreateConversation(db, {
        userId: user.id,
        sellerId: id,
        deliveryContact: true,
      });
      return jsonOk({ conversation: { id: conversation.id } });
    }
    if (action === "hours") {
      const { driverId, user } = await requireDriver(request);
      if (b.enabled === true) {
        const photo = await db.from("profiles").select("avatar_url").eq("id", user.id).maybeSingle();
        if (!photo.data?.avatar_url) return jsonError(409, "Ajoutez votre photo dans Profil.");
      }
      if (typeof b.enabled !== "boolean" || ![0, 2, 4, 8, 12, 24].includes(Number(b.duration)))
        return jsonError(400, "Durée invalide.");
      const r = await db.rpc("delivery_save_hours", {
        p_driver: driverId,
        p_enabled: b.enabled,
        p_data: b.hours,
        p_hours: Number(b.duration),
      });
      if (r.error)
        return jsonError(
          400,
          "Vérifiez les dates, le fuseau, les créneaux sans chevauchement et votre capacité.",
        );
      return jsonOk({ ok: true });
    }
    if (action === "settings") {
      const admin = await requireAdmin(request);
      const banner = String(b.banner ?? "").trim(),
        minutes = Number(b.minutes);
      if (
        (banner && (!/^https:\/\//.test(banner) || banner.length > 1024)) ||
        !Number.isInteger(minutes) ||
        minutes < 1 ||
        minutes > 1440
      )
        return jsonError(400, "URL HTTPS ou délai invalide.");
      const slides = b.slides;
      const root = process.env.CLOUDFLARE_R2_PUBLIC_URL?.replace(/\/$/, "");
      if (
        slides !== undefined &&
        (!Array.isArray(slides) ||
          slides.length !== 3 ||
          new Set(slides.map((x) => x?.slot)).size !== 3 ||
          slides.some(
            (x) =>
              !x ||
              ![0, 1, 2].includes(x.slot) ||
              typeof x.visible !== "boolean" ||
              typeof x.title !== "string" ||
              !x.title.trim() ||
              x.title.length > 68 ||
              typeof x.url !== "string" ||
              (x.url &&
                (!root ||
                  !x.url.startsWith(root + "/banners/") ||
                  !/^https:/.test(x.url) ||
                  !x.url.endsWith(".webp") ||
                  x.url.includes(".."))),
          ))
      )
        return jsonError(400, "Vérifiez les titres et les images R2 du carrousel.");
      if (
        b.limit !== undefined &&
        (!Number.isInteger(Number(b.limit)) || Number(b.limit) < 2 || Number(b.limit) > 8)
      )
        return jsonError(400, "Limite de tournée invalide.");
      const fields = {
        ...(b.limit !== undefined ? { run_limit: Number(b.limit) } : {}),
        banner: banner || null,
        response_minutes: minutes,
        ...(slides ? { slides } : {}),
      };
      const r = await db.from("delivery_network_settings").update(fields).eq("singleton", true);
      assertDbOk(r.error, "delivery_network_settings");
      await writeAudit(db, {
        actorId: admin.id,
        actorEmail: admin.email,
        action: "delivery.network.settings",
        metadata: fields,
      });
      return jsonOk({ ok: true });
    }
    if (action === "coverage") {
      const { driverId } = await requireDriver(request);
      const d = await db
        .from("delivery_drivers")
        .select("country_code,active_deliveries")
        .eq("id", driverId)
        .single();
      if (!d.data || d.data.active_deliveries > 0)
        return jsonError(409, "Terminez vos missions avant de modifier la couverture.");
      const cities = [...new Set(Array.isArray(b.cities) ? b.cities.map(String) : [])];
      if (!cities.length || cities.length > 50)
        return jsonError(400, "Sélectionnez entre 1 et 50 localités.");
      const valid = await db
        .from("delivery_cities")
        .select("name")
        .eq("country_code", d.data.country_code)
        .eq("is_active", true)
        .in("name", cities);
      if (valid.data?.length !== cities.length) return jsonError(400, "Localité indisponible.");
      const result = await db
        .from("delivery_coverage")
        .upsert({ driver_id: driverId, cities, intercity: b.intercity === true });
      assertDbOk(result.error, "delivery_coverage");
      return jsonOk({ ok: true });
    }
    if (["accept", "decline", "end"].includes(action) && uuid.test(id)) {
      const { driverId } = await requireDriver(request);
      const result = await db
        .from("delivery_connections")
        .update({
          state: action === "accept" ? "accepted" : action === "end" ? "ended" : "declined",
          updated_at: new Date().toISOString(),
        })
        .eq("seller_id", id)
        .eq("driver_id", driverId)
        .eq("state", action === "end" ? "accepted" : "pending")
        .select("state")
        .maybeSingle();
      if (!result.data) return jsonError(409, "Invitation indisponible.");
      return jsonOk({ ok: true });
    }
    const { sellerId } = await requireSeller(request);
    if (["offer", "urgent", "cancel", "publish"].includes(action) && uuid.test(String(b.missionId))) {
      const mission = await loadMission(db, String(b.missionId));
      if (!mission || mission.sellerId !== sellerId) return jsonError(403, "Expédition inaccessible.");
      const result = await db.rpc("delivery_target", {
        p_id: mission.id,
        p_seller: sellerId,
        p_driver: ["urgent", "offer"].includes(action) ? id : null,
        p_action: action,
      });
      if (result.error)
        return jsonError(
          409,
          "Trajet incompatible ou proposition en cours. Actualisez avant de réessayer.",
        );
      if (action !== "cancel" && mission.status === "waiting_for_driver")
        await notifyDriversMissionAvailable(db, mission);
      return jsonOk({ ok: true });
    }
    if (!uuid.test(id)) return jsonError(400, "Sélection invalide.");
    const pair = { seller_id: sellerId, driver_id: id };
    if (action === "remove") {
      const r = await db.from("delivery_connections").delete().match(pair);
      assertDbOk(r.error, "delivery_connections");
    } else if (action === "favorite" || action === "invite") {
      const directory = await db.rpc("delivery_directory", { p_seller: sellerId });
      if (!directory.data?.some((p: { id: string; nearby: boolean }) => p.id === id && p.nearby))
        return jsonError(403, "Livreur hors zone.");
      const r =
        action === "favorite"
          ? await db
              .from("delivery_connections")
              .upsert({ ...pair, state: "favorite" }, { ignoreDuplicates: true })
          : await db
              .from("delivery_connections")
              .update({ state: "pending", updated_at: new Date().toISOString() })
              .match({ ...pair, state: "favorite" })
              .select("state")
              .single();
      if (r.error) return jsonError(409, "Relation indisponible.");
      if (action === "invite") {
        const profile = await db.from("delivery_drivers").select("user_id").eq("id", id).single();
        if (profile.data)
          await notifyUser(db, {
            eventKey: "delivery.partnership",
            audience: "driver",
            userId: profile.data.user_id,
            params: { deepLink: "/driver-dashboard/partenaires" },
          }).catch(() => console.warn("Invitation enregistrée, notification indisponible"));
      }
    } else return jsonError(400, "Choix invalide.");
    return jsonOk({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
