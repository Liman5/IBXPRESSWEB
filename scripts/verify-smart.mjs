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
    await q("select count(*)::int from smart_events where buyer=$1", [u]),
    0,
  );
  await q("select smart_save($1,'draft',0,'{}')", [u]);
  await assert.rejects(q("select smart_save($1,'live',0,'{}')", [u]), /STALE/);
  console.log(
    "OK Smart · consentement, anti-rejeu, purge, droits, agrégats, conflit de version",
  );
}
