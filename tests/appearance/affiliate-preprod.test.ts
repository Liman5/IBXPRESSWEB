import { test } from "node:test";
import assert from "node:assert/strict";
import { affiliateEstimate, affiliateReferenceRate, quote, type AffiliateRules } from "../../app/lib/affiliate";
test("Préproduction permanente : taux réel zéro, arrondi exact et plafond",()=>{
 const rules={enabled:true,preproduction:true,rate_cap:10,share:40,ceiling:0,products:[],categories:[],excluded:[],starts:null,ends:null} as unknown as AffiliateRules;
 const p={id:"a",name:"Article",price:20000,public_stock:2,seller_id:"shop",category:"Audio",image:""};
 const q=quote(rules,p,0);
 assert.equal(q.eligible,true); assert.equal(q.potential,800); assert.equal(q.referenceFee,2000);
 assert.equal(q.platformRemainder,1200); assert.equal(q.actualFeeRate,0); assert.equal(q.preproduction,true);
 assert.equal(affiliateReferenceRate(rules,0),10); assert.equal(quote({...rules,ceiling:300},p,0).potential,300);
 assert.equal(quote({...rules,preproduction:false},p,0).eligible,false);
 assert.equal(quote({...rules,enabled:false},p,0).eligible,false);
 assert.equal(quote({...rules,excluded:[p.id]},p,0).eligible,false);
 assert.equal(quote(rules,p,0,true).eligible,false);
 assert.deepEqual(affiliateEstimate(35,10,50,0),{referenceFee:4,potential:2,platformRemainder:2});
 assert.deepEqual(affiliateEstimate(950,7.25,32.50,0),{referenceFee:69,potential:22,platformRemainder:47});
});
