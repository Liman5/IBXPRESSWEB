import fs from "node:fs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
export async function verifySalesCommissions(db, connect) {
  const q = async (sql, values = [], c = db) =>
    Object.values((await c.query(sql, values)).rows[0])[0];
  const user = () =>
    q("insert into auth.users(email) values($1) returning id", [
      randomUUID() + "@example.invalid",
    ]);
  const [buyer, seller, staff, affiliate, other] = [
    await user(),
    await user(),
    await user(),
    await user(),
    await user(),
  ];
  const call = (uid, op, data = {}) =>
    q("select ibx_aff_action($1,$2,$3)", [uid, op, data]);
  const shop = await q(
    "insert into seller_profiles(user_id,shop_name,application_status) values($1,'Atelier','approved') returning id",
    [seller],
  );
  const product = await q(
    "insert into products(seller_id,name,price,category,stock,is_active,image_url,currency) values($1,'Casque',20000,'Audio',20,true,'https://example.invalid/img.webp','XOF') returning id",
    [shop],
  );
  await db.query(
    "insert into admins(user_id,level,is_active,email) values($1,'owner',true,'staff@example.invalid')",
    [staff],
  );
  const originalPolicy=await q("select to_jsonb(p) from ibx_sale_commission_policy p");
  assert.equal(originalPolicy.default_bps,1000);
  const policy=()=>q("select to_jsonb(p) from ibx_sale_commission_policy p");
  const configure=async (defaultRate,overrides={})=>q("select ibx_sale_commission_config($1,$2,$3,$4)",[staff,(await policy()).version,defaultRate,overrides]);
  await assert.rejects(q("select ibx_sale_commission_config($1,1,1000,'{}'::jsonb)",[seller]),/DENIED/);
  await assert.rejects(configure(5001),/INVALID_RATE/);
  await assert.rejects(configure(1000,{not_a_category:10}),/INVALID_CATEGORY/);
  await configure(1000,{phones:500,Audio:1000});
  await assert.rejects(q("select ibx_sale_commission_config($1,1,1000,'{}'::jsonb)",[staff]),/STALE/);
  const rules = await q("select to_jsonb(r) from ibx_aff_rules r");
  assert.equal(rules.preproduction,true);
  assert.equal(rules.enabled,false);
  assert.equal(rules.version,1);
  const started=rules.preprod_started_at;
  await db.query(fs.readFileSync("prisma/sql/209_platform_sales_commissions.sql","utf8"));
  assert.equal(await q("select preprod_started_at::text from ibx_aff_rules"), await q("select ($1::timestamptz)::text",[started]));
  await assert.rejects(db.query("update ibx_aff_rules set preproduction=false"));
  Object.assign(rules, {
    terms: "Conditions de test sans portée réelle",
    enabled: true,
    delay_days: 0,
    categories:["Audio"],
    share:40,
    window_days:30,
  });
  await assert.rejects(call(seller, "rules", rules));
  await call(staff, "rules", rules);
  assert.equal(await q("select count(*)::int from ibx_aff_members"),0);
  assert.equal(await q("select share::int from ibx_aff_rules"),40);
  assert.equal(await q("select window_days from ibx_aff_rules"),30);
  await assert.rejects(
    call(affiliate, "apply", { accepted: false, version: 2 }),
  );
  await db.query("begin");
  try {
    const auto = await user();
    await db.query(
      "update ibx_aff_rules set auto_accept=true;update ibx_preview_flags set pushes=true",
    );
    const device = await q(
      "insert into push_tokens(user_id,token) values($1,'local-only') returning id",
      [auto],
    );
    await db.query(
      "insert into smart_testers(buyer,device,alias,automatic) values($1,$2,'Essai',true)",
      [auto, device],
    );
    await call(auto, "apply", { accepted: true, version: 2 });
    assert.equal(
      await q("select state from ibx_aff_members where uid=$1", [auto]),
      "active",
    );
    assert.equal(
      await q("select kind from smart_service_events where buyer=$1", [auto]),
      "approval",
    );
    await db.query("update products set price=price-10 where id=$1", [product]);
    assert.equal(
      await q("select kind from smart_changes where product=$1", [product]),
      "price",
    );
    await db.query("update products set stock=0 where id=$1", [product]);
    await db.query("update products set stock=3 where id=$1", [product]);
    assert.equal(
      await q("select kind from smart_changes where product=$1", [product]),
      "stock",
    );
    const version = await q(
      "insert into smart_versions(action,rules) values('live',$1) returning id",
      [{ daily: 2, gap: 180, repeats: 5, weekly: 10 }],
    );
    const take = () =>
      q("select smart_reserve_notice($1,'item','price',$2)", [auto, version]);
    assert.equal(await take(), false);
    await q("select smart_choice($1,true,true,false)", [auto]);
    assert.equal(await take(), true);
    assert.equal(await take(), false);
    console.log(
      "OK admission auto, file limitée, baisse, retour en stock, consentement et répétition",
    );
  } finally {
    await db.query("rollback");
  }
  await call(affiliate, "apply", { accepted: true, version: 2 });
  await assert.rejects(call(affiliate, "link", { product }));
  const review = (state) =>
    call(staff, "review", {
      uid: affiliate,
      state,
      reason: "Vérification locale",
    });
  await review("active");
  const { link } = await call(affiliate, "save", { product });
  assert.equal((await call(affiliate, "link", { product })).link, link);
  await call(affiliate, "remove", { product });
  assert.equal(await q("select saved from ibx_aff_links"), false);
  const params = { link, product, visitor: randomUUID() };
  const { receipt } = await call(null, "click", params);
  assert.equal((await call(null, "click", params)).receipt, receipt);
  await assert.rejects(
    call(buyer, "claim", { ...params, receipt: randomUUID() }),
  );
  await call(affiliate, "claim", { ...params, receipt });
  assert.equal(await q("select buyer from ibx_aff_clicks"), null);
  await call(buyer, "claim", { ...params, receipt });
  await assert.rejects(call(other, "claim", { ...params, receipt }));
  await review("suspended");
  await assert.rejects(call(affiliate, "save", { product }));
  await review("active");
  assert.equal(
    await q(
      "select has_table_privilege('authenticated','ibx_aff_preprod_results','SELECT')",
    ),
    false,
  );
  assert.equal(
    await q(
      "select has_function_privilege('authenticated','ibx_aff_action(uuid,text,jsonb)','EXECUTE')",
    ),
    false,
  );
  console.log(
    "OK droits, affiliation, liens, rejeu, usurpation, auto-affiliation, suspension",
  );
  await db.query(
    "insert into trust_release_rules(protection_min,seller_min,driver_min,approved_by,reviewed_by,enabled) values(300,1440,300,$1,$2,true)",
    [staff, other],
  );
  const account = (uid) =>
    q(
      "select wallet_account((wallet_for_user($1,'customer','XOF')).id,'available','XOF')",
      [uid],
    );
  const ext = await q(
    "select wallet_account((wallet_for_user(null,'platform','XOF')).id,'external','XOF')",
  );
  const balance = async (uid) =>
    q("select wallet_account_balance($1)::int", [await account(uid)]);
  await q(
    "select (ledger_post('aff-test','deposit',300000,'XOF','Test isolé',$1)).id",
    [
      JSON.stringify([
        { account_id: ext, direction: "debit", amount: 300000 },
        {
          account_id: await account(buyer),
          direction: "credit",
          amount: 300000,
        },
      ]),
    ],
  );
  async function buy(rate) {
    const o = await q(
      "insert into orders(user_id,total_amount,currency,payment_method) values($1,20100,'XOF','wallet') returning id",
      [buyer],
    );
    const item = await q(
      "insert into order_items(order_id,seller_id,product_id,product_name,quantity,unit_price,total_price,currency) values($1,$2,$3,'Casque',1,20000,20000,'XOF') returning id",
      [o, shop, product],
    );
    const delivery = await q(
      "insert into delivery_orders(order_id,seller_id,buyer_id,mode,status,pickup_address,pickup_city,dropoff_address,dropoff_city,product_amount,delivery_fee,platform_fee,seller_amount,driver_amount,parcel_weight_kg,parcel_volume_litres) values($1,$2,$3,'ibxpress_driver','waiting_for_driver','Point A','Lomé','Point B','Lomé',20000,100,10,20000,90,2,8) returning id",
      [o, shop, buyer],
    );
    const original=await q("select trust_purchase($1,$2,20100,$3)", [buyer, o, rate]);
    assert.equal(await q("select trust_purchase($1,$2,20100,$3)", [buyer, o, rate]),original);
    return { o, item, delivery };
  }
  const { item, delivery } = await buy(0);
  const result = () =>
    q("select to_jsonb(r) from ibx_aff_preprod_results r where item=$1", [item]);
  assert.equal((await result()).amount, 800);
  assert.equal((await result()).fee,2000);
  assert.equal((await result()).actual_fee,2000);
  assert.equal(await q("select fee::int from ibx_sale_commission_lines where item=$1",[item]),2000);
  assert.equal(await q("select rate_bps from ibx_sale_commission_lines where item=$1",[item]),1000);
  await configure(1000,{phones:500,Audio:500});
  assert.equal(await q("select count(*)::int from ibx_aff_sales"),0);
  await assert.rejects(q("select ibx_aff_settle($1,$2,$3)",[staff,item,800]),/PREPRODUCTION_NO_REAL_PAYOUT/);
  assert.equal(await q("select has_function_privilege('service_role','ibx_aff_settle(uuid,uuid,bigint)','EXECUTE')"),false);
  assert.equal(await q("select has_table_privilege('authenticated','ibx_aff_preprod_sales','SELECT')"),false);
  assert.equal((await result()).state, "pending");
  const settle = (c, actor = staff, n = 800) =>
    q("select ibx_aff_preprod_confirm($1,$2,$3)", [actor, item, n], c);
  await assert.rejects(settle(db), /NOT_READY/);
  const second=await buy(0);
  assert.equal(await q("select count(*)::int from ibx_aff_preprod_sales"),2);
  assert.equal(await q("select count(*)::int from ibx_aff_sales"),0);
  assert.equal(await q("select amount::int from ibx_aff_preprod_results where item=$1",[second.item]),400);
  assert.equal(await q("select fee::int from ibx_sale_commission_lines where item=$1",[second.item]),1000);
  await configure(1000,{phones:500,Audio:0});
  await assert.rejects(call(affiliate,"link",{product}));
  const zero=await buy(50);
  assert.equal(await q("select fee::int from ibx_sale_commission_lines where item=$1",[zero.item]),0);
  assert.equal(await q("select count(*)::int from ibx_aff_preprod_sales where item=$1",[zero.item]),0);
  await configure(1000,{phones:500,Audio:1000});
  const cancelled = await buy(6);
  const unchanged=await policy();
  await db.query(fs.readFileSync("prisma/sql/209_platform_sales_commissions.sql","utf8"));
  assert.deepEqual(await policy(),unchanged);
  await assert.rejects(db.query("update ibx_sale_commission_lines set fee=0 where item=$1",[item]));
  assert.equal(
    await q("select amount::int from ibx_aff_preprod_results where item=$1", [
      cancelled.item,
    ]),
    800,
  );
  await db.query("update orders set status='cancelled' where id=$1", [
    cancelled.o,
  ]);
  assert.equal(
    await q("select state from ibx_aff_preprod_results where item=$1", [
      cancelled.item,
    ]),
    "cancelled",
  );
  const sellerTwo=await user();
  const shopTwo=await q("insert into seller_profiles(user_id,shop_name,application_status) values($1,'Second atelier','approved') returning id",[sellerTwo]);
  const productTwo=await q("insert into products(seller_id,name,price,category,stock,is_active,image_url,currency) values($1,'Autre article',20000,'phones',20,true,'https://example.invalid/item.webp','XOF') returning id",[shopTwo]);
  await db.query("insert into seller_promos(seller_id,promo_type,label,code,discount) values($1,'coupon','Remise atelier','SALE-COMMISSION10',10)",[shop]);
  const mixed=await q("insert into orders(user_id,total_amount,currency,payment_method,discount_amount,promo_code) values($1,38200,'XOF','wallet',2000,'SALE-COMMISSION10') returning id",[buyer]);
  const insertLine=(sellerId,p)=>q("insert into order_items(order_id,seller_id,product_id,product_name,quantity,unit_price,total_price,currency) values($1,$2,$3,'Article',1,20000,20000,'XOF') returning id",[mixed,sellerId,p]);
  const itemA=await insertLine(shop,product),itemB=await insertLine(shopTwo,productTwo);
  for(const sellerId of [shop,shopTwo])await q("insert into delivery_orders(order_id,seller_id,buyer_id,mode,status,pickup_address,pickup_city,dropoff_address,dropoff_city,product_amount,delivery_fee,platform_fee,seller_amount,driver_amount,parcel_weight_kg,parcel_volume_litres) values($1,$2,$3,'ibxpress_driver','waiting_for_driver','Point A','Lomé','Point B','Lomé',20000,100,10,20000,90,2,8) returning id",[mixed,sellerId,buyer]);
  await q("select trust_purchase($1,$2,38200,50)",[buyer,mixed]);
  const snapshots=(await db.query("select item,discount::int,gross::int,fee::int,rate_bps from ibx_sale_commission_lines where order_id=$1",[mixed])).rows;
  assert.deepEqual(snapshots.find(x=>x.item===itemA),{item:itemA,discount:2000,gross:18000,fee:1800,rate_bps:1000});
  assert.deepEqual(snapshots.find(x=>x.item===itemB),{item:itemB,discount:0,gross:20000,fee:1000,rate_bps:500});
  assert.equal(await q("select amount::int from ibx_aff_preprod_results where item=$1",[itemA]),720);
  assert.equal(await q("select count(*)::int from ibx_aff_preprod_sales where item=$1",[itemB]),0);
  assert.equal(await q("select sum(net)::int from trust_lines where order_id=$1",[mixed]),35200);
  console.log("OK panier mixte, deux commerçants, remise ciblée, livraison hors commission, article sans référence non rémunéré");
  await call(staff, "rules", { ...rules, version: 2, share: 25 });
  assert.equal((await result()).amount, 800);
  assert.equal(await q("select rate::int from ibx_aff_preprod_sales where item=$1",[item]),10);
  const newRules=await q("select to_jsonb(r) from ibx_aff_rules r");
  await call(staff,"rules",{...newRules,ceiling:300,excluded:[product]});
  await assert.rejects(call(affiliate,"link",{product}));
  const excludedSale=await buy(0);
  assert.equal(await q("select count(*)::int from ibx_aff_preprod_sales where item=$1",[excludedSale.item]),0);
  const current=await q("select to_jsonb(r) from ibx_aff_rules r");
  await call(staff,"rules",{...current,enabled:false,excluded:[]});
  await assert.rejects(call(affiliate,"link",{product}));
  const closed=await buy(0);
  assert.equal(await q("select count(*)::int from ibx_aff_preprod_sales where item=$1",[closed.item]),0);
  const paused=await q("select to_jsonb(r) from ibx_aff_rules r");
  await call(staff,"rules",{...paused,enabled:true});
  const capped=await buy(0);
  assert.equal(await q("select amount::int from ibx_aff_preprod_results where item=$1",[capped.item]),300);
  await db.query(
    "update delivery_orders set status='delivered',delivered_at=now() where id=$1",
    [delivery],
  );
  await db.query(
    "update trust_lines set protected_until=now()-interval '1 minute',due_at=now()-interval '1 minute' where mission=$1",
    [delivery],
  );
  await q(
    "select trust_move_line(item_id,null,null) from trust_lines where mission=$1",
    [delivery],
  );
  assert.equal((await result()).state, "approved");
  await assert.rejects(settle(db, seller));
  await assert.rejects(settle(db, staff, 999));
  const [a, b] = await Promise.all([connect(), connect()]);
  try {
    const ids = await Promise.all([settle(a), settle(b)]);
    assert.equal(ids[0], ids[1]);
    assert.equal(await balance(affiliate), 0);
    assert.equal(await q("select ibx_aff_preprod_balance($1)::int",[affiliate]),800);
    assert.equal(
      await q(
        "select count(*)::int from ledger_transactions where idempotency_key like 'IBX-AFF-%'",
      ),
      0,
    );
    assert.equal((await result()).state, "credited");
    assert.equal(await q("select count(*)::int from ibx_aff_audit where action='preprod_confirm'"),1);
    const perf = await q("select ibx_aff_preprod_rollup($1,now()-interval '1 day')", [
      affiliate,
    ]);
    assert.equal(perf.lines[link].earnings, 800);
    assert.equal(perf.net, null);
    assert.equal(
      await q(
        "select count(*)::int from (select transaction_id from ledger_entries group by 1 having sum(case when direction='credit' then amount else -amount end)<>0) q",
      ),
      0,
    );
  } finally {
    await a.end();
    await b.end();
  }
  assert.equal(
    (await q("select ibx_aff_preprod_metrics($1,now()-interval '1 day')", [affiliate]))
      .credited,
    800,
  );
  await db.query("update orders set status='cancelled' where id=(select order_id from ibx_aff_preprod_sales where item=$1)",[item]);
  assert.equal((await result()).state,"cancelled");
  assert.equal(await q("select ibx_aff_preprod_balance($1)::int",[affiliate]),0);
  assert.equal(await q("select confirmed_amount::int from ibx_aff_preprod_sales where item=$1",[item]),800);
  assert.equal(await balance(affiliate),0);
  assert.equal(await q("select count(*)::int from ibx_aff_sales"),0);
  console.log(
    "OK politique commerciale: taux 10/5/0%, part 40%, référence plafonnée, exclusion, fermeture/réouverture, plafond, non-rétroactivité, double validation concurrente et annulation ; aucune écriture d’affiliation au grand livre",
  );
}
