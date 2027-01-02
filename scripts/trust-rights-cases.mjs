import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
export async function rights(ctx) {
  const {
    db,
    a,
    b,
    scalar,
    user,
    check,
    race,
    owner,
    staff,
    reviewer,
    buyer,
    shop,
    order,
    mission,
    driver,
    driverUser,
  } = ctx;
  const seller2 = await user();
  const shop2 = await scalar(
    "insert into seller_profiles(user_id,shop_name,application_status) values($1,'Autre boutique','approved') returning id",
    [seller2],
  );
  await db.query(
    "insert into trust_release_rules(protection_min,seller_min,driver_min,approved_by,reviewed_by,enabled) values(300,1440,300,$1,$2,true)",
    [staff, reviewer],
  );
  let promoted;
  if(process.argv.includes("--affiliate-returns")){
    const partner=await user();
    await db.query("update ibx_aff_rules set enabled=true,auto_accept=true,terms='Conditions du laboratoire local'");
    promoted=await scalar("insert into products(seller_id,name,price,category,image_url,stock,is_active,currency) values($1,'Test',1000,'Autres','https://example.invalid/p.webp',10,true,'XOF') returning id",[shop]);
    const run=(actor,op,args)=>scalar("select ibx_aff_action($1,$2,$3)",[actor,op,args]);
    await run(partner,"apply",{version:1,accepted:true});
    const {link}=await run(partner,"link",{product:promoted});
    const info={link,product:promoted,visitor:randomUUID()};
    const {receipt}=await run(null,"click",info);
    await run(buyer,"claim",{...info,receipt});
  }
  const o = await order(4900);
  const add = async (seller, qty) => {
    const product = promoted&&seller===shop ? promoted : await scalar(
      "insert into products(seller_id,name,price,category) values($1,'Test',1000,'Autres') returning id",
      [seller],
    );
    return scalar(
      "insert into order_items(order_id,seller_id,product_id,product_name,quantity,unit_price,total_price,currency) values($1,$2,$3,'Test',$4,1000,$4::int*1000,'XOF') returning id",
      [o, seller, product, qty],
    );
  };
  const i1 = await add(shop, 4),
    i2 = await add(shop2, 1);
  await db.query("begin");
  try {
    await db.query(
      "insert into reviews(user_id,product_id,rating) select $1,product_id,5 from order_items where id=$2",
      [seller2, i1],
    );
    const signals = await scalar(
      "select trust_risk_review(now()-interval '1 day')",
    );
    assert.equal(
      signals["Avis sans commande payée du produit par leur auteur"],
      1,
    );
  } finally {
    await db.query("rollback");
  }
  await db.query(
    "insert into seller_promos(seller_id,promo_type,label,code,discount) values($1,'coupon','Remise test','TEST10',10)",
    [shop],
  );
  await db.query(
    "update orders set discount_amount=400,promo_code='TEST10' where id=$1",
    [o],
  );
  const m1 = await mission(o, shop, 3000, 100),
    m2 = await mission(o, shop, 1000, 100),
    m3 = await mission(o, shop2, 1000, 100);
  const pack = (actor, m, item, qty) =>
    db.query("select trust_pack_goods($1,$2,$3,\'standard\')", [
      actor,
      m,
      JSON.stringify([{ id: item, qty }]),
    ]);
  const buy = (c) =>
    scalar("select trust_purchase($1,$2,4900,10)", [buyer, o], c);
  await assert.rejects(pack(seller2, m1, i1, 3), /PACK_DENIED/);
  await assert.rejects(buy(db), /PACK_REQUIRED/);
  await pack(owner, m1, i1, 3);
  await assert.rejects(pack(owner, m2, i1, 2), /INVALID_QUANTITY/);
  await pack(owner, m2, i1, 1);
  const payment = await race(buy, buy, 2);
  if(promoted){const table=(await scalar("select to_regclass('public.ibx_aff_preprod_results') is not null"))?"ibx_aff_preprod_results":"ibx_aff_results";assert.equal(await scalar("select amount::int from "+table+" where item=$1",[i1]),180);}
  if(await scalar("select to_regclass('public.ibx_sale_commission_policy') is not null")){assert.equal(await scalar("select trust_purchase($1,$2,4900,15)",[buyer,o]),payment);assert.equal(await scalar("select sum(fee)::int from ibx_sale_commission_lines where order_id=$1",[o]),460);assert.equal(await scalar("select count(*)::int from ibx_aff_preprod_sales where order_id=$1",[o]),promoted?1:0);}else await assert.rejects(scalar("select trust_purchase($1,$2,4900,15)",[buyer,o]),/PURCHASE_CONFLICT/);
  await assert.rejects(
    scalar("select trust_purchase($1,$2,4900,10)", [owner, o]),
  );
  await assert.rejects(
    scalar("select trust_purchase($1,$2,4800,10)", [buyer, o]),
    /PAYMENT_REVIEW/,
  );
  assert.equal(
    await scalar("select sum(net)::int from trust_lines where order_id=$1", [
      o,
    ]),
    4140,
  );
  assert.equal(
    await scalar(
      "select sum(discount)::int from trust_lines where seller_id=$1",
      [shop2],
    ),
    0,
  );
  assert.equal(
    await scalar("select sum(gross)::int from trust_freight where source=$1", [
      payment,
    ]),
    300,
  );
  const deliver = async (m) =>
    db.query(
      "update delivery_orders set driver_id=$1,status='delivered',delivered_at=now() where id=$2",
      [driver, m],
    );
  await deliver(m1);
  assert.equal(
    await scalar(
      "select count(*)::int from trust_lines where delivered_at is not null",
    ),
    1,
  );
  await db.query("select delivery_sync_driver_earning($1)", [m1]);
  const first = await scalar(
    "select item_id from trust_lines where mission=$1",
    [m1],
  );
  const claim =
    (m, id, key, qty = 1) =>
    (c) =>
      scalar(
        "select trust_claim_parts($1,$2,$3,'Produit non conforme','not_as_described',$4)",
        [buyer, m, JSON.stringify([{ id, qty }]), key],
        c,
      );
  const key = randomUUID();
  await assert.rejects(claim(m1, first, key, 4)(db), /INVALID_ITEM/);
  const before = await ctx.balance();
  await race(claim(m1, first, key), ctx.reserve("during-claim", before), 2);
  assert.equal(await ctx.balance(), 0);
  const d = await race(claim(m1, first, key), claim(m1, first, key), 2);
  await assert.rejects(ctx.reserve("frozen-only", 500)(db));
  assert(d.frozen);
  if(promoted){const table=(await scalar("select to_regclass('public.ibx_aff_preprod_results') is not null"))?"ibx_aff_preprod_results":"ibx_aff_results";assert.equal(await scalar("select state from "+table+" where item=$1",[i1]),"review");}
  assert.equal(
    await scalar("select trust_priority from delivery_disputes where id=$1", [
      d.dispute,
    ]),
    2,
  );
  await assert.rejects(claim(m1, first, key, 2)(db), /IDEMPOTENCY_CONFLICT/);
  assert.equal(
    await scalar(
      "select sum(net)::int from trust_lines where hold_tx is not null",
    ),
    810,
  );
  assert.equal(
    await scalar(
      "select sum(net)::int from trust_lines where order_id=$1 and hold_tx is null",
      [o],
    ),
    3330,
  );
  const release = (c) => scalar("select trust_release_due(true)", [], c);
  await db.query(
    "update trust_lines set protected_until=now()-interval '1 minute',due_at=now()-interval '1 minute' where mission=$1",
    [m1],
  );
  await a.query("begin");
  assert.equal(await release(a), 1);
  await a.query("rollback");
  await race(release, release, 2);
  assert.equal(
    await scalar(
      "select sum(net)::int from trust_lines where release_tx is not null",
    ),
    1620,
  );
  await deliver(m2);
  await deliver(m3);
  const second = await scalar(
    "select item_id from trust_lines where mission=$1",
    [m3],
  );
  await db.query(
    "update trust_lines set protected_until=now()-interval '1 minute',due_at=now()-interval '1 minute' where mission=$1",
    [m3],
  );
  await race(claim(m3, second, randomUUID()), release, 2);
  await release(db);
  assert.equal(
    await scalar(
      "select sum(net)::int from trust_lines where release_tx is not null",
    ),
    2520,
  );
  assert.equal(
    await scalar(
      "select count(*)::int from trust_claim_receipts where not frozen",
    ),
    1,
  );
  assert.equal(
    await scalar(
      "select sum(quantity)::int from trust_lines where original_item=$1",
      [i1],
    ),
    4,
  );
  assert.equal(
    await scalar(
      "select sum(net)::int from trust_lines where original_item=$1",
      [i2],
    ),
    900,
  );
  await check();
  console.log(
    "OK multivendeur • coupon, trois colis, paiement rejoué, gel 810 pour une unité sur trois, reprise, litige tardif sans débit",
  );
  if (process.argv.includes("--decisions"))
    await (
      await import("./trust-decision-cases.mjs")
    ).decisions({ ...ctx, first, m1, m2, caseId: d.dispute });
}
