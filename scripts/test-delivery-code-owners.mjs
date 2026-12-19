import assert from "node:assert/strict";
import fs from "node:fs";
import {createRequire} from "node:module";
import {setup} from "./delivery-fixture.mjs";
const {PGlite}=createRequire(new URL("../dist/livraison-tools/package.json",import.meta.url))("@electric-sql/pglite");
const id=i=>"'00000000-0000-4000-a000-"+String(i).padStart(12,"0")+"'";
const [m,s,d,u,b]=[1,2,3,4,5].map(id);
const db=new PGlite();
try{
 await setup(db,[m,s,d,u,b]);
 await db.exec(fs.readFileSync("prisma/sql/162_delivery_code_owners.sql","utf8"));
 const get=async sql=>(await db.query(sql)).rows[0];
 await db.exec(`update delivery_orders set driver_id=${d},buyer_id=${b},status='driver_accepted'`);
 const pickup=(actor,expected="null",hash="one")=>get(`select (delivery_issue_pickup(${m},${d},${actor},${expected},'${hash}','encrypted',5)).*`);
 await assert.rejects(pickup(s));
 assert.equal((await get("select count(*) n from delivery_codes")).n,0);
 await db.exec("update delivery_orders set status='driver_arrived_pickup'");
 await assert.rejects(pickup(u));await assert.rejects(pickup(b));
 const first=await pickup(s);
 assert.equal(first.issue_count,1);
 assert.equal(+first.expires_at-+first.issued_at,1800000);
 assert.equal((await pickup(s,1,"two")).issue_count,1);
 for(let n=1;n<=4;n++){
 await db.exec("update delivery_codes set expires_at=now()-interval '1 second'");
 assert.equal((await pickup(s,n,"hash"+n)).issue_count,n+1);
 }
 await db.exec("update delivery_codes set expires_at=now()-interval '1 second'");
 await assert.rejects(pickup(s,5,"last"));
 await db.exec("update delivery_orders set status='in_transit'");
 const buyer=(actor,version="null")=>get(`select (delivery_issue_buyer_code(${m},${actor},${version},'delivery-hash','encrypted',5,now()+interval '1 hour')).*`);
 await assert.rejects(buyer(b));
 await db.exec("update delivery_orders set status='driver_arrived_delivery'");
 await assert.rejects(buyer(u));await assert.rejects(buyer(s));
 await db.exec(`update delivery_orders set buyer_id=${u}`);
 await assert.rejects(buyer(u)); // Même compte acheteur et livreur assigné : aucun code.
 await db.exec(`update delivery_orders set buyer_id=${b}`);
 assert.equal((await buyer(b)).issue_count,1);
 assert.equal((await buyer(b)).issue_count,1);
 await db.exec("update delivery_codes set consumed_at=now() where purpose='delivery'");
 await assert.rejects(buyer(b,1));
 assert.equal((await get("select count(*) n from delivery_events where status_to is not null or metadata::text like '%encrypted%'")).n,0);
 console.log("OK propriétaires des codes, étapes, 30 minutes, cinq générations, rejeu et code consommé");
} finally {await db.close()}
