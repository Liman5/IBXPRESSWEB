import assert from "node:assert/strict";
import fs from "node:fs";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const {PGlite}=require(process.env.IBX_PGLITE_PATH||"../dist/livraison-tools/node_modules/@electric-sql/pglite");
const db=new PGlite();
const a="10000000-0000-4000-a000-000000000001";
const b="10000000-0000-4000-a000-000000000002";
const flags=[];
const requests=[];
process.env.NEXT_PUBLIC_SUPABASE_URL="https://ibx-fixture.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY="isolated-anon";
process.env.SUPABASE_SERVICE_ROLE_KEY="isolated-service";
const originalFetch=globalThis.fetch;
try{
  await db.exec(`
    create role anon;create role authenticated;create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key,banned_until timestamptz,deleted_at timestamptz,is_anonymous boolean default false);
    create table public.profiles(id uuid primary key);
    create table public.ibx_benefit_settings(kind text primary key,payload jsonb,version int);
    create table public.ibx_coin_authority(approved boolean,paused boolean,zone text,issued_limit bigint);
    create table public.ibx_coin_ledger(buyer uuid,amount bigint);
    insert into public.profiles values('${a}'),('${b}');
    insert into auth.users(id) values('${a}'),('${b}');
    insert into public.ibx_coin_authority values(false,false,'UTC',100);
  `);
  await db.query("insert into public.ibx_benefit_settings values('settings',$1,25)",[JSON.stringify({week:"10,20,30,40,50,60,70",maximum:"1000",expiry:"60",_coinDemo:{owner:a,enabled:true,claims:[]}})]);
  await db.exec(fs.readFileSync(new URL("../prisma/sql/208_coin_preproduction.sql",import.meta.url),"utf8"));
  globalThis.fetch=async(input,init)=>{
    const req=new Request(input,init);
    const url=new URL(req.url);
    assert.equal(url.origin,"https://ibx-fixture.invalid");
    requests.push(url.pathname);
    if(url.pathname==="/auth/v1/user"){
      const token=req.headers.get("authorization"), uid=token==="Bearer token-a"?a:token==="Bearer token-b"?b:null;
      if(uid)return Response.json({id:uid,email:uid+"@example.invalid",app_metadata:{},user_metadata:{},aud:"authenticated"});
      return Response.json({message:"invalid JWT"},{status:401});
    }
    assert.equal(req.headers.get("apikey"),"isolated-service");
    if(url.pathname==="/rest/v1/ibx_coin_authority"||url.pathname==="/rest/v1/ibx_benefit_settings"){
      const table=url.pathname.split("/").at(-1);
      const row=(await db.query("select * from public."+table)).rows[0];
      return Response.json(row);
    }
    if(url.pathname==="/rest/v1/rpc/consume_rate_limit"){
      flags.push(await req.json());return Response.json(true);
    }
    if(url.pathname.startsWith("/rest/v1/rpc/ibx_preprod_coin_")){
      const name=url.pathname.split("/").at(-1), body=await req.json();
      assert.ok(["ibx_preprod_coin_state","ibx_preprod_coin_claim"].includes(name));
      try{return Response.json((await db.query("select public."+name+"($1) as value",[body.actor])).rows[0].value);}
      catch(e){return Response.json({message:e.message},{status:400});}
    }
    throw Error("Unexpected transport operation "+url.pathname);
  };
  const {GET,POST}=await import("../app/api/benefits/route.ts");
  const get=token=>GET(new Request("https://ibxpress.local/api/benefits?view=coins",{headers:token?{authorization:"Bearer "+token}:{}}));
  const post=(token,body)=>POST(new Request("https://ibxpress.local/api/benefits",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(body)}));
  const unpack=async r=>{assert.equal(r.status,200);return (await r.json()).data;};
  assert.equal((await get()).status,401);
  const state=await unpack(await get("token-b"));
  assert.equal(state.active,true);assert.equal(state.balance,0);assert.equal(state.canClaim,true);
  const first=await unpack(await post("token-b",{op:"preprod_daily",actor:a,amount:100000}));
  assert.equal(first.earned,10);assert.equal(first.balance,10);
  assert.equal((await unpack(await get("token-a"))).balance,0);
  assert.equal((await unpack(await get("token-b"))).balance,10);
  assert.equal((await unpack(await post("token-b",{op:"test_daily"}))).earned,0);
  assert.equal((await unpack(await post("token-a",{op:"daily"}))).earned,10);
  assert.equal(await (await post("token-b",{op:"voucher",id:a,expected:10,units:10})).status,409);
  assert.equal(await (await post("token-b",{op:"test_reset",confirm:true})).status,400);
  assert.equal(flags.filter(r=>r.p_key==="benefits:daily:"+b&&r.p_limit===8).length,2);
  assert.equal((await db.query("select count(*) as n from public.ibx_coin_ledger")).rows[0].n,0);
  assert.equal(requests.includes("/rest/v1/rpc/ibx_coin_voucher"),false);
  assert.equal(requests.includes("/rest/v1/rpc/ibx_claim_cycle"),false);
  await db.exec("update public.ibx_benefit_settings set payload=jsonb_set(payload,'{_coinDemo,enabled}','false')");
  assert.equal((await unpack(await get("token-b"))).active,false);
  assert.equal((await post("token-b",{op:"preprod_daily"})).status,409);
  await db.exec("update public.ibx_benefit_settings set payload=jsonb_set(payload,'{_coinDemo,enabled}','true')");
  await db.query("update auth.users set banned_until=now()+interval '1 hour' where id=$1",[b]);
  // Deliberately leave the authentication fixture returning the old user: the DB must refuse it.
  assert.equal((await unpack(await get("token-b"))).active,false);
  assert.equal((await post("token-b",{op:"preprod_daily"})).status,403);
  assert.equal((await db.query("select count(*) as n from public.ibx_preprod_coin_claims where buyer=$1",[b])).rows[0].n,1);
  console.log("IBX Coins route: actual GET/POST handlers with isolated PostgreSQL, two normal users, actor/amount forgery ignored, duplicate/legacy rate-limit, unauthorized and voucher/reset refused, real ledger untouched.");
}finally{globalThis.fetch=originalFetch;await db.close();}
