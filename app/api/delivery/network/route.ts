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
    const role = new URL(request.url).searchParams.get("role");
    const db = createServiceClient();
    if (role === "admin") {
      await requireAdmin(request);
      const settings = await db.from("delivery_network_settings").select("*").single();
      assertDbOk(settings.error, "delivery_network_settings");
      return jsonOk(settings.data);
    }
    if (role === "seller") {
      const { sellerId } = await requireSeller(request);
      const [people, offers] = await Promise.all([
        db.rpc("delivery_directory", { p_seller: sellerId }),
        db
          .from("delivery_direct")
          .select("delivery_id,driver_id,state,expires_at,delivery_orders!inner(seller_id,status)")
          .eq("delivery_orders.seller_id", sellerId)
          .eq("delivery_orders.status", "waiting_for_driver"),
      ]);
      assertDbOk(people.error, "delivery_directory");
      assertDbOk(offers.error, "delivery_direct");
      return jsonOk({
        people: people.data,
        offers: offers.data?.map((o) => ({
          ...o,
          state:
            o.state === "pending" && Date.parse(o.expires_at) <= Date.now() ? "expired" : o.state,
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
    const history = await db
      .from("delivery_orders")
      .select("seller_id,delivered_at")
      .eq("driver_id", driverId)
      .eq("status", "delivered")
      .order("delivered_at", { ascending: false })
      .limit(100);
    return jsonOk({
      people: links.data?.map((l) => ({
        id: l.seller_id,
        lastDelivery:
          history.data?.find((row) => row.seller_id === l.seller_id)?.delivered_at ?? null,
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
      action = String(b.action),
      id = String(b.id);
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
      const fields = { banner: banner || null, response_minutes: minutes };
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
    if (["offer", "cancel", "publish"].includes(action) && uuid.test(String(b.missionId))) {
      const mission = await loadMission(db, String(b.missionId));
      if (!mission || mission.sellerId !== sellerId)
        return jsonError(403, "Expédition inaccessible.");
      const result = await db.rpc("delivery_target", {
        p_id: mission.id,
        p_seller: sellerId,
        p_driver: action === "offer" ? id : null,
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
    } else return jsonError(400, "Choix invalide.");
    return jsonOk({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
