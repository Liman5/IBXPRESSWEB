import type { GeoPoint } from "./types";

const deliveryLegStatuses = new Set(["picked_up", "in_transit", "driver_arrived_delivery", "delivery_verification"]);

/** Use a road route from the fixed collection point, not stale courier GPS. */
export function missionRouteOrigin(input: {
  leg: "pickup" | "dropoff";
  status: string;
  liveDriver: GeoPoint | null;
  pickup: GeoPoint | null;
  destination: GeoPoint | null;
  allowReference: boolean;
}): { point: GeoPoint; kind: "live" | "reference" } | null {
  const { leg, status, liveDriver, pickup, destination, allowReference } = input;
  if (!destination) return null;
  const distinct = (p: GeoPoint) => p.lat !== destination.lat || p.lng !== destination.lng;
  if (liveDriver && distinct(liveDriver)) return { point: liveDriver, kind: "live" };
  if (allowReference && leg === "dropoff" && deliveryLegStatuses.has(status) && pickup && distinct(pickup))
    return { point: pickup, kind: "reference" };
  return null;
}
