import { canPerformMissionAction } from "../../../lib/delivery/missionPermissions";
import {
  createServiceClient,
  requireSeller,
  requireDriver,
  assertDbOk,
} from "../../../lib/supabaseServer";
import { handleApiError, jsonOk, jsonError, readJsonBody } from "../../../lib/http";
import { orderStops } from "../../../lib/delivery/runPlan";
import { getRoute } from "../../../lib/maps";
import { resolveProviderId } from "../../../lib/maps/config";
import { notifyEvent } from "../../../lib/notifications/service";
import { notifyMissionAccepted } from "../../../lib/notifications/integrations";
import { validateLocationPoint } from "../../../lib/delivery/locationPolicy";
import {
  assertDriverLocationAvailable,
  recordDriverLocation,
} from "../../../lib/delivery/locationService";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const { driverId } = await requireDriver(req);
    const r = await createServiceClient().rpc("delivery_run_list", { p_driver: driverId });
    assertDbOk(r.error, "delivery_run_list");
    return jsonOk({ runs: r.data });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(req: Request) {
  try {
    const b = await readJsonBody(req),
      db = createServiceClient();
    if (b.action === "accept" || b.action === "decline") {
      const { driverId, user } = await requireDriver(req);
      const accept = b.action === "accept";
      const v = validateLocationPoint({ lat: b.lat, lng: b.lng, accuracy: b.accuracy });
      if (accept) {
        if (!v.ok || v.point.accuracyM == null || v.point.accuracyM > 100)
          return jsonError(409, "Une position précise est requise pour accepter la tournée.");
        await assertDriverLocationAvailable(db, driverId);
      }
      const r = await db.rpc("delivery_answer_run", {
        p_id: b.id,
        p_driver: driverId,
        p_accept: accept,
      });
      if (r.error) return jsonError(409, "Tournée modifiée ou indisponible. Actualisez pour vérifier.");
      if (accept && v.ok) {
        const { data } = await db
          .from("delivery_runs")
          .select("stops")
          .eq("id", String(b.id))
          .eq("driver_id", driverId)
          .single();
        const point = { lat: v.point.lat, lng: v.point.lng, accuracy: v.point.accuracyM };
        await Promise.allSettled(
          (data?.stops ?? []).flatMap((missionId: string) => [
            notifyMissionAccepted(db, { missionId }),
            recordDriverLocation(db, { driverId, actorId: user.id, missionId, point }),
          ]),
        );
      }
      return jsonOk({ ok: true });
    }
    const { sellerId } = await requireSeller(req);
    const ids = b.ids;
    if (
      !Array.isArray(ids) ||
      ids.length < 2 ||
      ids.length > 8 ||
      !ids.every((id) => typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id)) ||
      !["preview", "send"].includes(String(b.action))
    )
      return jsonError(400, "Sélectionnez 2 à 8 expéditions.");
    const result = await db
      .from("delivery_orders")
      .select(
        "id,status,requires_quote,pickup_address,pickup_city,pickup_lat,pickup_lng,dropoff_city,dropoff_lat,dropoff_lng,currency,delivery_fee,parcel_weight_kg,driver_amount",
      )
      .eq("seller_id", sellerId)
      .eq("mode", "ibxpress_driver")
      .in("status", ["created", "waiting_for_driver"])
      .in("id", ids);
    assertDbOk(result.error, "delivery_orders");
    const rows = result.data ?? [],
      first = rows[0];
    if (
      rows.length !== ids.length ||
      rows.some(
        (x) =>
          (x.status === "created" &&
            !canPerformMissionAction("seller", "confirm", {
              status: x.status,
              requiresQuote: x.requires_quote,
              deliveryFee: x.delivery_fee,
              targetStatus: "waiting_for_driver",
            }).allowed) ||
          x.pickup_address !== first.pickup_address ||
          x.pickup_lat !== first.pickup_lat ||
          x.pickup_lng !== first.pickup_lng ||
          x.currency !== first.currency ||
          !x.parcel_weight_kg ||
          [
            x.driver_amount,
            x.pickup_lat,
            x.pickup_lng,
            x.dropoff_lat,
            x.dropoff_lng,
            x.delivery_fee,
          ].includes(null),
      )
    )
      return jsonError(
        409,
        "Vérifiez le point de collecte commun, les poids, les tarifs et les coordonnées de chaque colis.",
      );
    const origin = { lat: Number(first.pickup_lat), lng: Number(first.pickup_lng) };
    const sorted = orderStops(
      origin,
      rows.map((x) => ({
        id: x.id,
        city: x.dropoff_city,
        lat: Number(x.dropoff_lat),
        lng: Number(x.dropoff_lng),
      })),
    );
    let distance: number | null = 0,
      minutes: number | null = 0;
    if (resolveProviderId() === "osm") {
      try {
        for (const [i, x] of sorted.entries()) {
          const route = await getRoute({ origin: sorted[i - 1] ?? origin, destination: x });
          if (route.distanceKm == null || route.durationMin == null) throw Error();
          distance += route.distanceKm;
          minutes += route.durationMin;
        }
      } catch {
        distance = null;
        minutes = null;
      }
    } else {
      distance = null;
      minutes = null;
    }
    const plan = {
      drafts: rows
        .filter((x) => x.status === "created")
        .map((x) => x.id)
        .sort(),
      ids: sorted.map((x) => x.id),
      cities: sorted.map((x) => x.city),
      from: first.pickup_city,
      km: distance === null ? null : Number(distance.toFixed(1)),
      minutes: minutes === null ? null : Math.ceil(minutes),
      kg: rows.reduce((s, x) => s + Number(x.parcel_weight_kg), 0),
      fees: rows.reduce((s, x) => s + Number(x.delivery_fee), 0),
      currency: first.currency,
    };
    if (b.action === "preview") return jsonOk(plan);
    if (JSON.stringify(b.plan) !== JSON.stringify(plan))
      return jsonError(409, "Les estimations ont changé. Vérifiez à nouveau.");
    const made = await db.rpc("delivery_make_run", {
      p_ids: plan.ids,
      p_drafts: plan.drafts,
      p_target: b.target || null,
      p_seller: sellerId,
      p_km: plan.km,
      p_minutes: plan.minutes,
    });
    if (made.error || !made.data?.length)
      return jsonError(
        409,
        "Aucun livreur compatible ou colis déjà réservé. Vérifiez les capacités et les propositions.",
      );
    await notifyEvent(db, {
      eventKey: "delivery.run",
      recipients: made.data.map((r: { recipient: string }) => ({
        userId: r.recipient,
        audience: "driver" as const,
      })),
      params: { runId: made.data[0].run_id, deepLink: "/driver-dashboard?section=missions" },
    }).catch(() => console.warn("Tournée enregistrée, notification indisponible"));
    return jsonOk({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
