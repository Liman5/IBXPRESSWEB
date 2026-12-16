// Exécuter à la racine, sans connexion à Supabase.
// npm install --prefix dist/livraison-tools --ignore-scripts @electric-sql/pglite
// node scripts/test-delivery-network.mjs
// Schéma minimal en mémoire. Les fonctions d’acceptation et de vérification sont
// lues dans les migrations historiques, les fonctions externes sont simulées.
import {createRequire} from "node:module";
const {PGlite}=createRequire(new URL("../dist/livraison-tools/package.json",import.meta.url))("@electric-sql/pglite");
import fs from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const id = (i) => "'00000000-0000-4000-a000-" + String(i).padStart(12, "0") + "'";
const [m, s, d, u, b] = [1, 2, 3, 4, 5].map(id);
const sql = async (query) => (await db.query(query)).rows;
try {
  await db.exec(
    `create role anon;create role authenticated;create role service_role;
create table profiles(id uuid,avatar_url text);create table seller_profiles(id uuid primary key,user_id uuid,shop_name text);
create table delivery_drivers(id uuid primary key,user_id uuid,full_name text,is_available boolean,level int,rating_avg numeric,rating_count int,city text,country_code text,status text,location_unavailable_at timestamptz,verification_level int,active_deliveries int);
create table driver_levels(level int,is_active boolean,required_verification_level int,max_active_deliveries int,max_parcel_value numeric,max_weight_kg numeric,can_handle_fragile boolean,allowed_zones text[]);
create table delivery_zones(id uuid,zone_code text);
create table driver_vehicles(driver_id uuid,is_active boolean,vehicle_type text,capacity_weight_kg numeric);
create table seller_pickup_points(seller_id uuid,is_active boolean,country_code text,city text);
create table delivery_orders(id uuid primary key,seller_id uuid,driver_id uuid,order_id uuid,status text,mode text,country_code text,zone_id uuid,dropoff_country_code text,pickup_city text,dropoff_city text,parcel_value numeric,parcel_weight_kg numeric,parcel_is_fragile boolean,delivered_at timestamptz,assigned_at timestamptz);
create table delivery_events(delivery_id uuid,order_id uuid,event_type text,actor_type text,actor_id uuid,status_from text,status_to text,source text,metadata jsonb);
create table delivery_locations(delivery_id uuid,driver_id uuid,lat numeric,lng numeric,accuracy_m numeric,recorded_at timestamptz);
create table delivery_codes(id uuid default gen_random_uuid(),delivery_id uuid,purpose text,code_hash text,code_cipher text,max_attempts int,attempts int default 0,issue_count int default 1,consumed_at timestamptz,expires_at timestamptz,issued_by uuid,issued_at timestamptz default now(),unique(delivery_id,purpose));
create table delivery_offers(driver_id uuid,delivery_id uuid,status text);
create table delivery_payouts(driver_id uuid,amount numeric,currency text,status text,created_at timestamptz);
create function delivery_driver_retake_blocked_until(uuid,uuid) returns timestamptz language sql as $$select null::timestamptz$$;
create function delivery_last_location(p_delivery_id uuid) returns table(lat numeric,lng numeric,accuracy_m numeric,recorded_at timestamptz) language sql as $$select null::numeric,null::numeric,null::numeric,null::timestamptz$$;
` +
      [
        "delivery_decline_mission",
        "delivery_record_location",
        "delivery_declare_location_unavailable",
      ]
        .map((n) => "create function " + n + "() returns int language sql as $$select 1$$;")
        .join(""),
  );
  await db.exec(
    "create domain delivery_status_enum as text; alter table driver_levels add id uuid default gen_random_uuid(); alter table delivery_orders add driver_amount numeric default 100, add picked_up_at timestamptz;alter table delivery_codes add consumed_by uuid;alter table delivery_offers add offered_at timestamptz,add responded_at timestamptz,add payout_amount numeric,add unique(delivery_id,driver_id);create function delivery_refresh_driver_load(uuid) returns void language sql as 'select null::void';",
  );
  for (const [file, fn] of [
    ["49_driver_retake_cooldown", "delivery_accept_mission"],
    ["18_delivery_codes_proofs", "delivery_verify_code"],
  ]) {
    const source = fs.readFileSync("prisma/sql/" + file + ".sql", "utf8");
    const start = source.indexOf("CREATE OR REPLACE FUNCTION public." + fn);
    await db.exec(source.slice(start, source.indexOf("$" + "$;", start) + 3));
  }
  await db.exec(fs.readFileSync("prisma/sql/156_delivery_network.sql", "utf8"));
  await db.exec(
    "alter table delivery_orders add buyer_id uuid,add pickup_lat numeric,add pickup_lng numeric,add dropoff_lat numeric,add dropoff_lng numeric;",
  );
  console.log("migration ok");
  await db.exec(`insert into seller_profiles values(${s},${s});
insert into delivery_drivers select x, ${u}, 'Test',true,3,null,0,'Lomé','TG','approved',null,3,0 from unnest(array[${d}::uuid,${b}::uuid]) x;
insert into driver_levels values(3,true,2,2,500,30,true,null);
insert into driver_vehicles select id,true,'moto',10 from delivery_drivers;
insert into seller_pickup_points values(${s},true,'TG','Lomé');
insert into delivery_orders values(${m},${s},null,${m},'waiting_for_driver','ibxpress_driver','TG',null,'TG','Lomé','Lomé',200,2,false,null,null);
insert into delivery_connections values(${s},${d},'favorite');`);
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
