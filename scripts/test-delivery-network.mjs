// Exécuter à la racine, sans connexion à Supabase.
// npm install --prefix dist/livraison-tools --ignore-scripts @electric-sql/pglite
// node scripts/test-delivery-network.mjs
// Schéma minimal en mémoire. Les fonctions d’acceptation et de vérification sont
// lues dans les migrations historiques, les fonctions externes sont simulées.
import {createRequire} from "node:module";
const {PGlite}=createRequire(new URL("../dist/livraison-tools/package.json",import.meta.url))("@electric-sql/pglite");
import {setup} from "./delivery-fixture.mjs";
import assert from "node:assert/strict";
const db = new PGlite();
const id = (i) => "'00000000-0000-4000-a000-" + String(i).padStart(12, "0") + "'";
const [m, s, d, u, b] = [1, 2, 3, 4, 5].map(id);
const sql = async (query) => (await db.query(query)).rows;
try {
  await setup(db,[m,s,d,u,b]);
  const pool = () => sql("select * from delivery_candidates()");
  assert.equal((await pool()).length, 2);
  assert.equal((await sql("select * from delivery_directory(" + s + ")")).length, 2);
  await sql("update delivery_orders set parcel_weight_kg=11");
  assert.equal((await pool()).length, 0);
  await sql("update delivery_orders set parcel_weight_kg=2,dropoff_city='Kara'");
  assert.equal((await pool()).length, 0);
  await sql("insert into delivery_coverage values(" + d + ",array['Lomé','Kara'],true)");
  assert.equal((await pool()).length, 1);
  await sql("update delivery_orders set dropoff_city='Lomé'");
  const target = (a) => sql("select delivery_target(" + [s, m, d].join(",") + ",'" + a + "')");
  await target("offer");
  assert.equal((await pool()).length, 1);
  const accept = (x) => sql("select * from delivery_accept_mission(" + m + "," + x + ")");
  await assert.rejects(accept(b));
  await sql("update delivery_direct set expires_at=now()-interval '1 minute'");
  assert.equal((await pool()).length, 0);
  await target("offer");
  await sql("insert into delivery_offers values(" + d + "," + m + ",'declined')");
  assert.equal((await pool()).length, 0);
  await target("publish");
  assert.equal((await pool()).length, 2);
  await target("offer");
  await target("cancel");
  assert.equal((await pool()).length, 0);
  await target("offer");
  await accept(d);
  await assert.rejects(accept(b));
  assert.equal((await pool()).length, 0);
  console.log(
    "pool, coverage, vehicle, exclusive target, refusal, expiry, cancel, republish, assignment ok",
  );
  const issue = async (n) =>
    (
      await sql(
        "select * from delivery_issue_pickup(" +
          [m, d, u, n ?? "null"].join(",") +
          ",'hash" +
          n +
          "','cipher',5)",
      )
    )[0];
  await assert.rejects(issue(null));
  await sql(
    "update delivery_orders set status='driver_en_route_to_pickup',assigned_at=now(),pickup_lat=6.1,pickup_lng=1.2",
  );
  await sql("insert into delivery_locations values(" + m + "," + d + ",6.1001,1.2,15,now())");
  assert.equal((await sql("select delivery_approach(" + m + "," + d + ") a"))[0].a.leg, "pickup");
  assert.equal((await sql("select delivery_approach(" + m + "," + d + ") a"))[0].a, null);
  console.log("proximity deduplication ok");
  await sql("update delivery_orders set status='driver_arrived_pickup'");
  const one = await issue(null);
  assert.equal(one.issue_count, 1);
  assert.equal(+one.expires_at - +one.issued_at, 1800000);
  assert.equal((await issue(null)).issue_count, 1);
  for (let i = 1; i < 5; i++) {
    assert.equal((await issue(i)).issue_count, i + 1);
    assert.equal((await issue(i)).issue_count, i + 1);
  }
  await assert.rejects(issue(5));
  assert.equal(
    (await sql("select * from delivery_events where event_type='PICKUP_CODE_ISSUED'")).length,
    5,
  );
  const verify = async (hash) =>
    (
      await sql(
        "select * from delivery_verify_code(" +
          m +
          ",'pickup','" +
          hash +
          "','driver_arrived_pickup','picked_up','PACKAGE_PICKED_UP')",
      )
    )[0];
  assert.equal((await verify("hashnull")).ok, false);
  assert.equal((await verify("hash4")).ok, true);
  assert.equal((await verify("hash4")).ok, false);
  await assert.rejects(issue(null));
  await sql("update delivery_orders set status='delivered',delivered_at=now()");
  assert.equal((await sql("select delivery_activity(" + d + ") a"))[0].a.total, 1);
  console.log("issuance, TTL, retry, cap, consumption, activity ok");
} catch (e) {
  console.error(e.message, e.position, e.where);
  process.exitCode = 1;
} finally {
  await db.close();
}
