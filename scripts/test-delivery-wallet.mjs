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
  const part = (name, a, b) =>
    fs
      .readFileSync("prisma/sql/" + name + ".sql", "utf8")
      .split(/\r?\n/)
      .slice(a - 1, b)
      .join("\n");
  await setup(db, [m, s, d, u, b], async () => {
    await db.exec(`drop table delivery_payouts;
alter table profiles add primary key(id);
insert into profiles(id) values(${s}),(${u});
create table orders(id uuid primary key);
create table order_deliveries(id uuid primary key,order_id uuid,seller_id uuid,created_at timestamptz default now());
create function uuid_generate_v4() returns uuid language sql as $$select gen_random_uuid()$$;
create function set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;
alter table delivery_orders add currency text default 'XOF';`);
    for (const [name, ranges] of [
      [
        "20_delivery_payouts",
        [
          [15, 44],
          [67, 340],
        ],
      ],
      [
        "65_wallet_ledger",
        [
          [32, 212],
          [516, 530],
          [553, 653],
          [699, 846],
        ],
      ],
      ["72_courier_wallet_bridge", [[26, 341]]],
      ["116_fix_wallet_delivery_reference", [[28, 182]]],
    ])
      for (const [a, b] of ranges) await db.exec(part(name, a, b));
  });
  await db.exec(part("157_delivery_wallet_integrity", 1));
  const balance = async (pending, available, hold) => {
    const rows = await sql(
      "select kind,wallet_type, wallet_account_balance(a.id)::int n from wallet_accounts a join wallets w on w.id=a.wallet_id",
    );
    const total = (k) => rows.find((r) => r.wallet_type === "courier" && r.kind === k)?.n ?? 0;
    assert.deepEqual(["pending", "available", "hold"].map(total), [pending, available, hold]);
    assert.equal(
      rows.some((r) => r.wallet_type === "seller"),
      false,
    );
    assert.equal(
      rows.find((r) => r.wallet_type === "platform" && r.kind === "available")?.n ?? 0,
      -pending - available - hold,
    );
  };
  const sync = (x) => sql("select delivery_sync_driver_earning(" + x + ")");
  const release = (x, h = 0) =>
    sql("select delivery_release_driver_earning(" + x + "," + u + "," + h + ")");
  const retain = (x) =>
    sql("select delivery_withhold_driver_earning(" + x + "," + u + ",'Incident testé')");
  for (let i = 1; i <= 6; i++) {
    const x = id(i * 10),
      ref = id(i * 10 + 1);
    await db.exec(`insert into delivery_orders(id,seller_id,order_id,status,mode,country_code,dropoff_country_code,pickup_city,dropoff_city,parcel_value,parcel_weight_kg,parcel_is_fragile)
select ${x},seller_id,${x},status,mode,country_code,dropoff_country_code,pickup_city,dropoff_city,parcel_value,parcel_weight_kg,parcel_is_fragile from delivery_orders where id=${m};
insert into order_deliveries(id,order_id,seller_id) values(${ref},${x},${s});`);
    const status = (v) => sql("update delivery_orders set status='" + v + "' where id=" + x);
    if (i === 6) {
      await sql(
        "update delivery_orders set mode='seller_driver',status='delivered',driver_id=" +
          d +
          ",delivered_at=now() where id=" +
          x,
      );
      await sync(x);
      break;
    }
    if (i === 2) await sql("select delivery_target(" + [s, x, d].join(",") + ",'offer')");
    await sql("select * from delivery_accept_mission(" + x + "," + d + ")");
    assert.equal(
      (await sql("select status from delivery_orders where id=" + x))[0].status,
      "driver_accepted",
    );
    await sync(x);
    if (i === 4) {
      await status("cancelled");
      await sync(x);
      continue;
    }
    async function code(p, from, to) {
      await status(from);
      await sql(
        `insert into delivery_codes(delivery_id,purpose,code_hash,max_attempts,expires_at) values(${x},'${p}','fake',3,now()+interval '2 min')`,
      );
      const verify = () =>
        sql(`select * from delivery_verify_code(${x},'${p}','fake','${from}','${to}','TEST')`);
      assert.equal((await verify())[0].ok, true);
      assert.equal((await verify())[0].ok, false);
    }
    await code("pickup", "driver_arrived_pickup", "picked_up");
    await sync(x);
    assert.equal((await sql("select * from delivery_payouts where delivery_id=" + x)).length, 0);
    if (i === 5) {
      await status("in_transit");
      await sql(
        "insert into delivery_events(delivery_id,event_type) values(" + x + ",'INCIDENT_REPORTED')",
      );
      await sync(x);
      await status("failed");
      await sync(x);
      continue;
    }
    await code("delivery", "driver_arrived_delivery", "delivered");
    await sync(x);
    await sync(x);
    await balance(100, (i - 1) * 100, 0);
    await assert.rejects(release(x, 24), /EARNING_HOLD_PERIOD/);
    if (i === 3) {
      await retain(x);
      await retain(x);
      await assert.rejects(release(x), /EARNING_WITHHELD/);
      await balance(0, 200, 100);
    } else {
      await release(x);
      await release(x);
      await balance(0, i * 100, 0);
    }
    await sql("update delivery_orders set driver_amount=999 where id=" + x);
    await assert.rejects(sync(x), /EARNING_CONFLICT/);
  }
  await retain(id(10));
  await balance(0, 100, 200);
  assert.deepEqual(
    (await sql("select status from delivery_payouts order by delivery_id")).map((r) => r.status),
    ["withheld", "available", "withheld"],
  );
  assert.equal((await sql("select * from delivery_payouts")).length, 3);
  assert.equal((await sql("select * from ledger_transactions")).length, 7);
  assert.equal(
    (
      await sql(
        "select * from ledger_transactions t left join order_deliveries o on o.id=t.delivery_id where o.id is null or o.order_id::text<>right(t.idempotency_key,36)",
      )
    ).length,
    0,
  );
  assert.equal(
    (
      await sql(
        "select transaction_id from ledger_entries group by transaction_id having sum(case direction when 'debit' then amount else -amount end)<>0",
      )
    ).length,
    0,
  );
  await db.exec("set role authenticated");
  await assert.rejects(sync(id(10)), /permission denied/);
  console.log(
    "OK réseau, direct, collecte, clôture, annulation, incident, équipe, rejeux, retenues et accès. 7 transactions équilibrées.",
  );
  if (process.argv.includes("--trust")) {
    await db.exec(`reset role;
      alter table orders add column payment_method text,add column payment_status text,add column cod_expected_amount numeric;
      create table trust_order_terms(order_id uuid primary key,driver_min integer);
      create table if not exists delivery_incidents(delivery_id uuid,status text,responsible_party text,incident_type text);
      create table if not exists delivery_disputes(delivery_id uuid,status text,responsible_party text,category text);
      create table if not exists delivery_returns(delivery_id uuid,status text,reason text);
      insert into orders values(${m},'wallet','paid',0);
      insert into trust_order_terms values(${m},300);
      update delivery_orders set status='delivered',driver_id=${d},delivered_at=now(),driver_amount=100 where id=${m};`);
    await db.exec(part("170_trust_driver_clock",1));
    const batch=async(apply)=>(await sql("select trust_driver_batch("+apply+") n"))[0].n;
    await sync(m);
    await assert.rejects(release(m),/TRUST_DRIVER_REVIEW_OR_DELAY/);
    assert.equal(await batch(true),0);
    await balance(100,100,200);
    await db.exec(`begin;
      update delivery_orders set delivered_at=now()-interval '5 hours' where id=${m};
      update delivery_payouts set eligible_at=now()-interval '5 hours' where delivery_id=${m};
      insert into delivery_disputes values(${m},'open','unknown','driver_conduct');commit;`);
    assert.equal(await batch(true),0);
    await assert.rejects(release(m),/TRUST_DRIVER_REVIEW_OR_DELAY/);
    await db.exec(`update delivery_disputes set category='not_as_described' where delivery_id=${m}`);
    assert.equal(await batch(false),1);
    await balance(100,100,200);
    assert.equal(await batch(true),1);
    assert.equal(await batch(true),0);
    await balance(0,200,200);
    await db.exec("set role authenticated");
    await assert.rejects(batch(true),/permission denied/);
    console.log("OK 170 • calendrier 5 h, litige, simulation, pont 157 et rejeu");
  }
} catch (e) {
  console.error(e.message, e.position, e.where, e.stack?.split("\n").slice(0, 4));
  process.exitCode = 1;
} finally {
  await db.close();
}
