import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
export async function verifyBenefits(db, connect) {
  const q = async (sql, args = [], c = db) =>
    Object.values((await c.query(sql, args)).rows[0])[0];
  const user = () =>
    q("insert into auth.users(email) values($1) returning id", [
      randomUUID() + "@example.invalid",
    ]);
  const u = await user(),
    v = await user(),
    s = await user();
  const shop = await q(
    "insert into seller_profiles(user_id,shop_name,application_status) values($1,'Test','approved') returning id",
    [s],
  );
  const p = await q(
    "insert into products(seller_id,name,price,category,stock,is_active,image_url,currency) values($1,'Sac',20000,'Style',55,true,'https://example.invalid/sac.webp','XOF') returning id",
    [shop],
  );
  const coupon = async (code, visibility) =>
    q(
      "insert into seller_promos(seller_id,label,promo_type,discount,code,visibility,phase,max_uses,targets,benefit_actor) values($1,'Test','coupon',10,$2,$3,'published',1,array[$4::uuid],$5) returning id",
      [shop, code, visibility, u, s],
    );
  const id = await coupon("TEST2026", "public");
  await coupon("PRIVE2026", "private");
  await coupon("CIBLE2026", "targeted");
  const tickets = async (buyer) =>
    (
      await db.query(
        "select ticket->>'code' as code from ibx_tickets($1) where ticket->>'available'='true'",
        [buyer],
      )
    ).rows.map((x) => x.code);
  assert.deepEqual((await tickets(u)).sort(), ["CIBLE2026", "TEST2026"]);
  assert.deepEqual(await tickets(v), ["TEST2026"]);
  assert.equal(Number(await q("select ibx_ticket_count($1)", [u])), 2);
  await db.query("update seller_profiles set is_banned=true where id=$1", [
    shop,
  ]);
  assert.equal(Number(await q("select ibx_ticket_count($1)", [u])), 0);
  await assert.rejects(coupon("REJET2026", "public"), /SHOP_INACTIVE/);
  await db.query("update seller_profiles set is_banned=false where id=$1", [
    shop,
  ]);
  await assert.rejects(coupon("test2026", "public"), /DUPLICATE/);
  await assert.rejects(
    db.query("update seller_promos set cap=100 where id=$1", [id]),
    /PREVIEW/,
  );
  await assert.rejects(q("select ibx_daily($1)", [u]));
  const clients = await Promise.all([connect(), connect()]);
  try {
    const pair = (sql, args) =>
      Promise.all(clients.map((c) => q(sql, args, c)));
    await pair("select ibx_collect_ticket($1,$2)", [u, id]);
    assert.equal(
      await q("select count(*)::int from ibx_collect where buyer=$1", [u]),
      1,
    );
    await assert.rejects(
      db.query("update seller_promos set discount=50 where id=$1", [id]),
      /COMMITTED/,
    );
    const buy = (who, code, c, qty = 1) =>
      q(
        "select order_id from create_order($1,$2::jsonb,null,'wallet',null,'XOF',$3)",
        [
          who,
          JSON.stringify([
            { productId: p, quantity: qty, price: 1, discount: 99 },
          ]),
          code,
        ],
        c,
      );
    await assert.rejects(buy(v, "CIBLE2026", db), /CODE_PROMO/);
    await assert.rejects(buy(v, "TEST2026", db, -1));
    await db.query("update products set price=20001 where id=$1", [p]);
    await assert.rejects(buy(u, "TEST2026", db), /CODE_PROMO/);
    await db.query("update products set price=20000 where id=$1", [p]);
    const r = await Promise.allSettled(
      clients.map((c) => buy(u, "TEST2026", c)),
    );
    assert.equal(
      r.filter((x) => x.status === "fulfilled").length,
      1,
      JSON.stringify(r),
    );
    const order = r.find((x) => x.status === "fulfilled").value;
    assert.equal(
      Number(await q("select total_amount from orders where id=$1", [order])),
      18000,
    );
    assert.equal(await q("select stock from products where id=$1", [p]), 54);
    assert.equal((await tickets(v)).length, 0);
    await db.query(
      "update orders set status='cancelled',payment_status='unpaid' where id=$1",
      [order],
    );
    assert.deepEqual(await tickets(v), ["TEST2026"]);
    assert.equal(
      await q(
        "select count(*)::int from ibx_benefit_events where action='coupon_return'",
      ),
      1,
    );
    console.log("OK quota restauré après annulation définitive, reçu archivé");
    console.log(
      "OK privé, ciblage, immutabilité, remise réelle, prix client ignoré, collecte et quota concurrents",
    );
    await db.query(
      "update ibx_coin_authority set approved=true,unit=1000,week=array_fill(1200,array[7]),maximum=1500,expiry=30,budget=5000,per_order=1200,platform_percent=50,issued_limit=1200",
    );
    await pair("select ibx_daily($1)", [u]);
    assert.equal(Number(await q("select ibx_coin_balance($1)", [u])), 1200);
    await assert.rejects(q("select ibx_daily($1)", [v]));
    const offer = await q(
      "insert into ibx_coin_offers(seller_id,label,product_ids,discount,cap,budget,max_uses,start_on,end_date,is_active,phase) values($1,'Test',array[$2::uuid],10,2500,2000,1,current_date,current_date+7,true,'published') returning id",
      [shop, p],
    );
    await db.query("begin");
    try {
      for (const fn of [
        "ibx_cycle(uuid)",
        "ibx_daily(uuid)",
        "ibx_coin_balance(uuid)",
      ]) {
        const src = await q("select pg_get_functiondef($1::regprocedure)", [
          fn,
        ]);
        await db.query(
          src.replaceAll("now()", "current_setting('lab.fixed')::timestamptz"),
        );
      }
      await db.query(
        "update ibx_coin_authority set week=array[3,6,9,12,15,18,21],issued_limit=5000,zone='Africa/Lome'",
      );
      const b = await user();
      let balance = 0;
      for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 8, 11]) {
        await db.query("select set_config('lab.fixed',$1,true)", [
          new Date(Date.UTC(2026, 11, 20 + i, 12)).toISOString(),
        ]);
        const day = i === 11 ? 1 : (i % 7) + 1;
        const x = await q("select ibx_claim_cycle($1)", [b]);
        balance += day * 3;
        assert.equal(x.balance, balance);
        assert.equal(x.earned, day * 3);
        assert.equal(x.streak, day);
        assert.deepEqual(await q("select ibx_claim_cycle($1)", [b]), x);
      }
      assert.ok((await q("select ibx_coin_summary()")).participants >= 2);
      console.log(
        "OK dimanche, sept jours, nouveau cycle, interruption, solde, rejeu",
      );
    } finally {
      await db.query("rollback");
    }
    await db.query("begin");
    try {
      await db.query(
        "update ibx_preview_flags set checkout=true;update ibx_coin_authority set platform_percent=0",
      );
      for (const [code, fixed, cap, amount] of [
        ["FIX2026", 750, null, 19250],
        ["CAP2026", null, 300, 19700],
      ]) {
        const cid = await coupon(code, "public");
        await db.query("update seller_promos set fixed=$2,cap=$3 where id=$1", [
          cid,
          fixed,
          cap,
        ]);
        const order = await buy(u, code, db);
        assert.equal(
          Number(
            await q("select total_amount from orders where id=$1", [order]),
          ),
          amount,
        );
      }
      const code = await q("select ibx_coin_voucher($1,$2,1200,1200)", [u, p]);
      const sale = await buy(u, code, db);
      assert.equal(
        Number(await q("select total_amount from orders where id=$1", [sale])),
        18800,
      );
      assert.equal(Number(await q("select ibx_coin_balance($1)", [u])), 0);
      await db.query(
        "update orders set status='cancelled',payment_status='unpaid' where id=$1",
        [sale],
      );
      assert.equal(Number(await q("select ibx_coin_balance($1)", [u])), 1200);
      console.log("OK fixe, plafond, Coins 20 000 -> 18 800, restitution 1200");
    } finally {
      await db.query("rollback");
    }
    const o = await buy(u, null, db);
    const item = await q("select id from order_items where order_id=$1", [o]);
    const reserve = "select ibx_coin_reserve($1,$2,$3)";
    await assert.rejects(q(reserve, [v, item, offer]));
    await pair(reserve, [u, item, offer]);
    assert.equal(Number(await q("select ibx_coin_balance($1)", [u])), 0);
    assert.equal(
      Number(await q("select spent from ibx_coin_offers where id=$1", [offer])),
      600,
    );
    await db.query("update orders set status='cancelled' where id=$1", [o]);
    await pair("select ibx_coin_reconcile($1)", [item]);
    assert.equal(Number(await q("select ibx_coin_balance($1)", [u])), 1200);
    assert.equal(
      Number(await q("select spent from ibx_coin_offers where id=$1", [offer])),
      0,
    );
    assert.equal(
      await q(
        "select has_function_privilege('service_role','ibx_coin_reserve(uuid,uuid,uuid)','execute')",
      ),
      false,
    );
    console.log(
      "OK paramètres isolés, récolte unique, plafond, réservation concurrente, restitution et solde",
    );
  } finally {
    for (const c of clients) await c.end();
  }
}
