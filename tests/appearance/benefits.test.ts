import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  simulateBenefits,
  defaultTiles,
  tiles,
  settings,
  offerTerms,
  estimate,
  saveOffer,
} from "../../app/lib/benefits";
import { createClient } from "@supabase/supabase-js";
import { benefitsTool } from "../../app/lib/ibx-ai/tools/benefits";
import {
  evaluatePromoCoupon,
  findPromoCouponByCode,
  computeEligibleSubtotal,
} from "../../app/lib/promos/promoService";
const uid = randomUUID(),
  seller = randomUUID();
const p = {
  id: randomUUID(),
  name: "Test",
  price: 20000,
  category: "Son",
  seller_id: seller,
};
const form = {
  product_ids: [p.id],
  discount: "10",
  cap: "2000",
  budget: "40000",
  max_uses: "20",
  label: "Essai",
  coins: false,
  visibility: "private",
  max_uses_per_buyer: 1,
};
test("Paramètres de simulation sans autorisation de débit et destinations fermées", () => {
  assert.equal(tiles(defaultTiles).length, 3);
  for (const bad of [
    { destination: "https://example.org" },
    { motion: "X" },
    { rank: -1 },
    { image: "http://evil.invalid" },
    { starts: "2027-02-22T15:00", ends: "2027-01-01T12:01" },
  ]) {
    assert.throws(() =>
      tiles([{ ...defaultTiles[0], ...bad }, ...defaultTiles.slice(1)]),
    );
  }
  assert.throws(() => settings({ week: "10,5" }));
  assert.throws(() => settings({ share: "125" }));
  assert.ok(
    !("approved" in settings({ approved: true, balance: 100, share: "50" })),
  );
});
test("Budget et net vendeur déterministes, sélection limitée à ses articles", () => {
  const t = estimate({ ...form, price: 1, net: 8888 }, [p], 10);
  assert.equal(t.rows[0].net, 16200);
  assert.equal(estimate(form, [p], 0).rows[0].net, 18000);
  assert.equal(estimate({ ...form, budget: "500" }, [p], 6).rows[0].net, 18330);
  for (const patch of [
    { discount: "101" },
    { product_ids: [randomUUID()] },
    { max_uses: "-1" },
    { cap: "50.1" },
    { budget: "" },
  ])
    assert.throws(() => offerTerms({ ...form, ...patch }, [p], true));
});
test("Sauvegarde du vendeur · impossibilité de publier les nouvelles formules ou de choisir une autre boutique", async () => {
  let payload: any;
  const db = createClient("https://example.invalid", "mock", {
    global: {
      fetch: async (url, init) => {
        const u = new URL(String(url));
        if (u.pathname.endsWith("/products")) {
          assert.equal(u.searchParams.get("seller_id"), "eq." + seller);
          return Response.json([p]);
        }
        if (u.pathname.endsWith("/seller_promos")) {
          payload = JSON.parse(String(init?.body));
          return Response.json({ id: randomUUID() });
        }
        throw Error("Accès inattendu");
      },
    },
  });
  const save = (x: any, action = "publish") =>
    saveOffer(db, uid, seller, {
      confirm: true,
      action,
      offer: { ...form, ...x },
    });
  await assert.rejects(save({}), /Financement/);
  await assert.rejects(save({ fixed: "1000", cap: "" }), /Financement/);
  await assert.rejects(
    save({ visibility: "targeted", targets: "x", cap: "" }),
    /Clients/,
  );
  await save({ fixed: "1000" }, "draft");
  assert.equal(payload.is_active, false);
  await save({
    issuer: "platform",
    seller_id: randomUUID(),
    cap: "",
    visibility: "public",
    amount: 1,
    targets: uid,
  });
  assert.equal(payload.seller_id, seller);
  assert.equal(payload.issuer, "seller");
  assert.equal(payload.amount, undefined);
  assert.equal(payload.visibility, "public");
  assert.deepEqual(payload.targets, []);
});
test("Coupon ciblé · date, bénéficiaire et refus de cumul sur la fiche remisée", async () => {
  let start_on = "2099-01-01";
  const db = createClient("https://example.invalid", "mock", {
    global: {
      fetch: async (url, init) => {
        const u = new URL(String(url));
        if (u.pathname.endsWith("seller_promos"))
          return Response.json([
            {
              id: randomUUID(),
              code: "TEST",
              seller_id: seller,
              discount: 10,
              start_on,
              promo_type: "coupon",
              visibility: "targeted",
              targets: [uid],
              stack: false,
            },
          ]);
        if (u.pathname.endsWith("products"))
          return Response.json([{ ...p, old_price: 30000 }]);
        throw Error("moratoire");
      },
    },
  });
  assert.equal(await findPromoCouponByCode(db, "TEST", uid), null);
  start_on = "2020-11-11";
  assert.equal(await findPromoCouponByCode(db, "TEST", randomUUID()), null);
  const c = await findPromoCouponByCode(db, "TEST", uid);
  assert.ok(c);
  assert.equal(
    evaluatePromoCoupon({
      promo: { ...c, wholeAmount: true },
      eligibleSubtotal: 20001,
    }).ok,
    false,
  );
  assert.equal(
    evaluatePromoCoupon({
      promo: { ...c, wholeAmount: true },
      eligibleSubtotal: 20000,
    }).ok,
    true,
  );
  assert.equal(
    await computeEligibleSubtotal(db, c, [{ productId: p.id, quantity: 1 }]),
    0,
  );
});
test("IBX AI · simulation en lecture seule et refus des rôles absents", async () => {
  const ctx: any = {
    userId: uid,
    permissions: { assistantEnabled: true, grants: { read_seller_data: true } },
    supabase: createClient("https://example.invalid", "mock", {
      global: {
        fetch: async (url, init) => {
          assert.equal(init?.method, "GET");
          if(new URL(String(url)).pathname.endsWith("ibx_sale_commission_policy")) return Response.json({version:1,default_bps:1000,category_bps:{Son:500}});
          return Response.json([p]);
        },
      },
    }),
  };
  for (const kind of ["coupon", "cards", "coins"])
    await assert.rejects(benefitsTool.run(ctx, { kind }));
  ctx.sellerId = seller;
  const result = await benefitsTool.run(ctx, {
    kind: "coins",
    sales: 5,
    cap: 2000,
    discount: 10,
    budget: 5500,
  });
  assert.match(result.text, /5500/);
  assert.equal(result.action, undefined);
});

test("Simulation · priorité unique, budget et partage du financement", () => {
  const r = {
    priority: "best",
    unit: "1000",
    maximum: "5000",
    budget: "750",
    limit: "2500",
    share: "50",
  };
  const f = {
    ...form,
    discount: 10,
    cap: 2000,
    spent: 0,
    used: 0,
    max_uses: 2,
  };
  const a = simulateBenefits(r, { balance: 5000, coupon: 1000 }, f, p);
  assert.equal(a.coins, 1500);
  assert.equal(a.final, 18500);
  assert.equal(a.sellerCost, 750);
  assert.equal(a.platformCost, 750);
  const b = simulateBenefits(r, { balance: 125, coupon: 1000 }, f, p);
  assert.equal(b.coins, 0);
  assert.equal(b.final, 19000);
  assert.equal(
    simulateBenefits(
      { ...r, priority: "coins" },
      { balance: 125, coupon: 1000 },
      f,
      p,
    ).final,
    19875,
  );
  assert.equal(
    simulateBenefits({ ...r, share: "100" }, { balance: 5000 }, f, p)
      .sellerCost,
    0,
  );
  assert.equal(
    simulateBenefits({ ...r, share: "0" }, { balance: 5000 }, f, p)
      .platformCost,
    0,
  );
});
