/** node --import tsx scripts/verify-campaign-db.mjs
 * PostgreSQL local en mémoire. Fournir le chemin du module PGlite avec IBX_PGLITE
 * si le laboratoire de livraison n'est pas installé.
 */
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { preset, templates } from "../app/lib/appearance/model.ts";
import {defaults} from "../app/lib/appearance/score.ts";
import { pack, unpack, parse } from "../app/lib/appearance/validation.ts";
import { randomUUID } from "node:crypto";
const { PGlite } = await import(
  process.env.IBX_PGLITE ||
    "../dist/livraison-tools/node_modules/@electric-sql/pglite/dist/index.js"
);
const db = new PGlite();
try {
  await db.exec(`
 create role anon; create role authenticated; create role service_role bypassrls;
 create table seller_profiles(id uuid primary key,application_status text,is_banned boolean);
 create table products(id uuid primary key,seller_id uuid,name text,description text,category text,subcategory text,price numeric,old_price numeric,currency text,sold int,created_at timestamptz,image_url text,images text[],free_shipping boolean,shipping_cost numeric,delivery_days int,stock int,is_active boolean);
 create table product_variants(product_id uuid,stock int,is_active boolean);
 create table product_media(id uuid default gen_random_uuid(),product_id uuid,position int,media_type text,public_url text);
 create table seller_promos(seller_id uuid,promo_type text,is_active boolean,product_ids uuid[],discount int,min_order numeric,live_id uuid,max_uses int,expires_at timestamptz,end_date date,created_at timestamptz default now(),code text);
 `);
  const migration = (name) =>
    db.exec(readFileSync("prisma/sql/" + name + ".sql", "utf8"));
  await migration("130_public_products");
  await migration("196_campaign_engine");
  await migration("196_campaign_engine");
  await migration("197_campaign_studio");
  await migration("197_campaign_studio");
  const actor = randomUUID(),
    seller = randomUUID(),
    id = randomUUID(),
    asset = randomUUID();
  await db.query("insert into seller_profiles values($1,'approved',false)", [
    seller,
  ]);
  await db.query(
    "insert into products(id,seller_id,name,price,old_price,currency,stock,is_active,image_url) values ($1,$2,'test',800,1000,'XOF',3,true,'https://example.invalid/a.webp')",
    [id, seller],
  );
  await db.query(
    "insert into seller_promos(seller_id,promo_type,is_active,product_ids,discount,min_order,end_date) values ($1,'flash',true,'{}',20,0,current_date)",
    [seller],
  );
  const offers = async () => (await db.query("select * from ibx_offers")).rows;
  let row = (await offers())[0];
  assert.equal(+row.price, 800);
  assert.equal(+row.discount, 20);
  assert.equal(row.choice, false);
  assert.ok(row.deadline);
  for (const clause of [
    "is_active=false",
    "min_order=2000",
    "end_date=current_date-1",
    "expires_at=now()-interval '1 second'",
    "product_ids=array[gen_random_uuid()]",
    "discount=80",
    "live_id=gen_random_uuid()",
    "code='COUPON'",
  ]) {
    await db.exec("begin;update seller_promos set " + clause);
    assert.equal((await offers())[0].deadline, null, clause);
    await db.exec("rollback");
  }
  await db.exec("update seller_profiles set is_banned=true");
  assert.equal((await offers()).length, 0);
  await db.exec(
    "update seller_profiles set is_banned=false;update products set stock=0",
  );
  assert.equal((await offers()).length, 0);
  await db.query("insert into product_variants values ($1,4,true)", [id]);
  row = (await offers())[0];
  assert.equal(row.choice, true);
  assert.equal(row.public_stock, 4);
  await db.exec("update products set image_url=null");
  assert.equal((await offers()).length, 0);
  await db.query(
    "insert into product_media(product_id,position,media_type,public_url) values ($1,1,'image','https://example.invalid/new.webp')",
    [id],
  );
  assert.equal((await offers())[0].image, "https://example.invalid/new.webp");
  await db.exec(
    "grant select on products,product_media,product_variants,seller_profiles,seller_promos to service_role; set role service_role",
  );
  await db.query(
    "insert into ibx_assets(id,kind,name,object_key,url,width,height,bytes,actor) values($1,'launch','test','campaigns/test.webp','https://example.invalid',200,100,300,$2)",
    [asset, actor],
  );
  for (const [kind, models] of Object.entries(templates)) {
    for (const template of Object.keys(models)) {
      const d = parse({
        ...preset(kind, template),
        studio:defaults({...preset(kind,template),art:asset}),
        enabled: true,
        published: true,
        ends: "2099-01-01T00:00:00.000Z",
      });
      const fields = pack(d, actor);
      const keys = Object.keys(fields);
      const values = Object.values(fields).map((v, i) =>
        keys[i] === "config" ? JSON.stringify(v) : v,
      );
      const result = await db.query(
        "insert into ibx_campaigns(" +
          keys.join(",") +
          ") values (" +
          keys.map((_, i) => "$" + (i + 1)).join(",") +
          ") returning *",
        values,
      );
      const { id, revision, ...other } = unpack(result.rows[0]);
      assert.deepEqual(other, d);
      assert.equal(revision, 1);
    }
  }
  await assert.rejects(
    db.query("delete from ibx_assets where id=$1", [asset]),
    (e) => ["23503", "23001"].includes(e.code),
  );
  const changed = await db.query(
    "update ibx_campaigns set enabled=false where kind='popup' and revision=1 returning revision",
  );
  assert.equal(changed.rows.length, 10);
  assert.ok(changed.rows.every((x) => x.revision === 2));
  assert.equal(
    (await db.query("select * from ibx_campaigns where enabled")).rows.length,
    20,
  );
  assert.equal(
    (await db.query("select * from ibx_campaign_log")).rows.length,
    40,
  );
  for (const role of ["anon", "authenticated"]) {
    await db.exec("reset role;set role " + role);
    for (const table of [
      "ibx_campaigns",
      "ibx_assets","ibx_composition_media",
      "ibx_campaign_log",
      "ibx_offers",
    ]) {
      await assert.rejects(
        db.query("select * from " + table),
        (e) => e.code === "42501",
      );
      await assert.rejects(
        db.query("delete from " + table),
        (e) =>
          e.code === "42501" || (table === "ibx_offers" && e.code === "55000"),
      );
    }
  }
  console.log(
    "PostgreSQL local OK · 130 + 196 x2 + 197 x2 · 30 modèles · 40 révisions · visibilité, 8 exclusions flash, stock, médias, FK, droits",
  );
} finally {
  await db.close();
}
