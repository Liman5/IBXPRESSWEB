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
insert into profiles values(${s},null),(${u},'a'),(${b},'b');
update delivery_drivers set user_id=${b} where id=${b};`);

  await db.exec(fs.readFileSync("prisma/sql/158_delivery_dispatch.sql", "utf8"));
  await db.exec(
    "alter table delivery_drivers add phone text default '123';alter table delivery_events add created_at timestamptz default now()",
  );
  await db.exec(fs.readFileSync("prisma/sql/160_delivery_hours.sql", "utf8"));
  const people = () => sql(`select j from delivery_people(${s},'discover','','','',false,0,0) j`);
  assert.equal((await people()).length, 2);
  assert.equal(
    (await sql(`select * from delivery_people(${s},'discover','test','Lomé','moto',true,1,0)`)).length,
    2,
  );
  assert.equal(
    (await sql(`select * from delivery_people(${s},'discover','','Lomé','car',false,0,0)`)).length,
    0,
  );
  await db.exec(
    "begin;update delivery_connections set state='pending';update delivery_connections set state='declined';",
  );
  await assert.rejects(sql("update delivery_connections set state='pending'"));
  await db.exec("rollback");
  const data = {
    zone: "Africa/Lome",
    automatic: true,
    urgent: true,
    calls: true,
    capacity: 2,
    tours: true,
    slots: [],
    exceptions: [],
  };
  const save = (h = 0) => sql(`select delivery_save_hours(${d},'${JSON.stringify(data)}',${h},true)`);
  await save();
  assert.equal((await sql("select delivery_calendar(" + d + ") j"))[0].j.state, "Hors horaires");
  const pool = () => sql(`select * from delivery_candidates(${d},null)`);
  assert.equal((await pool()).length, 0);
  assert.ok((await people()).every((x) => !x.j.phone));
  const state = async (time) =>
    (
      await sql(
        `select delivery_shift(h,'2026-12-14 ${time}+00') s from delivery_hours h where driver_id=${d}`,
      )
    )[0].s;
  data.slots = [
    { day: 1, a: 480, b: 720 },
    { day: 1, a: 840, b: 1080 },
  ];
  await save();
  assert.equal(await state("09:00"), "Disponible");
  assert.equal(await state("12:00"), "Hors horaires");
  assert.equal(await state("16:00"), "Disponible");
  data.leave_from = data.leave_to = "2026-12-14";
  await save();
  assert.equal(await state("09:00"), "En congé");
  data.leave_from = data.leave_to = null;
  data.exceptions = [{ day: "2026-12-14", a: 0, b: 0 }];
  await save();
  assert.equal(await state("09:00"), "Hors horaires");
  data.exceptions = [];
  data.slots = [];
  data.automatic = false;
  await save(2);
  await db.exec("update delivery_hours set until_at=now()-interval '1 second'");
  assert.equal((await pool()).length, 0);
  data.automatic = true;
  await save();
  const offer = (a) => sql(`select delivery_target(${s},${m},${d},'${a}')`);
  await assert.rejects(offer("urgent"));
  await db.exec("update delivery_connections set state='accepted'");
  await assert.rejects(offer("offer"));
  await offer("urgent");
  assert.equal((await pool()).length, 1);
  await db.exec("update delivery_drivers set is_available=false");
  assert.equal((await pool()).length, 0);
  await db.exec("update delivery_drivers set is_available=true");
  assert.equal((await people()).filter((x) => x.j.phone).length, 1);
  data.slots = [
    { day: 2, a: 5, b: 13 },
    { day: 2, a: 10, b: 17 },
  ];
  await assert.rejects(save());
  data.slots = [];
  await save(4);
  await db.exec(
    `insert into delivery_events(delivery_id,event_type,status_from,status_to) values(${m},'LOCATION_UPDATED','in_transit','in_transit'),(${m},'LOCATION_REMINDER',null,null),(${m},'LOCATION_REMINDER',null,null)`,
  );
  assert.equal(
    (await sql("select * from delivery_events where event_type='LOCATION_REMINDER'")).length,
    1,
  );
  assert.equal(
    (await sql("select * from delivery_events where event_type='LOCATION_UPDATED'"))[0].status_to,
    null,
  );
  console.log("OK horaires, urgence, consentement, annuaire, rappels");
  await db.exec(
    "alter table delivery_orders add confirmed_at timestamptz,add cancel_reason text,add delivery_fee numeric default 150,add pickup_address text default 'A',add currency text default 'XOF';update delivery_orders set pickup_lat=6,pickup_lng=1,dropoff_lat=6.1,dropoff_lng=1.2;delete from delivery_direct;",
  );
  await db.exec(fs.readFileSync("prisma/sql/161_delivery_runs.sql", "utf8"));
  const sql16 = fs.readFileSync("prisma/sql/16_delivery_missions.sql", "utf8");
  const start = sql16.indexOf("CREATE OR REPLACE FUNCTION public.delivery_apply_transition(");
  await db.exec(sql16.slice(start, sql16.indexOf("$" + "$;", start) + 3));
  const other = id(77);
  await db.exec(
    `insert into delivery_orders select (jsonb_populate_record(null::delivery_orders,to_jsonb(o)||jsonb_build_object('id',${other}::uuid,'order_id',${other}::uuid))).* from delivery_orders o;`,
  );
  const separation = fs.readFileSync("prisma/sql/194_delivery_buyer_driver_separation.sql", "utf8");
  await db.exec(separation);
  await db.exec(separation); // Déploiement répétable et droits hérités.
  for (const role of ["anon", "authenticated", "service_role"]) {
    const [row] = await sql(`select has_function_privilege('${role}', 'public.delivery_individual(uuid,uuid)', 'execute') as allowed`);
    assert.equal(row.allowed, role === "service_role");
  }
  const individual = () => sql(`select * from delivery_individual(${d},${m})`);
  assert.equal((await individual()).length, 1);
  await db.exec(`update delivery_orders set buyer_id=${u} where id=${m}`);
  assert.equal((await individual()).length, 0);
  await assert.rejects(sql(`select delivery_accept_mission(${m},${d})`));
  await assert.rejects(sql(`select * from delivery_make_run(${s},array[${m},${other}]::uuid[],${d},10,15)`));
  await db.exec(`update delivery_orders set buyer_id=${b} where id=${m}`);
  assert.equal((await individual()).length, 1);
  console.log("OK séparation acheteur/livreur : offre, acceptation, tournée et droits");
  const make = () =>
    sql(`select * from delivery_make_run(${s},array[${m},${other}]::uuid[],${d},10,15)`);
  await db.exec("update driver_vehicles set capacity_weight_kg=3");
  await assert.rejects(make());
  await db.exec("update driver_vehicles set capacity_weight_kg=10");
  await db.exec("begin;update delivery_orders set status='created'");
  await assert.rejects(make());
  await db.exec("rollback");
  await db.exec("begin;update delivery_orders set status='created'");
  await sql(
    `select * from delivery_make_run(${s},array[${m},${other}]::uuid[],${d},10,15,array[${m},${other}]::uuid[])`,
  );
  assert.equal(
    (await sql("select * from delivery_events where event_type='DELIVERY_CONFIRMED'")).length,
    2,
  );
  assert.equal((await sql("select * from delivery_signal where kind='offer'")).length, 0);
  await db.exec("rollback");
  await db.exec("begin");
  await make();
  await db.exec(
    "update delivery_runs set expires_at=now()-interval '1 minute';update delivery_direct set expires_at=now()-interval '1 minute'",
  );
  assert.equal((await sql("select * from delivery_candidates()")).length, 0);
  await db.exec("rollback");
  const [r] = await make();
  await assert.rejects(make());
  assert.equal((await pool()).length, 0);
  await assert.rejects(sql(`select delivery_accept_mission(${m},${d})`));
  assert.equal((await sql(`select * from delivery_run_list(${b})`)).length, 0);
  assert.equal((await sql(`select * from delivery_run_list(${d})`)).length, 1);
  const accept = () => sql(`select delivery_answer_run('${r.run_id}',${d},true)`);
  await db.exec("begin;update delivery_orders set status='cancelled' where id=" + other);
  await assert.rejects(accept());
  await db.exec("rollback");
  await db.exec("begin");
  await sql(`select delivery_answer_run('${r.run_id}',${d},false)`);
  await assert.rejects(accept());
  await db.exec("rollback");
  await accept();
  await assert.rejects(accept());
  assert.equal((await sql("select * from delivery_orders where status='driver_accepted'")).length, 2);
  await db.exec("update delivery_orders set status='delivered' where id=" + m);
  assert.equal((await sql(`select * from delivery_run_list(${d})`)).length, 1);
  await db.exec("update delivery_orders set status='cancelled' where id=" + other);
  assert.equal((await sql(`select * from delivery_run_list(${d})`)).length, 0);
  console.log("OK tournée, poids, isolation, rejet partiel, acceptation atomique, double attribution");
} catch (e) {
  console.error(e.message, e.position, e.where, e.stack?.split("\n").slice(0, 4));
  process.exitCode = 1;
} finally {
  await db.close();
}
