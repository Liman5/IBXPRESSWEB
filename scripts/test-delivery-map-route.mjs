import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const filename = "app/api/delivery/missions/[missionId]/route/route.ts";
const code = ts.transpile(fs.readFileSync(filename, "utf8"), {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.CommonJS,
});
const out = {};
const place = (lat, lng) => ({ address: "Adresse de test", lat, lng, city: "Lomé" });
const mission = {
  id: "mission",
  buyerId: "buyer",
  sellerId: "shop",
  driverId: "driver",
  pickup: place(6, 1),
  dropoff: place(6.1, 1.2),
  status: "driver_en_route_to_pickup",
};
const exact = { lat: 6.01, lng: 1.03, accuracyM: 4, recordedAt: new Date().toISOString(), heading: 90 };
const shared = { ...exact, lat: 6, lng: 1.04, heading: undefined };
let actor = "courier",
  offline = false,
  lost = false;
const requests = [];
const modules = {
  http: {
    jsonOk: (data) => Response.json(data),
    jsonError: (status, message) => Response.json({ message }, { status }),
    handleApiError: (e) => {
      throw e;
    },
  },
  supabaseServer: {
    requireUser: async () => ({ id: actor }),
    isAdminUser: async () => false,
    createServiceClient: () => {
      const q = {
        select: () => q,
        eq: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: actor === "courier" ? { id: "driver" } : null }),
      };
      return { from: () => q };
    },
  },
  config: {
    DELIVERY_CONFIG: {},
    getMapsConfig: () => ({ style: { url: "style", attribution: "OSM" } }),
    resolveProviderId: () => "osm",
  },
  locationService: {
    loadMissionTracking: async (_, __, opts) => ({
      status: "active",
      lost,
      exact: opts.includeExact ? exact : null,
      shared,
    }),
  },
  missionService: {
    loadMissionBundle: async () => ({ mission }),
    loadSellerIdForUser: async () => (actor === "seller" ? "shop" : null),
  },
  maps: {
    describeMapsStatus: () => ({ configured: true }),
    getMapsProvider: () => ({ configured: false }),
    MapServiceError: Error,
    getRoute: async (params) => {
      requests.push(params);
      if (offline) throw Error("offline");
      return {
        points: [params.origin, { lat: 6.02, lng: 1.01 }, params.destination],
        distanceKm: 2,
        durationMin: 5,
        profile: "driving-car",
      };
    },
  },
  polyline: {},
  routeCache: {},
  routePlan: { buildMissionRoutePlan: () => ({ markers: [], legs: [] }) },
};
new Function("require", "exports", code)((name) => modules[name.split("/").at(-1)], out);
const fetchRoute = (query = "leg=pickup") =>
  out.GET(new Request("https://local.test/route?" + query), {
    params: Promise.resolve({ missionId: mission.id }),
  });
const view = async (query) => (await (await fetchRoute(query)).json()).route;
const first = await view();
assert.equal(first.driver.lat, exact.lat);
assert.equal(first.driver.heading, 90);
assert.equal(first.route.points.length, 3);
assert.equal(first.nextPoints.length, 3);
assert.deepEqual(
  requests.map((x) => x.leg),
  ["pickup", "dropoff"],
);
assert.deepEqual(requests[0].destination, { lat: 6, lng: 1 });
assert.equal((await view("route=0")).route, null);
assert.equal(requests.length, 2);
actor = "buyer";
assert.equal((await view()).driver, null);
mission.status = "in_transit";
const buyer = await view("leg=dropoff");
assert.equal(buyer.driver.lat, shared.lat);
assert.equal(buyer.driver.heading, undefined);
assert.equal(buyer.nextPoints, undefined);
actor = "outside";
assert.equal((await fetchRoute()).status, 403);
actor = "courier";
offline = true;
const failed = await view("leg=dropoff");
assert.equal(failed.route, null);
assert.equal(failed.fallback, null);
offline = false;
lost = true;
assert.equal((await view("leg=dropoff")).route, null);
lost = false;
mission.dropoff = place(0, 0);
const missing = await view("leg=dropoff");
assert.equal(missing.dropoff.lat, null);
assert.equal(missing.route, null);
console.log(
  "OK itinéraire réel fourni par le moteur simulé, étapes, visibilité, perte réseau et coordonnées manquantes",
);
