// PostgreSQL en mémoire uniquement. Aucun prestataire ni compte réel.
import { setup } from "./delivery-fixture.mjs";
import { createRequire } from "node:module";
const { PGlite } = createRequire(new URL("../dist/livraison-tools/package.json", import.meta.url))(
  "@electric-sql/pglite",
);
import fs from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const id = (i) => "'00000000-0000-4000-a000-" + String(i).padStart(12, "0") + "'";
const [m, s, d, u, b] = [1, 2, 3, 4, 5].map(id);
const sql = async (query) => (await db.query(query)).rows;
try {
  await setup(db, [m, s, d, u, b]);
  await db.exec(`create schema auth;create function auth.uid() returns uuid language sql stable as $$select current_setting('request.uid')::uuid$$;
alter table delivery_orders add cancelled_at timestamptz,add updated_at timestamptz default now();
alter table profiles add primary key(id);
insert into profiles values(${u},'a'),(${b},'b');
update delivery_drivers set user_id=${b} where id=${b};`);
  const migration = fs.readFileSync("prisma/sql/158_delivery_dispatch.sql", "utf8");
  // Reproduire 42P13 puis vérifier le remplacement et les droits sans garder ce schéma.
  await db.exec(`begin;
    drop function public.delivery_candidates(uuid,uuid);
    create function public.delivery_candidates(p_driver uuid default null,p_id uuid default null)
    returns table(mission_id uuid,driver_id uuid,user_id uuid)
    language sql as $$select null::uuid,null::uuid,null::uuid where false$$;`);
  await db.exec(migration.replace(/^begin;/i, "").replace(/commit;\s*$/i, ""));
  assert.equal((await sql("select direct,shop_name,expires_at from delivery_candidates()")).length, 2);
  for (const role of ["anon", "authenticated", "service_role"]) {
    const [row] = await sql(`select has_function_privilege('${role}',
      'public.delivery_candidates(uuid,uuid)', 'execute') as allowed`);
    assert.equal(row.allowed, role === "service_role");
  }
  await db.exec("rollback");
  // Une vue dépendante ne doit pas bloquer la mise à niveau depuis la version 156.
  await db.exec("create view candidates_check as select * from public.delivery_candidates()");
  await db.exec(migration);
  assert.equal((await sql("select * from candidates_check")).length, 2);
  console.log("OK ancienne signature OUT, droits RPC et dépendance de la version 156");
  const events = () => sql("select * from delivery_signal order by user_id");
  assert.equal((await events()).length, 2);
  await sql("update delivery_drivers set is_available=false where id=" + b);
  await sql("update profiles set avatar_url=null where id=" + u);
  assert.equal((await sql("select * from delivery_candidates()")).length, 0);
  await sql("update profiles set avatar_url='a' where id=" + u);
  await sql("update delivery_drivers set is_available=true where id=" + b);
  await sql("delete from delivery_signal where user_id=" + b);
  await sql("select delivery_watch(" + b + ",array[" + m + "::uuid])");
  assert.equal((await events())[1].kind, "snapshot");
  await sql("select delivery_target(" + [s, m, d].join(",") + ",'offer')");
  assert.deepEqual(
    (await events()).map((r) => r.kind),
    ["direct", "remove"],
  );
  await sql("select * from delivery_accept_mission(" + m + "," + d + ")");
  assert.deepEqual(
    (await events()).map((r) => r.kind),
    ["active", "remove"],
  );
  await db.exec("set role authenticated;set request.uid=" + u);
  assert.equal((await events()).length, 1);
  await assert.rejects(sql("update delivery_signal set kind='offer'"), /permission denied/);
  await db.exec("reset role");
  await sql(
    "insert into delivery_orders(id,seller_id,order_id,status,mode,country_code,dropoff_country_code,pickup_city,dropoff_city,parcel_value,parcel_weight_kg,parcel_is_fragile) select " +
      id(90) +
      ",seller_id," +
      id(90) +
      ",'waiting_for_driver',mode,country_code,dropoff_country_code,pickup_city,dropoff_city,parcel_value,9,parcel_is_fragile from delivery_orders where id=" +
      m,
  );
  assert.equal((await sql("select * from delivery_candidates(" + d + ")")).length, 0);
  await sql("update delivery_orders set parcel_weight_kg=3 where id=" + id(90));
  assert.equal((await sql("select * from delivery_candidates(" + d + ")")).length, 1);
  await sql("select * from delivery_accept_mission(" + id(90) + "," + d + ")");
  assert.equal(
    (await sql("select * from delivery_orders where driver_id=" + d + " and status='driver_accepted'"))
      .length,
    2,
  );
  await sql("delete from delivery_orders where id=" + id(90));
  await db.exec("update delivery_orders set status='delivered',delivered_at=now()");
  assert.equal(
    (await sql("select delivery_activity(" + d + ") stats"))[0].stats.periods[0].delivered,
    1,
  );
  assert.deepEqual(
    (await events()).map((r) => r.kind),
    ["remove", "remove"],
  );
  await db.exec(fs.readFileSync("prisma/sql/159_delivery_publications.sql", "utf8"));
  assert.equal((await sql("select * from delivery_rules")).length, 6);
  assert.equal((await sql("select * from delivery_current_rules")).length, 0);
  await db.exec(
    "update delivery_rules set state='published',published_at=now(),effective_at=now() where topic='01';insert into delivery_rule_receipts(user_id,rule_id) select " +
      u +
      ",id from delivery_current_rules;insert into delivery_rules(topic,version,title,body,state,effective_at,published_at) values('01',2,'Test','Texte','published',now(),now())",
  );
  assert.equal((await sql("select version from delivery_current_rules"))[0].version, 2);
  assert.equal(
    (await sql("select * from delivery_rule_receipts join delivery_current_rules on rule_id=id")).length,
    0,
  );
  await db.exec("update delivery_rules set state='archived',archived_at=now() where version=2");
  assert.equal((await sql("select * from delivery_current_rules")).length, 0);
  console.log("OK brouillons, publication et acceptation par version");
  console.log(
    "OK ciblage, proposition, retrait, acceptation, clôture, lecture isolée et écriture interdite",
  );
} catch (e) {
  console.error(e.message, e.position, e.where, e.stack?.split("\n").slice(0, 4));
  process.exitCode = 1;
} finally {
  await db.close();
}
