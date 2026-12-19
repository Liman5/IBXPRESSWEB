import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { HttpError, handleApiError, jsonError, jsonOk, readJsonBody } from "../app/lib/http.ts";

const filename = "app/api/delivery/missions/[missionId]/delivery-code/route.ts";
const compiled = ts.transpile(fs.readFileSync(filename, "utf8"), {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
});
const handlers = {};
const mission = { id: "mission", buyerId: "acheteur", driverId: "driver-profile", status: "driver_arrived_delivery" };
let actor = "acheteur", driverUser = "livreur", loaded = 0, issued = 0;
const dependencies = {
  http: { HttpError, handleApiError, jsonError, jsonOk, readJsonBody },
  supabaseServer: {
    requireUser: async () => ({ id: actor }),
    createServiceClient: () => {
      const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { user_id: driverUser } }) };
      return { from: () => query };
    },
  },
  missionService: { loadMission: async () => mission },
  deliveryService: {
    isDeliveryCodeAvailableStatus: (s) => s === "driver_arrived_delivery",
    loadDeliveryCode: async () => { loaded++; return null; },
    issueDeliveryCode: async () => { issued++; return { code: "fixture" }; },
  },
};
new Function("require", "exports", compiled)((name) => dependencies[name.split("/").at(-1)], handlers);
const call = (method) => handlers[method](
  new Request("https://local.test/delivery-code", { method, ...(method === "POST" ? { body: "{}" } : {}) }),
  { params: Promise.resolve({ missionId: mission.id }) },
);
for (const method of ["GET", "POST"]) {
  actor = "livreur";
  const other = await call(method);
  assert.equal(other.status, 403);
  assert.equal((await other.json()).details, undefined);
  actor = "acheteur";
  driverUser = "acheteur";
  const overlap = await call(method);
  assert.equal(overlap.status, 403);
  const refusal = await overlap.json();
  assert.equal(refusal.details.reason, "buyer_is_assigned_driver");
  assert.equal(refusal.data, undefined);
  driverUser = "livreur";
}
assert.deepEqual([loaded, issued], [0, 0]);
mission.status = "driver_arrived_pickup";
assert.equal((await call("GET")).status, 409);
mission.status = "driver_arrived_delivery";
const get = await call("GET");
assert.equal(get.status, 200);
assert.equal(get.headers.get("cache-control"), "private, no-store");
assert.equal((await get.json()).data.code, null);
const post = await call("POST");
assert.equal(post.status, 200);
assert.equal((await post.json()).data.code.code, "fixture");
assert.deepEqual([loaded, issued], [1, 1]);
console.log("OK route acheteur : lecture et génération privées, refus sans code et séparation des rôles.");
