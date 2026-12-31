import assert from "node:assert/strict";
export async function verifySmart(db) {
  const q = async (s, x = []) =>
    Object.values((await db.query(s, x)).rows[0])[0];
  const notifications = await q(
    "select smart_notifications(now()-interval '1 day',now())",
  );
  assert.equal(notifications.generated, 0);
  const u = await q(
    "insert into auth.users(email) values('smart@example.invalid') returning id",
  );
  const p = await q("select id from products limit 1");
  const events = JSON.stringify([
    { product: p, kind: "impression", place: "home" },
  ]);
  const batch = () => q("select smart_ingest($1,$2)", [u, events]);
  assert.equal(await batch(), 0);
  await q("select smart_choice($1,true,false,false)", [u]);
  assert.equal(await batch(), 1);
  assert.equal(await batch(), 0);
  await q("select smart_maintain()");
  const r = await q("select smart_resources()");
  assert.equal(r.refresh.failure, null);
  assert.ok(r.refresh.duration_ms >= 0);
  console.log(
    "Actualisation concurrente en ms",
    r.refresh.duration_ms,
    "produits",
    await q("select count(*) from smart_pool"),
  );
  await q("select smart_maintain()");
  assert.equal(
    (await q("select smart_resources()")).refresh.finished,
    r.refresh.finished,
  );
  assert.ok(await q("select count(*)::int from smart_find(array['sac'])"));
  await q("select smart_ingest($1,$2)", [
    u,
    JSON.stringify([{ kind: "favorite", product: p, place: "home" }]),
  ]);
  assert.equal(
    await q("select count(*)::int from smart_interest where buyer=$1", [u]),
    1,
  );
  await db.query(
    "update smart_events set at=at-interval '32 days' where kind='favorite'",
  );
  await q("select smart_maintain()");
  assert.equal(
    await q("select count(*)::int from smart_events where kind='favorite'"),
    0,
  );
  assert.equal(
    await q("select count(*)::int from smart_interest where buyer=$1", [u]),
    1,
  );
  const a = await q(
    "select smart_report(now()-interval '1 day',now()+interval '1 second')",
  );
  assert.equal(a.find((x) => x.axis === "total").impressions, 1);
  assert.equal(
    await q(
      "select has_function_privilege('authenticated','smart_ingest(uuid,jsonb)','execute')",
    ),
    false,
  );
  await q("select smart_choice($1,false,false,true)", [u]);
  assert.equal(
    await q("select count(*)::int from smart_interest where buyer=$1", [u]),
    0,
  );
  assert.equal(
    await q("select count(*)::int from smart_events where buyer=$1", [u]),
    0,
  );
  if (process.argv.includes("--pool-cost")) {
    await db.query("begin");
    await db.query("set local statement_timeout='180s'");
    try {
      await db.query(
        "insert into products(seller_id,name,price,category,stock,is_active,image_url,currency) select seller_id,'Article '||n,2000+n,'Accessoires',4,true,image_url,'XOF' from (select * from products limit 1)t cross join generate_series(1,10000)n",
      );
      await db.query(
        "analyze products;analyze seller_profiles;analyze smart_events",
      );
      for (let i = 0; i < 2; i++) {
        await db.query("update smart_refresh set finished=null");
        await q("select smart_maintain()");
        const sample = await q("select smart_resources()");
        assert.equal(sample.refresh.failure, null);
        console.log(
          "smart_pool",
          await q("select count(*) from smart_pool"),
          sample.refresh.duration_ms,
          sample.sizes.smart_pool,
        );
      }
    } finally {
      await db.query("rollback");
    }
  }
  await q("select smart_save($1,'draft',0,'{}')", [u]);
  await assert.rejects(q("select smart_save($1,'live',0,'{}')", [u]), /STALE/);
  console.log(
    "OK Smart · consentement, anti-rejeu, purge, droits, agrégats, conflit de version",
  );
}
