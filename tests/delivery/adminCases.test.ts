import assert from "node:assert/strict";
import { test } from "node:test";
import { listAdminCases, listMissionCases } from "../../app/lib/delivery/caseService";

function caseDb() {
  const rows = [
    ...Array.from({ length: 201 }, (_, i) => ({
      id: "gps-" + i, delivery_id: "test-mission", incident_type: "location_unavailable", detected_by: "system",
    })),
    { id: "manual-gps", delivery_id: "test-mission", incident_type: "location_unavailable", detected_by: "driver" },
    { id: "manual-delivery", delivery_id: "test-mission", incident_type: "delivery_failed", detected_by: "buyer" },
  ];
  const db = {
    from(table: string) {
      let data = table === "delivery_incidents" ? rows.slice() : [];
      const query = {
        select() { return query; },
        order() { return query; },
        eq(key: keyof (typeof rows)[number], value: string) {
          data = data.filter((row) => row[key] === value);
          return query;
        },
        or(filter: string) {
          assert.equal(filter, "incident_type.neq.location_unavailable,detected_by.neq.system,detected_by.is.null");
          data = data.filter((row) => row.incident_type !== "location_unavailable" || row.detected_by !== "system");
          return query;
        },
        limit(value: number) {
          // PostgREST applies filters before LIMIT regardless of builder order.
          limit = value;
          return query;
        },
        then(done: (result: { data: typeof rows; error: null }) => void) {
          done({ data: limit === undefined ? data : data.slice(0, limit), error: null });
        },
      };
      let limit: number | undefined;
      return query;
    },
  };
  return db as unknown as Parameters<typeof listAdminCases>[0];
}

test("the admin receives human reports even when GPS exhausts its separate limit", async () => {
  const result = await listAdminCases(caseDb());
  assert.deepEqual(result.incidents.map((row) => row.id), ["manual-gps", "manual-delivery"]);
  assert.equal(result.trackingAlerts.length, 200);
  assert(result.trackingAlerts.every((row) => row.detectedBy === "system"));
});

test("the per-mission history still returns both sources", async () => {
  const result = await listMissionCases(caseDb(), "test-mission");
  assert.equal(result.incidents.length, 203);
  assert.equal(result.incidents[0].id, "gps-0");
  assert.equal(result.incidents.at(-1)?.id, "manual-delivery");
});
