import {test} from "node:test";
import assert from "node:assert/strict";
import {claimDemo,demoState,changeDemo,cleanSettings} from "../../app/lib/benefit-demo";
const rules={week:"10,20,30,40,50,60,70",maximum:"100",expiry:"1",unit:"1000"};
const now=new Date("2026-12-25T15:00:00Z");
test("Récolte test seule, historique isolé, double demande refusée",()=>{
 const d=changeDemo(undefined,true,"admin-a",rules)!;
 const state=demoState(rules,d,now);
 assert.equal(state.testMode,true);assert.equal(state.balance,0);assert.equal(state.earned,50);
 const {next,earned}=claimDemo(rules,d,now);
 assert.equal(earned,50);assert.equal(demoState(rules,next,now).balance,50);
 assert.equal(demoState(rules,next,now).canClaim,false);
 assert.throws(()=>claimDemo(rules,next,now));
 assert.equal(d.claims.length,0);
 const later=new Date("2026-12-26T16:00:00Z");assert.equal(demoState(rules,next,later).balance,0);
});
test("Récolte plafonnée et simulation désactivable, réservée au compte",()=>{
 const d=changeDemo(undefined,true,"admin-a",rules)!;
 const {next}=claimDemo(rules,d,now);
 const tomorrow=new Date("2026-12-26T10:00:00Z");
 const earned=claimDemo(rules,next,tomorrow).earned;
 assert.equal(earned,50);
 assert.throws(()=>changeDemo(next,true,"admin-b",rules));
 const off=changeDemo(next,false,"admin-a",rules)!;assert.throws(()=>claimDemo(rules,off,tomorrow));
 const reopened=changeDemo(off,true,"admin-a",rules)!;assert.equal(reopened.claims.length,1);
 assert.throws(()=>changeDemo(undefined,true,"admin-a",{...rules,week:"1"}));
 assert.deepEqual(cleanSettings({...rules,_coinDemo:next,_archivedCoupons:["id"]}).rules,rules);
});
