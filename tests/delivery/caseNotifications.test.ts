
import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceReturn, createReturn } from "../../app/lib/delivery/caseService";
import { planCaseRecipients } from "../../app/lib/delivery/caseNotifications";
import { findNotificationEvent } from "../../app/lib/notifications/catalog";
import { NOTIFICATION_TEMPLATES } from "../../app/lib/notifications/render";

const missionId = "4c63f398-ef30-4f81-94f5-df14fb245469";
test("push and inbox are enabled by default for decisions, new returns and completed returns", () => {
  for (const key of ["delivery.incident_decided", "delivery.return_created", "delivery.return_completed"]) {
    const spec = findNotificationEvent(key)!;
    assert.equal(spec.category, "delivery");
    assert.deepEqual(spec.channels, ["in_app", "push"]);
    assert(NOTIFICATION_TEMPLATES[key]);
  }
});

test("a participant with several roles receives one notice with a supported link", () => {
  assert.deepEqual(planCaseRecipients(missionId, [
    { userId: "seller", role: "seller" },
    { userId: "shared-account", role: "driver" },
    { userId: "shared-account", role: "buyer" },
    { userId: "automated", role: "system" },
  ]), [
    { userId: "seller", audience: "seller", deepLink: "/seller-dashboard?missionId=" + missionId },
    { userId: "shared-account", audience: "driver", deepLink: "/driver-dashboard?missionId=" + missionId },
  ]);
});

test("a fictitious return reaches the seller without reassigning or replacing the original mission", async () => {
  let record: Record<string, unknown> = {};
  const events: string[] = [];
  const db = {
    from(table: string) {
      let next: Record<string, unknown> | undefined;
      const query = {
        insert(row: Record<string, unknown>) {
          if (table === "delivery_events") {
            events.push(String(row.event_type));
            return { error: null };
          }
          assert.equal(table, "delivery_returns");
          next = { id: "fictitious-return", ...row };
          return query;
        },
        update(row: Record<string, unknown>) {
          assert.equal(table, "delivery_returns");
          next = { ...record, ...row };
          return query;
        },
        eq(key: string, value: unknown) {
          if (key === "status") assert.equal(value, record.status);
          return query;
        },
        select() { return query; },
        maybeSingle() {
          if (table === "delivery_orders") return { data: { order_id: "order", seller_id: "seller-id", buyer_id: "", driver_id: null }, error: null };
          if (table === "seller_profiles") return { data: null, error: null };
          assert.equal(table, "delivery_returns");
          if (next) record = next;
          return { data: record, error: null };
        },
      };
      return query;
    },
  } as unknown as Parameters<typeof createReturn>[0];
  const mission = { id: missionId, orderId: "order", buyerId: "", driverId: null,
    sellerId: "seller-id", pricing: { currency: "XOF" } } as Parameters<typeof createReturn>[1]["mission"];
  const created = await createReturn(db, { mission, actorId: "admin", reason: "transport_incident", notes: "Parcel dummy" });
  assert.equal(created.status, "return_required");
  await assert.rejects(advanceReturn(db, { returnId: created.id, actorId: "admin", to: "returned_to_seller" }), /Étape impossible/);
  for (const to of ["return_assigned", "return_pickup", "return_in_transit", "returned_to_seller"]) {
    const step = await advanceReturn(db, { returnId: created.id, actorId: "admin", to });
    assert.equal(step.status, to);
  }
  assert.equal(events.at(-1), "RETURNED_TO_SELLER");
});
