import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {randomBytes} from 'node:crypto';
const lab=resolve("dist/trust-lab");
const {Client}=createRequire(join(lab,"package.json"))("pg");
const bin=join(lab,"node_modules/@embedded-postgres/windows-x64/native/bin");
const data=join(lab,"managed-return-pg"), pw=join(lab,"managed-return-local.pw");
const port=55951, host="127.0.0.1", user="ibx_return_test";
function run(cmd,...args){
 const r=spawnSync(join(bin,cmd+".exe"),args,{windowsHide:true,encoding:"utf8",timeout:45000,stdio:cmd==="pg_ctl"?"ignore":"pipe",env:{...process.env,PATH:bin+";"+process.env.SystemRoot+"\\System32",LC_ALL:"C"}});
 if(r.status!==0 || r.error) throw Error(cmd+" failed: "+(r.stderr??""));
}
if(!existsSync(pw))writeFileSync(pw,randomBytes(30).toString("hex")+"\n",{flag:"wx"});
if(!existsSync(join(data,"PG_VERSION")))run("initdb","-D",data,"-U",user,"--locale=C","-E","UTF8","--auth=scram-sha-256","--pwfile="+pw,"--no-sync");
const password=readFileSync(pw,"utf8").trim();
run("pg_ctl","start","-D",data,"-o","-h "+host+" -p "+port+" -c shared_buffers=24MB","-l",join(lab,"managed-return.log"),"-w");
let db;
function id(n){return "00000000-0000-4000-8000-"+String(n).padStart(12,"0")}
try{
 db=new Client({host,port,user,password,database:"postgres",connectionTimeoutMillis:5000});
 await db.connect();
 await db.query(`
  DROP SCHEMA public CASCADE; CREATE SCHEMA public;
  DO $$ BEGIN CREATE ROLE anon; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE ROLE service_role; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  CREATE TYPE public.delivery_status_enum AS ENUM('waiting_for_driver','picked_up','in_transit','driver_arrived_delivery','delivery_verification','incident','failed','return_assigned','return_pickup','return_in_transit','returned_to_seller');
  CREATE TABLE public.delivery_orders(id uuid primary key,order_id uuid,seller_id uuid,buyer_id uuid,mode text,status public.delivery_status_enum,picked_up_at timestamptz,driver_id uuid,currency text);
  CREATE TABLE public.seller_profiles(id uuid primary key,user_id uuid);
  CREATE TABLE public.admins(user_id uuid,is_active boolean);
  CREATE TABLE public.delivery_drivers(id uuid primary key,user_id uuid);
  CREATE TABLE public.delivery_returns(id uuid primary key default gen_random_uuid(),delivery_id uuid,status text, reason text,notes text,currency text,driver_id uuid,seller_driver_id uuid,created_by uuid,closed_at timestamptz);
  CREATE TABLE public.trust_transit(return_id uuid);
  CREATE TABLE public.delivery_events(delivery_id uuid,order_id uuid,event_type text,actor_type text,actor_id uuid,status_from public.delivery_status_enum,status_to public.delivery_status_enum,source text,metadata jsonb);
 `);
 const migration=readFileSync("prisma/sql/195_delivery_managed_return.sql","utf8");
 await db.query(migration); await db.query(migration);
 await db.query("INSERT INTO seller_profiles VALUES($1,$2);",[id(10),id(11)]);
 await db.query("INSERT INTO delivery_drivers VALUES($1,$2);",[id(20),id(21)]);
 await db.query("INSERT INTO admins VALUES($1,true);",[id(30)]);
 for(const [n,stage,picked] of [[1,"driver_arrived_delivery",true],[2,"waiting_for_driver",false],[3,"driver_arrived_delivery",true]]){
   await db.query("INSERT INTO delivery_orders VALUES($1,$2,$3,$4,'ibxpress_driver',$5,case when $6 then now() end,$7,'XOF')",[id(n),id(n+100),id(10),id(40),stage,picked,id(20)]);
 }
 const call=async (m,r,a,action)=> (await db.query("select status, id from public.delivery_managed_return($1,$2,$3,$4,$5,null)",[id(m),r,id(a),action,action==="create"?"transport_incident":null])).rows[0];
 await assert.rejects(call(1,null,40,"create"),/RETURN_FORBIDDEN/);
 await assert.rejects(call(2,null,30,"create"),/RETURN_NOT_ELIGIBLE/);
 const r=await call(1,null,30,"create");
 assert.equal(r.status,"return_assigned");
 await assert.rejects(call(1,null,30,"create"),/RETURN_ALREADY_EXISTS/);
 await assert.rejects(call(3,r.id,21,"confirm_custody"),/RETURN_FORBIDDEN/);
 await assert.rejects(call(1,r.id,11,"confirm_received"),/RETURN_STATE_CHANGED/);
 await assert.rejects(call(1,r.id,40,"confirm_custody"),/RETURN_FORBIDDEN/);
 assert.equal((await call(1,r.id,21,"confirm_custody")).status,"return_pickup");
 assert.equal((await call(1,r.id,21,"start_return")).status,"return_in_transit");
 await assert.rejects(call(1,r.id,21,"confirm_received"),/RETURN_FORBIDDEN/);
 await assert.rejects(call(1,r.id,30,"confirm_received"),/RETURN_FORBIDDEN/);
 assert.equal((await call(1,r.id,11,"confirm_received")).status,"returned_to_seller");
 await assert.rejects(call(1,r.id,11,"confirm_received"),/RETURN_STATE_CHANGED/);
 assert.equal((await db.query("SELECT status FROM delivery_orders WHERE id=$1",[id(1)])).rows[0].status,"returned_to_seller");
 assert.deepEqual((await db.query("select actor_type,status_to from delivery_events where delivery_id=$1",[id(1)])).rows.map(r=>[r.actor_type,r.status_to]),[["admin","return_assigned"],["driver","return_pickup"],["driver","return_in_transit"],["seller","returned_to_seller"]]);
 await db.query("INSERT INTO delivery_returns(id,delivery_id,status,reason) VALUES($1,$2,'return_assigned','transport_incident')",[id(70),id(3)]);
 assert.equal((await call(3,id(70),30,"adopt")).id,id(70));
 const grants=(await db.query("select has_function_privilege('authenticated','public.delivery_managed_return(uuid,uuid,uuid,text,text,text)','execute') as member,has_function_privilege('service_role','public.delivery_managed_return(uuid,uuid,uuid,text,text,text)','execute') as server")).rows[0];
 assert.deepEqual(grants,{member:false,server:true});
 console.log("SQL: migration rejouée, droits, parcours complet et reprise héritée validés sur une base fictive.");
}finally{
 if(db) await db.end();
 run("pg_ctl","stop","-D",data,"-m","fast","-w");
}
