/** Géométrie routière et positions limitées au rôle et à l’étape de la mission. */

import { jsonOk, handleApiError, jsonError } from "../../../../../lib/http";
import { createServiceClient, isAdminUser, requireUser } from "../../../../../lib/supabaseServer";
import { loadMissionTracking } from "../../../../../lib/delivery/locationService";
import { loadMissionBundle, loadSellerIdForUser } from "../../../../../lib/delivery/missionService";
import { getMapsProvider } from "../../../../../lib/delivery/maps";
/* BASCULE FOURNISSEUR (MAP_PROVIDER) : service cartes unique. */
import { MapServiceError, getRoute } from "../../../../../lib/maps";
import { getMapsConfig } from "../../../../../lib/maps/config";
import { decodePolylineSampled } from "../../../../../lib/delivery/maps/polyline";
import { cachedRoutePath } from "../../../../../lib/delivery/maps/routeCache";
import { missionRouteOrigin } from "../../../../../lib/delivery/maps/missionRouteOrigin";
import { buildMissionRoutePlan } from "../../../../../lib/delivery/maps/routePlan";
import type { GeoPoint } from "../../../../../lib/delivery/maps/types";
import type { DeliveryPlace } from "../../../../../lib/delivery/types";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ missionId: string }>;
}

function place(place: DeliveryPlace) {
  return {
    address: place.address,
    city: place.city ?? null,
    countryCode: place.countryCode ?? "",
    lat: typeof place.lat === "number" ? place.lat : null,
    lng: typeof place.lng === "number" ? place.lng : null,
  };
}

function pointOf(place: { lat: number | null; lng: number | null }): GeoPoint | null {
  if (
    typeof place.lat !== "number" ||
    typeof place.lng !== "number" ||
    !Number.isFinite(place.lat) ||
    !Number.isFinite(place.lng) ||
    Math.abs(place.lat) > 90 ||
    Math.abs(place.lng) > 180 ||
    (place.lat === 0 && place.lng === 0)
  )
    return null;
  return { lat: place.lat, lng: place.lng };
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const user = await requireUser(request);
    const { missionId } = await context.params;

    const url = new URL(request.url);
    const leg = url.searchParams.get("leg") === "pickup" ? "pickup" : "dropoff";
    // `route=0` : rafraîchissement des positions seulement (aucun appel Google).
    const withRoute = url.searchParams.get("route") !== "0";

    const supabase = createServiceClient();

    const bundle = await loadMissionBundle(supabase, missionId);
    if (!bundle) return jsonError(404, "Livraison introuvable.");

    const mission = bundle.mission;

    const isBuyer = mission.buyerId === user.id;
    const isSeller = (await loadSellerIdForUser(supabase, user.id)) === mission.sellerId;
    const isAdmin = await isAdminUser(request);

    let isDriver = false;
    if (!isBuyer && !isSeller && !isAdmin && mission.driverId) {
      const driverRes = await supabase
        .from("delivery_drivers")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle();
      const driverId = driverRes.data?.id ? String(driverRes.data.id) : null;
      isDriver = driverId !== null && driverId === mission.driverId;
    }

    if (!isBuyer && !isSeller && !isAdmin && !isDriver) {
      return jsonError(403, "Vous n'avez pas accès à l'itinéraire de cette expédition.");
    }

    const tracking = await loadMissionTracking(supabase, missionId, {
      includeExact: isAdmin || isDriver,
    });
    if (
      !isAdmin &&
      (![
        "driver_accepted",
        "driver_en_route_to_pickup",
        "driver_arrived_pickup",
        "pickup_verification",
        "picked_up",
        "in_transit",
        "driver_arrived_delivery",
        "delivery_verification",
      ].includes(mission.status) ||
        (isBuyer &&
          !["picked_up", "in_transit", "driver_arrived_delivery", "delivery_verification"].includes(
            mission.status,
          )))
    ) {
      tracking.shared = null;
      if (!isAdmin) tracking.exact = null;
    }

    // Position partagée (arrondie) pour tous ; exacte uniquement pour l'admin.
    const position = isAdmin || isDriver ? tracking.exact : tracking.shared;
    const driver = position
      ? {
          lat: position.lat,
          lng: position.lng,
          accuracyM: position.accuracyM,
          recordedAt: position.recordedAt,
          heading: isDriver ? tracking.exact?.heading : undefined,
          coarsened: !(isAdmin || isDriver),
        }
      : null;

    const pickup = place(mission.pickup);
    if (!pointOf(pickup)) {
      pickup.lat = null;
      pickup.lng = null;
    }
    const dropoff = place(mission.dropoff);
    if (!pointOf(dropoff)) {
      dropoff.lat = null;
      dropoff.lng = null;
    }

    const { provider: mapsEngine, style: mapsStyle, ors } = getMapsConfig();
    const provider = getMapsProvider(mapsEngine === "google" ? "google" : "none");
    const configured = mapsEngine === "osm" ? ors.configured : provider.configured;

    const plan = buildMissionRoutePlan({
      pickup,
      dropoff,
      driver: position
        ? {
            lat: position.lat,
            lng: position.lng,
            recordedAt: position.recordedAt,
            approximate: !isAdmin,
          }
        : null,
      objective: leg === "pickup" ? "to_pickup" : "to_dropoff",
    });

    let route: {
      leg: "pickup" | "dropoff";
      encodedPolyline: string;
      points: GeoPoint[];
      distanceKm: number;
      durationMinutes: number;
      provider: string;
      kind: "live" | "reference";
    } | null = null;

    const destination = leg === "pickup" ? pointOf(pickup) : pointOf(dropoff);
    const liveDriver = driver && !tracking.lost && tracking.status === "active" ? pointOf(driver) : null;
    const origin = missionRouteOrigin({
      leg,
      status: mission.status,
      liveDriver,
      pickup: pointOf(pickup),
      destination,
      allowReference: (isBuyer || isSeller) && !isAdmin,
    });
    // Une géométrie privée (calculée depuis le GPS exact) ne peut pas alimenter le cache partagé.
    const cacheScope = isAdmin || isDriver ? "private" : "shared";
    if (withRoute && origin && destination) {
      /* Le fournisseur configuré calcule le trajet. Le fond de carte reste indépendant. */
      if (mapsEngine === "osm") {
        try {
          const osm = await getRoute({ origin: origin.point, destination, leg, cacheScope });
          route = {
            leg,
            encodedPolyline: "",
            points: osm.points,
            distanceKm: osm.distanceKm,
            durationMinutes: osm.durationMin,
            provider: `osm:${osm.profile}`,
            kind: origin.kind,
          };
        } catch (osmError) {
          const code = osmError instanceof MapServiceError ? osmError.code : "upstream";
          console.warn(`[maps] itinéraire OSM indisponible (${code})`);
        }
      } else if (provider.configured) {
        // Cache court (§13) : un rafraîchissement de position ne doit pas
        // déclencher un appel facturé à Routes API à chaque battement d'interface.
        const path = await cachedRoutePath(provider, origin.point, destination, cacheScope);
        if (path) {
          route = {
            leg,
            encodedPolyline: path.encodedPolyline,
            // Tracé DÉJÀ décodé côté serveur (§4) : le Web et le mobile dessinent
            // la route sans décodeur ni bibliothèque Google supplémentaire.
            points: decodePolylineSampled(path.encodedPolyline),
            distanceKm: path.distanceKm,
            durationMinutes: path.durationMinutes,
            provider: path.provider,
            kind: origin.kind,
          };
        }
      }
    }

    let courier:
      { name: string; photo: string | null; vehicle: string | null; verified: boolean } | undefined;
    if (withRoute && driver && mission.driverId && (isSeller || isBuyer)) {
      const profile = await supabase
        .from("delivery_drivers")
        .select("user_id,full_name,status")
        .eq("id", mission.driverId)
        .maybeSingle();
      if (profile.data) {
        const [photo, vehicle] = await Promise.all([
          supabase.from("profiles").select("avatar_url").eq("id", profile.data.user_id).maybeSingle(),
          supabase
            .from("driver_vehicles")
            .select("vehicle_type")
            .eq("driver_id", mission.driverId)
            .eq("is_active", true)
            .limit(1)
            .maybeSingle(),
        ]);
        courier = {
          name: profile.data.full_name,
          photo: photo.data?.avatar_url ?? null,
          vehicle: vehicle.data?.vehicle_type ?? null,
          verified: profile.data.status === "approved",
        };
      }
    }
    let nextPoints: GeoPoint[] | undefined;
    const collect = pointOf(pickup),
      deliver = pointOf(dropoff);
    if (
      withRoute &&
      isDriver &&
      leg === "pickup" &&
      collect &&
      deliver &&
      mapsEngine === "osm" &&
      (collect.lat !== deliver.lat || collect.lng !== deliver.lng)
    ) {
      try {
        nextPoints = (await getRoute({ origin: collect, destination: deliver, leg: "dropoff" })).points;
      } catch {
        /* La carte reste disponible. */
      }
    }
    return jsonOk({
      route: {
        missionId,
        status: mission.status,
        viewerRole: isAdmin ? "admin" : isBuyer ? "buyer" : isSeller ? "seller" : "driver",
        pickup,
        dropoff,
        driver,
        markers: plan.markers,
        legs: plan.legs,
        primaryLeg: plan.primaryLeg,
        warnings: plan.warnings,
        route:
          route && route.points.length >= 2
            ? {
                ...route,
                eta:
                  route.kind === "live" && driver && tracking.status === "active" && route.durationMinutes > 0
                    ? new Date(Date.now() + route.durationMinutes * 60000).toISOString()
                    : null,
              }
            : null,
        fallback: null,
        nextPoints,
        courier,
        tracking: {
          shared: tracking.shared !== null,
          lost: tracking.lost,
          live: liveDriver !== null,
          required: tracking.required,
          label: tracking.label,
        },
        maps: {
          provider: configured ? mapsEngine : "none",
          configured,
          message: configured
            ? withRoute && !route
              ? "Aucun tracé routier disponible pour cette étape."
              : ""
            : "Aucun service d’itinéraire routier configuré.",
          /* `MAP_PROVIDER` : décide du moteur de dessin côté interface. */
          engine: mapsEngine,
          styleUrl: mapsStyle.url,
          attribution: mapsStyle.attribution,
        },
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
