import assert from "node:assert/strict";
import fs from "node:fs";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const {PGlite}=require(process.env.IBX_PGLITE_PATH||"../dist/livraison-tools/node_modules/@electric-sql/pglite");
const db=new PGlite();
const a="10000000-0000-4000-a000-000000000001";
const b="10000000-0000-4000-a000-000000000002";
const c="10000000-0000-4000-a000-000000000003";
const d="10000000-0000-4000-a000-000000000004";
const banned="10000000-0000-4000-a000-000000000005";
const deleted="10000000-0000-4000-a000-000000000006";
const anonymous="10000000-0000-4000-a000-000000000007";
const missingProfile="10000000-0000-4000-a000-000000000008";
const restored="10000000-0000-4000-a000-000000000009";
const get=async(sql,params=[])=>(await db.query(sql,params)).rows[0]?.value;
const state=uid=>get("select public.ibx_preprod_coin_state($1) as value",[uid]);
const claim=uid=>get("select public.ibx_preprod_coin_claim($1) as value",[uid]);
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key,banned_until timestamptz,deleted_at timestamptz,is_anonymous boolean default false);
    create table public.profiles(id uuid primary key);
    create table public.ibx_benefit_settings(kind text primary key,payload jsonb);
    create table public.ibx_coin_ledger(id int primary key,amount bigint);
    create table public.ibx_coin_authority(approved boolean, budget bigint, issued_limit bigint);
    insert into public.profiles values('${a}'),('${b}'),('${c}'),('${d}'),('${banned}'),('${deleted}'),('${anonymous}'),('${restored}');
    insert into auth.users(id) values('${a}'),('${b}'),('${c}'),('${missingProfile}');
    insert into auth.users(id,banned_until) values('${banned}',now()+interval '1 day'),('${restored}',now()-interval '1 day');
    insert into auth.users(id,deleted_at) values('${deleted}',now());
    insert into auth.users(id,is_anonymous) values('${anonymous}',true);
    insert into public.ibx_coin_ledger values(1,500);
    insert into public.ibx_coin_authority values(false,99,200);
  `);
  const now=new Date();
  const yesterday=new Date(now-86400000);
  const legacyClaim={id:yesterday.toISOString().slice(0,10),day:0,amount:10,created_at:yesterday.toISOString(),expires:new Date(now.getTime()+86400000).toISOString()};
  const settings={week:"10,20,30,40,50,60,70",maximum:"25",expiry:"60",_coinDemo:{owner:a,enabled:true,claims:[legacyClaim]}};
  await db.query("insert into public.ibx_benefit_settings values('settings',$1)",[JSON.stringify(settings)]);
  const migration=fs.readFileSync(new URL("../prisma/sql/208_coin_preproduction.sql",import.meta.url),"utf8");
  await db.exec(migration);await db.exec(migration); // idempotent legacy import
  assert.equal((await state(a)).balance,10);
  assert.equal((await state(a)).day,1);
  assert.equal((await state(a)).available,15); // cap 25
  assert.equal((await state(b)).day,0);
  assert.equal((await state(b)).balance,0);
  assert.equal((await state(b)).canClaim,true);
  assert.equal((await claim(a)).earned,15);
  assert.equal((await claim(b)).earned,10);
  assert.equal((await state(a)).balance,25);
  assert.equal((await state(b)).balance,10);
  assert.equal((await claim(a)).earned,0); // duplicate no second credit
  assert.equal((await claim(b)).earned,0);
  assert.equal((await state(a)).history.length,2);
  assert.equal((await state(b)).history.length,1);
  assert.equal((await state(c)).day,0);
  assert.equal((await state(c)).history.length,0);
  assert.equal((await state(d)).canClaim,false);
  await assert.rejects(claim(d),/COIN_ACCOUNT_INELIGIBLE/);
  for (const uid of [banned,deleted,anonymous,missingProfile]) {
    assert.equal((await state(uid)).active,false);
    assert.equal((await state(uid)).canClaim,false);
    await assert.rejects(claim(uid),/COIN_ACCOUNT_INELIGIBLE/);
  }
  assert.equal((await state(restored)).canClaim,true);
  assert.equal((await state(a)).goods.length,0);
  await db.exec("update public.ibx_benefit_settings set payload=jsonb_set(payload,'{_coinDemo,enabled}','false') where kind='settings'");
  assert.equal((await state(a)).active,false);
  assert.equal((await state(a)).balance,25);
  await assert.rejects(claim(c),/COIN_PROGRAM_CLOSED/);
  await db.exec("update public.ibx_benefit_settings set payload=jsonb_set(payload,'{_coinDemo,enabled}','true') where kind='settings'");
  const concurrent=await Promise.all([claim(c),claim(c),claim(c)]);
  assert.equal(concurrent.reduce((sum,row)=>sum+row.earned,0),10);
  assert.equal((await state(c)).balance,10);
  assert.equal((await state(c)).history.length,1);
  assert.deepEqual(await get("select public.ibx_preprod_coin_summary() as value"),{participants:3,distributed:45,expired:0,balance:45});
  // Direct RPC/table access by anonymous or authenticated clients must be denied.
  for(const role of ["anon","authenticated"]){
    assert.equal(await get("select has_function_privilege($1,'public.ibx_preprod_coin_claim(uuid)','EXECUTE') as value",[role]),false);
    assert.equal(await get("select has_function_privilege($1,'public.ibx_preprod_coin_state(uuid)','EXECUTE') as value",[role]),false);
    assert.equal(await get("select has_function_privilege($1,'public.ibx_preprod_coin_summary()','EXECUTE') as value",[role]),false);
    assert.equal(await get("select has_table_privilege($1,'public.ibx_preprod_coin_claims','SELECT') as value",[role]),false);
  }
  assert.equal(await get("select has_function_privilege('service_role','public.ibx_preprod_coin_claim(uuid)','EXECUTE') as value"),true);
  assert.equal(await get("select has_table_privilege('service_role','public.ibx_preprod_coin_claims','INSERT') as value"),false);
  assert.equal(await get("select relrowsecurity as value from pg_class where oid='public.ibx_preprod_coin_claims'::regclass"),true);
  assert.equal(await get("select amount as value from public.ibx_coin_ledger"),500);
  assert.equal(await get("select budget as value from public.ibx_coin_authority"),99);
  assert.equal(await get("select issued_limit as value from public.ibx_coin_authority"),200);
  assert.equal(await get("select approved as value from public.ibx_coin_authority"),false);
  // Future dates/expired rows still retain the counted history without credit.
  await db.exec("update public.ibx_preprod_coin_claims set expires=created_at+interval '1 second' where claim_date < (now() at time zone 'UTC')::date");
  assert.equal((await state(a)).balance,15);
  assert.equal((await state(a)).history.length,2);
  await db.query("update auth.users set banned_until=now()+interval '1 day' where id=$1",[b]);
  assert.equal((await state(b)).active,false);
  assert.equal((await state(b)).history.length,0);
  await assert.rejects(claim(b),/COIN_ACCOUNT_INELIGIBLE/);
  assert.equal(await get("select count(*) as value from public.ibx_preprod_coin_claims"),4);
  console.log("IBX Coins: PostgreSQL assertions passed (legacy restore, per-account claims, cap, expiry, duplicate, pause, permissions, untouched finances).");
} finally { await db.close(); }
