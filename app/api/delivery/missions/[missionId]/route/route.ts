/**
 * IBXpress – Livraison : itinéraire et positions d'une mission (§4, §16).
 *
 * GET ?leg=pickup|dropoff&route=0|1
 *
 * Sert UNIQUEMENT de relais : le tracé est calculé par le SERVEUR via Routes API
 * (clé serveur `GOOGLE_MAPS_API_KEY`). Aucune clé Google n'est jamais transmise
 * au navigateur ni au mobile — Web et Mobile consomment donc le même endpoint.
 *
 * Accès : acheteur, vendeur, livreur assigné, administration (le serveur décide
 * à partir du jeton, §33).
 *
 * Robustesse (§14) : une indisponibilité de Google (quota, clé, réseau) renvoie
 * `route: null` + un motif lisible, mais TOUJOURS les adresses et coordonnées
 * disponibles : la livraison n'est jamais bloquée par la carte.
 */

import { jsonOk, handleApiError, jsonError } from "../../../../../lib/http";
import { createServiceClient, isAdminUser, requireUser } from "../../../../../lib/supabaseServer";
import { DELIVERY_CONFIG } from "../../../../../lib/delivery/config";
import { loadMissionTracking } from "../../../../../lib/delivery/locationService";
import { loadMissionBundle, loadSellerIdForUser } from "../../../../../lib/delivery/missionService";
import { describeMapsStatus, getMapsProvider } from "../../../../../lib/delivery/maps";
/* BASCULE FOURNISSEUR (MAP_PROVIDER) : service cartes unique. */
import { MapServiceError, getRoute } from "../../../../../lib/maps";
import { resolveProviderId, getMapsConfig } from "../../../../../lib/maps/config";
import { decodePolylineSampled } from "../../../../../lib/delivery/maps/polyline";
import { cachedRoutePath } from "../../../../../lib/delivery/maps/routeCache";
import { buildMissionRoutePlan, fallbackLegGeometry } from "../../../../../lib/delivery/maps/routePlan";
import { buildStraightLineRoute } from "../../../../../lib/delivery/maps/fallbackRoute";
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

function pointOf(place: {
  lat: number | null;
  lng: number | null;
}): GeoPoint | null {
  if (typeof place.lat !== "number" || typeof place.lng !== "number") return null;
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

    const tracking = await loadMissionTracking(supabase, missionId, { includeExact: isAdmin });
    if (!isAdmin && (!["driver_accepted","driver_en_route_to_pickup","driver_arrived_pickup","pickup_verification","picked_up","in_transit","driver_arrived_delivery","delivery_verification"].includes(mission.status) || (isBuyer && !["picked_up","in_transit","driver_arrived_delivery","delivery_verification"].includes(mission.status)))) {
      tracking.shared = null;
    }

    // Position partagée (arrondie) pour tous ; exacte uniquement pour l'admin.
    const position = isAdmin ? tracking.exact : tracking.shared;
    const driver = position
      ? {
          lat: position.lat,
          lng: position.lng,
          accuracyM: position.accuracyM,
          recordedAt: position.recordedAt,
          coarsened: !isAdmin,
        }
      : null;

    const pickup = place(mission.pickup);
    const dropoff = place(mission.dropoff);

    const maps = describeMapsStatus();
    /* Moteur actif + style vectoriel (public) : l'interface choisit son rendu. */
    const mapsEngine = resolveProviderId();
    const mapsStyle = getMapsConfig().style;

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
    } | null = null;

    const provider = getMapsProvider();
    const destination = leg === "pickup" ? pointOf(pickup) : pointOf(dropoff);
    const origin = driver ? { lat: driver.lat, lng: driver.lng } : leg==='pickup'?null:pointOf(pickup);

    if (
      withRoute &&
      origin &&
      destination &&
      (origin.lat !== destination.lat || origin.lng !== destination.lng)
    ) {
      /*
       * BASCULE FOURNISSEUR (`MAP_PROVIDER`) :
       *   * `osm` (défaut) → OpenRouteService, via le service `/lib/maps`
       *     (cache PARTAGÉ + quota). AUCUN appel Google n'est émis.
       *   * `google` → ancien chemin conservé (Routes API + cache court).
       * En cas de quota atteint ou de service indisponible, on retombe sur le
       * repli honnête (trait droit étiqueté) : jamais d'écran bloqué.
       */
      if (resolveProviderId() === "osm") {
        try {
          const osm = await getRoute({ origin, destination, leg });
          route = {
            leg,
            encodedPolyline: "",
            points: osm.points,
            distanceKm: osm.distanceKm,
            durationMinutes: osm.durationMin,
            provider: `osm:${osm.profile}`,
          };
        } catch (osmError) {
          const code = osmError instanceof MapServiceError ? osmError.code : "upstream";
          console.warn(`[maps] itinéraire OSM indisponible (${code}) : repli géométrique`);
        }
      } else if (provider.configured) {
        // Cache court (§13) : un rafraîchissement de position ne doit pas
        // déclencher un appel facturé à Routes API à chaque battement d'interface.
        const path = await cachedRoutePath(provider, origin, destination);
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
          };
        }
      }
    }

    /*
     * Repli (§14) : sans itinéraire réel disponible, l'interface doit pouvoir
     * afficher quelque chose d'HONNÊTE — le trait droit entre le départ et
     * l'arrivée, étiqueté « estimation à vol d'oiseau » — et jamais bloquer.
     *
     * E-ROUTE : le repli ne dépend PLUS de `plan.legs` (souvent vide sur les
     * anciennes missions, ce qui laissait la carte SANS AUCUN tracé). Il est
     * construit directement depuis `origin` et `destination`, puis complété par
     * la géométrie du plan quand elle existe et qu'elle est plus riche.
     */
    const fallback = (() => {
      if (!origin || !destination || (origin.lat===destination.lat && origin.lng===destination.lng) || route || !DELIVERY_CONFIG.maps.allowStraightLineEstimate) return null;

      const plan_leg =
        leg === "pickup"
          ? plan.legs.find((item) => item.to === "pickup")
          : plan.legs.find((item) => item.to === "dropoff");
      const fromPlan = plan_leg ? fallbackLegGeometry(plan_leg) : null;
      if (fromPlan && Array.isArray(fromPlan.points) && fromPlan.points.length >= 2) {
        return fromPlan;
      }

      return buildStraightLineRoute(origin, destination, leg);
    })();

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
        route:route&&route.distanceKm>=0.05?{...route,eta:driver&&tracking.status==='active'&&route.durationMinutes>0?new Date(Date.now()+route.durationMinutes*60000).toISOString():null}:null,
        fallback,
        tracking: {
          shared: tracking.shared !== null,
          lost: tracking.lost,
          required: tracking.required,
          label: tracking.label,
        },
        maps: {
          provider: maps.provider,
          configured: maps.configured,
          message: maps.message,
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
