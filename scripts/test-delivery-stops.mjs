import fs from "node:fs";
import assert from "node:assert/strict";
import ts from "typescript";
const mobile = process.argv[2] ?? "C:/IBXpressMobile";
function module(path) {
  const out = {};
  new Function(
    "exports",
    ts.transpile(fs.readFileSync(path, "utf8"), {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    }),
  )(out);
  return out;
}
const { orderStops } = module("app/lib/delivery/runPlan.ts");
const origin = { lat: 6, lng: 1 };
const list = [3, 1, 2].map((id) => ({ ...origin, id: String(id), city: "Test", lng: 1 + id / 100 }));
assert.deepEqual(
  orderStops(origin, list).map((x) => x.id),
  ["1", "2", "3"],
);
assert.deepEqual(
  orderStops(origin, list.reverse()).map((x) => x.id),
  ["1", "2", "3"],
);
assert.throws(() => orderStops(origin, list.concat(list, list)));
for (const base of ["app/lib/delivery/", mobile + "/src/features/driver/"]) {
  const { steps } = module(base + "steps.ts");
  const events = Array.from({ length: 100 }, () => ({
    statusTo: "driver_en_route_to_pickup",
    eventType: "LOCATION_UPDATED",
    createdAt: "2026-12-05",
  }));
  events.push({
    statusTo: "driver_en_route_to_pickup",
    eventType: "STATUS_CHANGED",
    createdAt: "2026-12-07",
  });
  const timeline = steps("driver_en_route_to_pickup", events, "2026-12-03");
  const current = timeline.filter((x) => x.name === "En route vers le vendeur");
  assert.equal(current.length, 1);
  assert.equal(current[0].date, "2026-12-07");
}
const routes = mobile + "/src/app/driver/";
assert.deepEqual(fs.readdirSync(routes + "(main)").sort(), [
  "_layout.tsx",
  "gains.tsx",
  "index.tsx",
  "missions.tsx",
  "profil.tsx",
]);
for (const path of [
  "zones",
  "performances",
  "documents",
  "partenaires",
  "disponibilites",
  "reglements",
  "missions/[missionId]",
])
  assert.ok(fs.existsSync(routes + path + ".tsx"), path);
const deep = module(mobile + "/src/features/notifications/deepLink.ts");
for (const [link, expected] of [
  ["/driver-dashboard/partenaires", "/driver/partenaires"],
  ["/driver-dashboard?section=direct", "/driver/missions?section=direct"],
])
  assert.equal(deep.targetToRoute(deep.resolveNotificationTarget(link)), expected);
console.log("OK ordre, chronologies web/mobile, routes, liens de notification");
