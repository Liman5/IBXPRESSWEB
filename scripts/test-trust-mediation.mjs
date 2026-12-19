import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { PGlite } = createRequire(
  new URL("../dist/livraison-tools/package.json", import.meta.url),
)("@electric-sql/pglite");
const db = new PGlite();
const id = (i) => "00000000-0000-4000-a000-" + String(i).padStart(12, "0");
const [buyer, seller, driver, med, outsider, shop, mission, dossier] = [
  1, 2, 3, 4, 5, 6, 7, 8,
].map(id);
const rows = async (s, ...args) => (await db.query(s, args)).rows;
const get = (name) => readFileSync("prisma/sql/" + name + ".sql", "utf8");
try {
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid')::uuid$$;
 create function uuid_generate_v4() returns uuid language sql as $$select gen_random_uuid()$$;
 create function set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;
 create table profiles(id uuid primary key);insert into profiles values('${buyer}'),('${seller}'),('${driver}'),('${med}'),('${outsider}');
 create table admins(user_id uuid primary key,is_active boolean,level text,permissions text[]);insert into admins values('${med}',true,'operations','{trust.mediate}');
 create table orders(id uuid primary key);create table products(id uuid primary key);create table product_variants(id uuid primary key);
 create table seller_profiles(id uuid primary key,user_id uuid);insert into seller_profiles values('${shop}','${seller}');
 create table delivery_drivers(id uuid primary key,user_id uuid);insert into delivery_drivers values('${driver}','${driver}');
 create table delivery_orders(id uuid primary key,buyer_id uuid,seller_id uuid,driver_id uuid);
 insert into delivery_orders values('${mission}','${buyer}','${shop}','${driver}');
 create table delivery_disputes(id uuid primary key,delivery_id uuid,status text);insert into delivery_disputes values('${dossier}','${mission}','open');`);
  for (const m of [
    "52_chat_conversations_messages",
    "163_trust_legal",
    "166_trust_mediation",
  ])
    await db.exec(get(m));
  await db.exec(
    "create unique index uq_conversations_pair on conversations(buyer_id,seller_id);grant select,insert,update on messages to authenticated;grant usage on schema auth to authenticated",
  );
  const action = async (actor, name, data = {}) =>
    (
      await rows(
        "select trust_mediate($1,$2,$3,$4) result",
        actor,
        dossier,
        name,
        JSON.stringify(data),
      )
    )[0].result;
  await assert.rejects(action(outsider, "start"));
  const { thread } = await action(med, "start");
  const [other, third, item, version] = [9, 10, 11, 12].map(id);
  await db.exec(`insert into profiles values('${other}'),('${third}');
    insert into admins values('${other}',true,'finance','{trust.mediate,trust.finance,trust.supervise}'),('${third}',true,'owner','{}');`);
  await action(other, "start");
  await action(third, "start");
  await assert.rejects(action(buyer, "driver"));
  await assert.rejects(action(driver, "message", { body: "avant" }));
  await action(buyer, "message", { body: "avant" });
  await action(med, "note", { body: "privé", reason: "suivi" });
  const file = await action(seller, "evidence", {
    key: "disputes/" + dossier + "/preuve.jpg",
    mime: "image/jpeg",
    bytes: 100,
    hash: "a".repeat(64),
  });
  const ev = (
    await rows("select metadata from messages where id=$1", file.event)
  )[0].metadata.evidence;
  const joined = await action(med, "driver", { driverId: outsider });
  assert(joined.recipients.some((r) => r.userId === driver));
  assert.equal((await action(med, "driver")).event, undefined);
  await assert.rejects(action(driver, "view", { id: ev }));
  await action(med, "view", { id: ev });
  await action(driver, "message", { body: "après" });
  await assert.rejects(action(outsider, "message", { body: "tiers" }));
  await assert.rejects(
    action(seller, "note", { body: "hack", reason: "test" }),
  );
  assert.equal(
    (await rows("select * from messages where body='privé'")).length,
    0,
  );
  await db.exec(`set test.uid='${driver}';set role authenticated`);
  const messages = await rows(
    "select body from messages where conversation_id=$1",
    thread,
  );
  assert.equal(messages.length, 2);
  assert(!messages.some((m) => m.body === "avant"));
  await assert.rejects(
    rows("select * from trust_internal_notes"),
    /permission denied/,
  );
  await assert.rejects(
    rows("update messages set body='test' where sender_id=$1", driver),
    /immutable/,
  );
  await db.exec("reset role");
  await assert.rejects(action(buyer, "revoke", { reason: "Mauvais rôle" }));
  await action(med, "revoke", { reason: "Intervention terminée" });
  await assert.rejects(action(driver, "message", { body: "test" }));
  await db.exec("set role authenticated");
  assert.equal(
    (await rows("select * from messages where conversation_id=$1", thread))
      .length,
    0,
  );
  await db.exec("reset role");
  await action(med, "driver");
  await assert.rejects(action(driver, "view", { id: ev }));
  await db.exec(`reset role;
    alter table delivery_orders add column order_id uuid;
    create table delivery_incidents(incident_type text);
    create table trust_lines(item_id uuid primary key,dispute uuid,hold_tx uuid,release_tx uuid,gross bigint,net bigint,resolution_tx uuid);
    insert into trust_lines values('${item}','${dossier}',gen_random_uuid(),null,1000,900);
    insert into trust_versions(id,slug,version,title,category,body,summary,audience,features,acceptance,operator,fingerprint,status,editor,published_at,effective_at)
    values('${version}','test',1,'Test','Test','## Article','Démo','{all}','{all}',false,'{}','test','published','${other}',now(),now());
    insert into trust_bindings(object_type,object_id,version_id) values('delivery','${mission}','${version}');`);
  await db.exec(get("168_trust_review"));
  const review = async (actor, action, input) =>
    (
      await rows(
        "select trust_review($1,$2,$3,$4) id",
        actor,
        action,
        dossier,
        JSON.stringify({ reason: "Motif documenté pour le test", ...input }),
      )
    )[0].id;
  const proposal = {
    outcome: "refund",
    amount: 750,
    evidence: ev,
    rule: version,
    article: 1,
    item,
  };
  await assert.rejects(
    review(med, "propose", { ...proposal, amount: 1001 }),
    /INVALID_AMOUNT/,
  );
  await assert.rejects(
    review(med, "propose", { ...proposal, article: 2 }),
    /INVALID_CITATION/,
  );
  const decision = await review(med, "propose", proposal);
  await assert.rejects(review(med, "propose", proposal));
  const confirm = { id: decision, deadline: "2099-01-01" };
  await assert.rejects(review(med, "approve", confirm));
  await assert.rejects(
    review(other, "approve", confirm),
    /EVIDENCE_REVIEW_REQUIRED/,
  );
  await action(other, "view", { id: ev });
  await review(other, "approve", confirm);
  await assert.rejects(review(driver, "appeal", confirm));
  await review(buyer, "appeal", confirm);
  await assert.rejects(review(other, "uphold", confirm));
  await action(third, "view", { id: ev });
  await review(third, "overturn", confirm);
  assert.equal(
    (
      await rows(
        "select review_reason from trust_decisions where id=$1",
        decision,
      )
    )[0].review_reason,
    "Motif documenté pour le test",
  );
  const warning = await review(med, "propose", {
    outcome: "warning",
    subject: driver,
    evidence: ev,
    rule: version,
    article: 1,
  });
  await review(other, "approve", { ...confirm, id: warning });
  await review(driver, "appeal", { id: warning });
  assert.equal((await rows("select * from trust_appeals")).length, 2);
  await db.exec(`alter table delivery_disputes add column created_at timestamptz default now();
    alter table delivery_incidents add column created_at timestamptz default now();
    create table risk_events(created_at timestamptz);
    create table reconciliation_records(status text,created_at timestamptz);
    create table driver_documents(status text,expires_at timestamptz);
    create table trust_cash_receipts(commission bigint);
    create table trust_cash_settlements(amount bigint);
    insert into trust_cash_receipts values(300);
    insert into trust_cash_settlements values(100);`);
  await db.exec(get("169_trust_overview"));
  const [{ stats }] = await rows(
    "select trust_overview(now()-interval '7 days') stats",
  );
  assert.equal(stats["Contestations reçues"], 2);
  assert.equal(stats["Sous litige actuellement · FCFA"], 900);
  assert.equal(stats["Commissions dues actuellement · FCFA"], 200);
  await assert.rejects(
    db.exec("set role authenticated; select trust_overview(now());"),
    /permission denied/,
  );
  await db.exec("reset role");
  console.log("OK 169 • indicateurs par période et droits");
  console.log(
    "OK 168 • référence, plafond, double validation, avertissement, contestations et réexamen, aucune exécution",
  );
  await db.exec("update admins set is_active=false");
  await assert.rejects(action(med, "message", { body: "révoqué" }));
  console.log(
    "OK 166 • chat 52, ajout direct, RLS, antériorité, notes, métadonnées de preuve, retrait de droits",
  );
} catch (e) {
  console.error(
    e.message,
    e.where,
    e.detail,
    e.position,
    e.stack?.split("\n").slice(0, 4),
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
