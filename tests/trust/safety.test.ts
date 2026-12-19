import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { templates } from "../../app/lib/trust/templates";
import { legalDraft, legalAction, sections } from "../../app/lib/trust/legal";
import {
  chargeMatches,
  processPaymentWebhook,
} from "../../app/lib/wallet/paymentWebhookService";
import { normalizeWebhookEvent } from "../../app/lib/wallet/webhook";
import {
  documentIsValid,
  missingRequiredDocuments,
  REQUIRED_DRIVER_DOCUMENTS,
} from "../../app/lib/delivery/driverDocuments";
import { splitDeliveryAmounts } from "../../app/lib/delivery/pricing";
import { loadCodForMission } from "../../app/lib/orders/codService";
import { resolveAdminPermissions } from "../../app/lib/delivery/adminPolicy";
test("36 projets privés, 187 articles et ciblages valides", () => {
  assert.equal(new Set(templates.map((d) => d.slug)).size, 36);
  let total = 0;
  for (const t of templates) {
    assert.deepEqual(legalDraft({ ...t }), t);
    const parts = sections(t.body);
    assert(parts.filter((p) => p.chapter).length >= 2);
    total += parts.filter((p) => p.article).length;
  }
  assert.equal(total, 187);
});
test("HTML, audience ambiguë, accord implicite et date rétroactive refusés", () => {
  const id = "00000000-0000-4000-a000-000000000001";
  for (const changes of [
    { title: "<img>" },
    { body: "# A\n## B\n<script>1</script>" },
    { audience: ["all", "buyer"] },
    { body: "# A\n## B" },
  ])
    assert.throws(() => legalDraft({ ...templates[0], ...changes }));
  assert.throws(() =>
    legalAction({ action: "accept", id, hash: "a".repeat(64), context: "web" }),
  );
  assert.throws(() =>
    legalAction({
      action: "publish",
      id,
      revision: 1,
      effective: "2020-01-01",
    }),
  );
  assert.throws(() =>
    legalAction({
      action: "accept",
      id,
      confirm: true,
      hash: "a".repeat(64),
      context: "admin",
    }),
  );
});
test("un document expiré, illisible ou juste déposé ne vaut pas validation", () => {
  const now = new Date("2026-12-17T00:00:00Z");
  for (const expiresAt of ["date", "2026-12-16", now])
    assert.equal(
      documentIsValid({ status: "approved", expiresAt }, now),
      false,
    );
  const docs = REQUIRED_DRIVER_DOCUMENTS.map((docType) => ({
    docType,
    status: "approved",
    expiresAt: "2000-01-01",
  }));
  assert.deepEqual(missingRequiredDocuments(docs), REQUIRED_DRIVER_DOCUMENTS);
  assert(!resolveAdminPermissions("support").includes("drivers.review"));
  assert(!resolveAdminPermissions("finance").includes("trust.mediate"));
});
test("commission arrondie une seule fois et nulle pour une équipe personnelle", () => {
  for (const sellerExecutes of [true, false]) {
    const split = splitDeliveryAmounts({
      productAmount: 5100,
      deliveryFee: 3001,
      currency: "XOF",
      platformFeePercent: 12.5,
      sellerExecutes,
    });
    assert.equal(split.platformFee, sellerExecutes ? 0 : 375);
    assert.equal(
      split.platformFee + split.driverAmount + split.sellerAmount,
      8101,
    );
  }
});
test("aucun repli COD sur le prix du produit, ni sur une autre expédition", async () => {
  const mission = {
    orderId: "x",
    pricing: { currency: "XOF", deliveryFee: 3000 },
  };
  for (const value of [null, 0, 4500, "invalid"]) {
    const db = {
      from: () => db,
      select: () => db,
      eq: () => db,
      maybeSingle: async () => ({
        data: {
          id: "x",
          total_amount: 50000,
          payment_status: "cod_pending",
          currency: "XOF",
          cod_expected_amount: value,
        },
      }),
    };
    await assert.rejects(loadCodForMission(db as never, mission as never));
  }
});
test("webhook public fermé au manuel, aux signatures fausses et événements incomplets ou inversés", async () => {
  const secret = "test-webhook";
  const logs: unknown[] = [];
  const db = {
    from: (t: string) => {
      assert.equal(t, "payment_webhooks");
      return {
        insert: (data: unknown) => {
          logs.push(data);
          return { error: null };
        },
      };
    },
  };
  const run = (
    data: unknown,
    event = "charge.success",
    valid = true,
    provider: "manual" | "paystack" = "paystack",
  ) => {
    const payload = { event, data },
      rawBody = JSON.stringify(payload);
    const signature = valid
      ? createHmac("sha512", secret).update(rawBody).digest("hex")
      : "wrong";
    return processPaymentWebhook(db as never, {
      secret,
      provider,
      rawBody,
      payload,
      request: new Request("https://test.invalid", {
        headers: { "x-paystack-signature": signature },
      }),
    });
  };
  const data = {
    id: 123,
    amount: 300000,
    currency: "XOF",
    reference: "TOP-test",
    status: "success",
  };
  await assert.rejects(run(data, "charge.success", true, "manual"));
  assert.equal(
    (await run(data, "charge.success", false)).status,
    "rejected_signature",
  );
  assert.equal((await run(data, "transfer.success")).status, "ignored_event");
  for (const changes of [
    { currency: undefined },
    { amount: undefined },
    { id: undefined },
    { amount: 100.1 },
    { amount: -100 },
    { status: "reversed" },
  ])
    assert.equal((await run({ ...data, ...changes })).credited, 0);
  assert(
    logs.every(
      (l) =>
        !JSON.stringify(l).includes("TOP-test") &&
        !JSON.stringify(l).includes(secret),
    ),
  );
  const e = normalizeWebhookEvent("paystack", { data });
  assert(chargeMatches("paystack", e, { status: true, data }));
  for (const changes of [
    { id: 5 },
    { currency: "USD" },
    { reference: "TOP-other" },
    { status: "reversed" },
    { amount: 300001 },
  ])
    assert(
      !chargeMatches("paystack", e, {
        status: true,
        data: { ...data, ...changes },
      }),
    );
});
