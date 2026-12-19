import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { PGlite } = createRequire(
  new URL("../dist/livraison-tools/package.json", import.meta.url),
)("@electric-sql/pglite");
const db = new PGlite();
const id = (i) =>
  "'00000000-0000-4000-a000-" + String(i).padStart(12, "0") + "'";
const [user, driver, order, mission, intent] = [1, 2, 3, 4, 5].map(id);
const rows = async (s) => (await db.query(s)).rows;
const get = (name) => readFileSync("prisma/sql/" + name + ".sql", "utf8");
const balanced = async () =>
  assert.equal(
    (
      await rows(
        "select transaction_id from ledger_entries group by transaction_id having sum(case direction when 'debit' then amount else -amount end)<>0",
      )
    ).length,
    0,
  );
try {
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create function uuid_generate_v4() returns uuid language sql as $$select gen_random_uuid()$$;
 create function set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;
 create table profiles(id uuid primary key);insert into profiles values(${user});
 create table admins(user_id uuid primary key,is_active boolean,level text,permissions text[]);
 create table orders(id uuid primary key,payment_method text,payment_status text,currency text default 'XOF',cod_expected_amount numeric,cod_amount numeric,cod_collected_by uuid,cod_collected_at timestamptz);
 create table order_deliveries(id uuid primary key);
 create table delivery_drivers(id uuid primary key,user_id uuid,level int);
 create table delivery_orders(id uuid primary key,order_id uuid,driver_id uuid,mode text default 'ibxpress_driver',status text,currency text default 'XOF',delivery_fee numeric,driver_amount numeric,platform_fee numeric);
 create table delivery_direct(delivery_id uuid primary key,driver_id uuid,state text);
 create table delivery_payouts(delivery_id uuid primary key,status text);
 create table delivery_disputes(id uuid primary key);`);
  const src = get("65_wallet_ledger").split(/\r?\n/);
  for (const [a, b] of [
    [32, 212],
    [286, 349],
    [516, 530],
    [553, 653],
    [699, 846],
    [857, 895],
  ])
    await db.exec(src.slice(a - 1, b).join("\n"));
  await db.exec(`create table seller_profiles(id uuid primary key,user_id uuid);
    create table order_items(id uuid primary key,order_id uuid,seller_id uuid,quantity int,total_price numeric,currency text default 'XOF');
    alter table delivery_orders add column seller_id uuid,add column buyer_id uuid,add column delivered_at timestamptz,add column product_amount numeric;
    alter table delivery_disputes alter column id set default gen_random_uuid(), add column delivery_id uuid,
     add column opened_by uuid,add column opener_role text,add column category text,add column subject text,add column status text;`);
  await db.exec(
    get("70_fix_seller_wallet_owner").split(/\r?\n/).slice(28, 137).join("\n"),
  );
  await db.exec(`alter table orders add column wallet_transaction_id uuid,add column user_id uuid;
    alter table delivery_orders add column seller_amount numeric;
    alter table order_deliveries add column order_id uuid, add column seller_id uuid,add column created_at timestamptz;
    create table delivery_incidents(delivery_id uuid,status text);
    create table delivery_returns(delivery_id uuid,status text);`);
  const v116 = get("116_fix_wallet_delivery_reference").split(/\r?\n/);
  await db.exec(v116.slice(27, 65).join("\n"));
  await db.exec(v116.slice(184, 239).join("\n"));
  await db.exec(get("113_wallet_refund_order"));
  for (const m of [
    "163_trust_legal",
    "164_trust_ledger",
    "165_trust_cash",
    "167_trust_protection",
    "171_trust_legacy_outcomes",
  ])
    await db.exec(get(m));
  await db.exec(`insert into payment_intents(id,reference,user_id,purpose,amount,provider,status,idempotency_key)
 values(${intent},'TOP-test',${user},'wallet_topup',3000,'paystack','pending','test');`);
  const credit = (n) =>
    rows(
      `select trust_verified_topup('paystack','TOP-test','123',${n},${user},${intent},repeat('a',64)) ok`,
    );
  await assert.rejects(credit(3001), /INTENT_MISMATCH/);
  assert.equal((await credit(3000))[0].ok, true);
  await balanced();
  assert.equal((await credit(3000))[0].ok, false);
  assert.equal((await rows("select * from payment_transactions")).length, 1);
  assert.equal((await rows("select * from ledger_entries")).length, 2);
  await assert.rejects(
    rows(
      `select wallet_deposit_topup(${user},0.5,'fraction','test','test','XOF')`,
    ),
    /XOF_INTEGER_REQUIRED/,
  );
  const [acc] = await rows(
    "select account_id id from ledger_entries where direction='credit'",
  );
  await assert.rejects(
    rows(
      `insert into ledger_entries(transaction_id,account_id,direction,amount) select id,'${acc.id}','debit',3001 from ledger_transactions`,
    ),
    /INSUFFICIENT_FUNDS/,
  );
  await balanced();
  await db.exec(`insert into delivery_drivers values(${driver},${user},1);insert into orders(id,payment_method,payment_status,cod_expected_amount) values(${order},'cash_on_delivery','cod_pending',3000);
 insert into delivery_orders(id,order_id,driver_id,status,delivery_fee,platform_fee,driver_amount) values(${mission},${order},${driver},'delivery_verification',3000,300,2700);
 insert into trust_cash_limits values(1,300);`);
  const exposure = async () =>
    (
      await rows(
        `select due::int,committed::int,ceiling::int from trust_cash_exposure(${driver})`,
      )
    )[0];
  assert.deepEqual(await exposure(), { due: 0, committed: 300, ceiling: 300 });
  const collect = (n) =>
    rows(
      `update orders set payment_status='cod_collected',cod_collected_by=${user},cod_amount=${n},cod_collected_at=now() where id=${order} and payment_status='cod_pending' returning id`,
    );
  await assert.rejects(collect(2999), /CASH_REVIEW_REQUIRED/);
  assert.equal((await collect(3000)).length, 1);
  assert.equal((await collect(3000)).length, 0);
  assert.deepEqual(await exposure(), { due: 300, committed: 0, ceiling: 300 });
  await db.exec(
    `update delivery_orders set status='delivered' where id=${mission}`,
  );
  await assert.rejects(
    rows(`insert into delivery_payouts values(${mission},'pending')`),
    /CASH_NOT_DIGITAL/,
  );
  await assert.rejects(
    rows(`insert into delivery_direct values(${id(8)},${driver},'pending')`),
    /COMMISSION_LIMIT/,
  );
  await assert.rejects(
    rows(
      `insert into delivery_orders(id,driver_id,status) values(${id(9)},${driver},'driver_accepted')`,
    ),
    /COMMISSION_LIMIT/,
  );
  await assert.rejects(rows("delete from trust_cash_receipts"), /immutable/);
  assert.equal((await rows("select * from ledger_transactions")).length, 1);
  await balanced();
  const [seller, shop, ord, delivery, l1, l2] = [11, 12, 13, 14, 15, 16].map(
    id,
  );
  await assert.rejects(
    rows(
      `insert into trust_release_rules(protection_min,seller_min,driver_min,approved_by,reviewed_by) values(300,299,300,${seller},${user})`,
    ),
  );
  await db.exec(`insert into profiles values(${seller});insert into seller_profiles values(${shop},${seller});
    insert into trust_release_rules(protection_min,seller_min,driver_min,approved_by,reviewed_by,enabled) values(300,300,300,${seller},${user},true);
    insert into orders(id) values(${ord});
    insert into order_items(id,order_id,seller_id,quantity,total_price) values(${l1},${ord},${shop},1,1000),(${l2},${ord},${shop},2,1500);
    insert into delivery_orders(id,order_id,seller_id,buyer_id,status,product_amount) values(${delivery},${ord},${shop},${user},'in_transit',2500);
    select wallet_charge_order(${ord},${user},${shop},2500,250,'ORD-test','XOF');`);
  assert.equal(
    (await rows("select sum(net)::int n from trust_lines"))[0].n,
    2250,
  );
  await balanced();
  const claim = (buyer, item) =>
    rows(
      `select trust_claim(${buyer},${delivery},array[${item}::uuid],'claim','article abîmé') id`,
    );
  await assert.rejects(claim(user, l1));
  await db.exec(`begin;
    insert into delivery_orders(id,order_id,seller_id,buyer_id,status) values(${id(90)},${ord},${shop},${user},'in_transit');
    update delivery_orders set status='delivered',delivered_at=now() where id=${delivery};`);
  assert.equal(
    (
      await rows(
        "select count(*)::int n from trust_lines where due_at is not null",
      )
    )[0].n,
    0,
  );
  await db.exec("rollback");
  await db.exec(
    `begin;update delivery_orders set product_amount=1000,status='delivered',delivered_at=now() where id=${delivery}`,
  );
  assert.equal(
    (
      await rows(
        "select count(*)::int n from trust_lines where due_at is not null",
      )
    )[0].n,
    0,
  );
  await db.exec("rollback");
  await db.exec(
    `update delivery_orders set status='delivered', delivered_at=now() where id=${delivery}`,
  );
  await assert.rejects(claim(seller, l1));
  await assert.rejects(claim(user, id(900)));
  const result = await claim(user, l1);
  assert.deepEqual(await claim(user, l1), result);
  const amount = async (kind) =>
    (
      await rows(
        `select wallet_account_balance(a.id)::int n from wallet_accounts a join wallets w on a.wallet_id=w.id where w.owner_id=${seller} and kind='${kind}'`,
      )
    )[0]?.n ?? 0;
  assert.equal(await amount("dispute"), 900);
  assert.equal(await amount("pending"), 1350);
  assert.equal(await amount("available"), 0);
  await balanced();
  const release = async () =>
    (await rows("select trust_release_due(true) n"))[0].n;
  assert.equal(await release(), 0);
  await rows(
    `select trust_claim(${user},${delivery},array[${l2}::uuid],'confirm',null)`,
  );
  assert.equal(await release(), 0);
  // Avance de l'horloge uniquement sur les lignes de la fixture en mémoire.
  await db.exec(
    "update trust_lines set protected_until=now()-interval '1 hour',due_at=now()-interval '1 hour'",
  );
  await db.exec(
    `insert into delivery_disputes(id,delivery_id,status) values(${id(99)},${delivery},'open')`,
  );
  assert.equal(await release(), 0);
  await db.exec(
    `update delivery_disputes set status='closed' where id=${id(99)}`,
  );
  assert.equal(await release(), 1);
  assert.equal(await release(), 0);
  assert.equal(await amount("available"), 1350);
  assert.equal(await amount("dispute"), 900);
  await assert.rejects(claim(user, l2));
  await balanced();
  console.log(
    "OK 167 • financement 70, 2 articles, gel ciblé 900, libération 1350, rejeux et équilibre",
  );
  const [r1, r2, r3] = [191, 192, 193].map(id);
  await db.exec("update trust_release_rules set enabled=false");
  for (const key of [r1, r2, r3]) {
    await db.exec(`insert into orders(id,user_id,payment_status,payment_method) values(${key},${user},'paid','wallet');
      insert into order_items(id,order_id,seller_id,quantity,total_price) values(${key},${key},${shop},1,100);
      insert into delivery_orders(id,order_id,seller_id,buyer_id,status,product_amount,seller_amount) values(${key},${key},${shop},${user},'in_transit',100,90);
      select wallet_charge_order(${key},${user},${shop},100,10,'ORD-'||${key},'XOF');
      update orders set wallet_transaction_id=(select id from ledger_transactions where order_id=${key} and tx_type='purchase') where id=${key}`);
  }
  const legacy = (key, value = 90) =>
    rows(
      `select wallet_release_sale(${shop},${value},'REL-'||${key},${key},${key},'XOF')`,
    );
  const undo = (key, prefix = "REFUND-") =>
    rows(
      `select wallet_refund_order(${key},'test isolé','${prefix}'||${key},${user})`,
    );
  await assert.rejects(legacy(r1), /SALE_REVIEW_REQUIRED/);
  await db.exec(`update delivery_orders set status='delivered',delivered_at=now() where id in (${r1},${r2});
   insert into delivery_disputes(delivery_id,status) values(${r1},'open')`);
  await assert.rejects(legacy(r1), /SALE_REVIEW_REQUIRED/);
  await db.exec(
    `update delivery_disputes set status='closed' where delivery_id=${r1}`,
  );
  await assert.rejects(legacy(r1, 91), /INVALID_SELLER_RELEASE/);
  await legacy(r1);
  await assert.rejects(undo(r1), /RECONCILE_FIRST/);
  await undo(r2);
  await assert.rejects(legacy(r2), /RECONCILE_FIRST/);
  await assert.rejects(undo(r2, "SECOND-"), /RECONCILE_FIRST/);
  assert.equal((await rows("select * from trust_legacy_outcomes")).length, 2);
  await balanced();
  console.log(
    "OK 171 • ventes historiques, 113 et 116, contrôle du net et exclusion remboursement/libération",
  );
  await db.exec("set role authenticated");
  await assert.rejects(credit(3000), /permission denied/);
  await assert.rejects(
    rows(`select wallet_deposit_topup(${user},100,'hack','test','test','XOF')`),
    /permission denied/,
  );
  await assert.rejects(
    rows("select * from trust_cash_receipts"),
    /permission denied/,
  );
  console.log(
    "OK 164–165 • versement fictif équilibré, montant, rejeu, découvert, droits, commission, espèces, fin de mission et plafond",
  );
} catch (e) {
  console.error(
    e.message,
    e.detail,
    e.where,
    e.position,
    e.stack?.split("\n").slice(-4),
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
