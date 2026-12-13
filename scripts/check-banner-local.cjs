// Local, ephemeral PostgreSQL only. No network or environment database URL.
const fs=require("node:fs"), path=require("node:path"), assert=require("node:assert/strict");
const {PGlite}=require(path.join(require("node:os").tmpdir(),"ibx-145-check/node_modules/@electric-sql/pglite"));
(async()=>{
const db=new PGlite();
const q=async sql=>(await db.query(sql)).rows[0];
let stage="fixtures";
try {
await db.exec(`create role authenticated; create role anon; create role service_role;
create function uuid_generate_v4() returns uuid language sql as $$select gen_random_uuid()$$; create schema auth; create function auth.uid() returns uuid language sql as $$select null::uuid$$;
create function public.is_admin() returns boolean language sql as $$select false$$;
create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;
create table profiles(id uuid primary key);create table seller_profiles(id uuid primary key,user_id uuid);
create table products(id uuid primary key,is_active boolean, created_at timestamptz);create table orders(id uuid primary key);create table order_deliveries(id uuid primary key);`);
for(const n of [42,65,82,83,142,145,148]){
stage=fs.readdirSync('prisma/sql').find(f=>f.startsWith(n+'_'));
await db.exec(fs.readFileSync('prisma/sql/'+stage,'utf8').replace(/CREATE EXTENSION IF NOT EXISTS "?pgcrypto"?;/ig,""));
}
stage='campaign';
const u="11111111-1111-4111-8111-111111111111";
await db.exec(`insert into profiles values ('${u}');
select wallet_deposit_topup('${u}',2000,'fixture','test','local');
insert into banner_campaigns(payer_id,placement_code,title,image_url,days,ends_at,price,status,studio_review)
values ('${u}','HOME_HERO','Fixture','https://example.invalid',1,now()+interval '1 day',1000,'draft','{"decision":"human"}');`);
const {id}=await q('select id from banner_campaigns');
const pay=`select finalize_banner_wallet_payment('${id}','${u}','customer',false) as charged`;
const balance=async()=>Number((await q(`select available from wallet_summary((wallet_for_user('${u}','customer','XOF')).id)`)).available);
await assert.rejects(q(pay),/validation/);
await assert.rejects(q(pay.replace(u,'21111111-1111-4111-8111-111111111111')),/introuvable/);
assert.equal(await balance(),2000);
await db.exec(`update banner_campaigns set status='pending_payment',studio_review='{"decision":"approved"}'`);
stage='charge';
await assert.rejects(q(pay.replace('customer','publish_only')),/vérifier/);
assert.equal(await balance(),2000);
assert.equal((await q(pay)).charged,true);
assert.equal(await balance(),1000);
assert.equal((await q("select status from banner_campaigns")).status,"scheduled");
await db.exec("update banner_campaigns set status='draft'");
assert.equal((await q(pay.replace('customer','publish_only'))).charged,false);
assert.equal(await balance(),1000);
stage='diffusion';
await q('select banner_campaigns_tick()');
await q('select banner_campaigns_tick()');
assert.equal((await q('select is_active from marketplace_banners')).is_active,true);
stage='refund';
const refund="select refund_banner_payment('"+id+"','"+u+"') as id";
await assert.rejects(q(refund),/non autorisé/);
await q("update banner_campaigns set status='cancelled'");
assert.equal((await q(refund)).id,(await q(refund)).id);
assert.equal(await balance(),2000);
assert.equal((await q('select is_active from marketplace_banners')).is_active,false);
await q("update banner_campaigns set status='draft'");
await assert.rejects(q(pay),/correspond/);
console.log("validation, paiement, programmation, reprise, diffusion, remboursement, anti-rejeu OK");
stage='international';
await db.exec(`create table international_settings(id text,draft jsonb,published jsonb);
insert into international_settings values ('international','{"strips":[{"id":"smxekv5aj","title":"Nouvelle offre"},{"id":"other","title":"Nouvelle offre"}]}','{"strips":[{"id":"smxhqqebv","title":"Nouvelle offre"},{"id":"smxhqrpp8","title":"Nouvelle offre"},{"id":"promo","kind":"shock"}]}');`);
await db.exec(fs.readFileSync("scripts/retire-international-strips.sql","utf8"));
const scene=await q("select * from international_settings");
assert.deepEqual(scene.published.strips,[{id:"promo",kind:"shock"}]);
assert.deepEqual(scene.draft.strips,[{id:"other",title:"Nouvelle offre"}]);
console.log("nettoyage ciblé OK");
stage='invoice';
await db.exec(`create type payment_method_enum as enum ('wallet','cash_on_delivery');
create table messages(id uuid,conversation_id uuid,sender_id uuid);
create table addresses(id uuid,user_id uuid);
create table conversations(id uuid,order_id uuid);
create table chat_invoices(id uuid,buyer_id uuid,seller_id uuid,conversation_id uuid,status text,order_id uuid,expires_at timestamptz,delivery_address_id uuid,delivery_address jsonb,payment_method text,delivery_fee numeric,total_amount numeric,currency text,items jsonb,paid_at timestamptz);
create table order_items(order_id uuid,seller_id uuid,product_id uuid,product_name text,quantity int,unit_price numeric,total_price numeric,currency text);
create table product_variants(id uuid primary key,product_id uuid,is_active boolean,stock int,option1_value text,option2_value text,option3_value text,sku text);
alter table products add column stock int,add column sold int,add column name text,add column seller_id uuid;
alter table orders alter id set default gen_random_uuid(),add column user_id uuid,add column address_id uuid,add column status text,add column total_amount numeric,add column currency text,add column payment_method payment_method_enum,add column note text,add column payment_status text,add column cod_expected_amount numeric,add column wallet_transaction_id uuid,add column paid_at timestamptz;`);
for(const n of [70,129,144,149]){
stage=fs.readdirSync('prisma/sql').find(f=>f.startsWith(n+'_'));
await db.exec(fs.readFileSync('prisma/sql/'+stage,'utf8'));
}
const [owner,shop,prod,variant,inv,addr]=[2,3,4,5,6,7].map(n=>n+u.slice(1));
await db.exec(`insert into profiles values ('${owner}');
insert into seller_profiles values ('${shop}','${owner}');
insert into products(id,seller_id,name,stock,sold,is_active) values ('${prod}','${shop}','T-shirt',0,0,true);
insert into product_variants values ('${variant}','${prod}',true,1,'Bleu','XL',null,'XL-B');
insert into addresses values ('${addr}','${u}');
insert into chat_invoices(id,buyer_id,seller_id,status,expires_at,total_amount,currency,items) values
('${inv}','${u}','${shop}','sent',now()+interval '1 day',1000,'XOF','[{"product_id":"${prod}","variant_id":"${variant}","quantity":2,"unit_price":500}]');`);
const settle=`select * from pay_chat_invoice_wallet('${inv}','${u}','${addr}','{}',5)`;
await assert.rejects(q(settle.replace(u,owner)),/INTERDITE/);
await assert.rejects(q(settle),/VARIANTE_INDISPONIBLE/);
assert.equal(await balance(),2000);
await q('update product_variants set stock=3');
assert.equal((await q(settle)).applied,true);
assert.equal((await q(settle)).applied,false);
assert.equal(await balance(),1000);
assert.equal((await q('select stock from product_variants')).stock,1);
assert.equal((await q('select variant_label from order_items')).variant_label,'Bleu / XL');
console.log('facture, stock, paiement, accès et anti-rejeu OK');
}catch(e){console.error(stage,e.message,e.detail,e.where,e.query?.slice(Math.max(0,e.position-45),Number(e.position)+60));process.exitCode=1}
finally{await db.close()}
})()
