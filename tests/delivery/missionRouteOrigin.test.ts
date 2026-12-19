import test from "node:test";
import assert from "node:assert/strict";
import { missionRouteOrigin } from "../../app/lib/delivery/maps/missionRouteOrigin";

const pickup = { lat: 6.18, lng: 1.24 };
const destination = { lat: 6.23, lng: 1.59 };
const live = { lat: 6.20, lng: 1.31 };
const input = { leg: "dropoff" as const, status: "driver_arrived_delivery", liveDriver: null, pickup, destination, allowReference: true };

test("buyer can see a road route between known stops when driver GPS is stale", () => {
  assert.deepEqual(missionRouteOrigin(input), { point: pickup, kind: "reference" });
  assert.deepEqual(missionRouteOrigin({ ...input, liveDriver: destination }), { point: pickup, kind: "reference" });
});

test("shared live driver location takes precedence", () => {
  assert.deepEqual(missionRouteOrigin({ ...input, liveDriver: live }), { point: live, kind: "live" });
});

test("no reference for navigation roles, pickup, terminal states or invalid route pairs", () => {
  assert.equal(missionRouteOrigin({ ...input, allowReference: false }), null);
  assert.equal(missionRouteOrigin({ ...input, leg: "pickup" }), null);
  assert.equal(missionRouteOrigin({ ...input, status: "delivered" }), null);
  assert.equal(missionRouteOrigin({ ...input, pickup: null }), null);
  assert.equal(missionRouteOrigin({ ...input, destination: null }), null);
  assert.equal(missionRouteOrigin({ ...input, pickup: destination }), null);
});

test("road cache never reuses an exact-driver result for a shared position in the same cell", async () => {
  const { cachedRoutePath } = await import("../../app/lib/delivery/maps/routeCache");
  let calls = 0;
  const provider = {
    name: "fake-provider-map-privacy", configured: true,
    geocode: async () => null, reverseGeocode: async () => null, estimateRoute: async () => null,
    routePath: async () => ({ encodedPolyline: String(++calls), distanceKm: 1, durationMinutes: 1, provider: "fake" }),
  };
  const exact = { lat: 6.2003, lng: 1.3104 };
  assert.equal((await cachedRoutePath(provider, exact, destination, "private"))?.encodedPolyline, "1");
  assert.equal((await cachedRoutePath(provider, live, destination, "shared"))?.encodedPolyline, "2");
  assert.equal((await cachedRoutePath(provider, live, destination, "shared"))?.encodedPolyline, "2");
  assert.equal(calls, 2);
});
