import {test} from "node:test";
import assert from "node:assert/strict";
import {advanceTest,startTest,testView,ownTest,sampleProduct,demoConfig} from "../../app/lib/affiliate-test";
import {cleanSettings} from "../../app/lib/benefit-demo";
const setup=()=>startTest({rate:10,share:50,delay_days:0,ceiling:10000},"owner",25000);
test("full private simulation increases copied balance only on fictitious credit",()=>{
 let d=setup();
 assert.equal(testView(d).fictitiousBalance,25000);
 assert.equal(ownTest(d,"other"),false);
 assert.throws(()=>advanceTest(d,"test_credit",{}));
 assert.throws(()=>advanceTest(d,"test_join",{accepted:false}));
 d=advanceTest(d,"test_join",{accepted:true});
 const p=sampleProduct(d.config);assert.equal(p.potential,500);
 d=advanceTest(d,"test_link",{},p);
 for(const op of ["test_click","test_order","test_validate"]) {
   d=advanceTest(d,op,{});
   assert.equal(testView(d).fictitiousBalance,25000);
 }
 d=advanceTest(d,"test_credit",{});
 assert.equal(testView(d).fictitiousBalance,25500);assert.equal(testView(d).earned,500);
 assert.throws(()=>advanceTest(d,"test_credit",{}));
 d=advanceTest(d,"test_reset",{});
 assert.equal(testView(d).fictitiousBalance,25000);assert.equal(d.stage,"none");
 assert.equal(ownTest(advanceTest(d,"test_stop",{}),"owner"),false);
});
test("cancellation leaves copied balance unchanged, 0 day allowed and owner isolation",()=>{
 let d=setup();assert.throws(()=>startTest({rate:10,share:50},"other",0,d));
 d=advanceTest(d,"test_join",{accepted:true});d=advanceTest(d,"test_link",{},sampleProduct(d.config));
 d=advanceTest(d,"test_click",{});d=advanceTest(d,"test_order",{});
 d=advanceTest(d,"test_cancel",{});
 assert.equal(testView(d).fictitiousBalance,25000);assert.throws(()=>advanceTest(d,"test_credit",{}));assert.equal(d.config.delay_days,0);
});
test("invalid rates, product IDs and balance rejected; demo is omitted from normal coin rules",()=>{
 assert.throws(()=>demoConfig({rate:0,share:50}));assert.throws(()=>demoConfig({rate:10,share:0}));
 assert.throws(()=>demoConfig({rate:10,share:50,products:["bad"]}));
 assert.throws(()=>startTest({rate:10,share:50},"owner",-100));
 const a=setup(), payload={maximum:"1000",_coinDemo:{owner:"owner"},_affiliateDemo:a,_archivedCoupons:["x"]};
 const cleaned=cleanSettings(payload);
 assert.deepEqual(cleaned.rules,{maximum:"1000"});assert.deepEqual(cleaned.affiliateDemo,a);
 assert.deepEqual(cleaned.archived,["x"]);assert.equal(cleaned.demo?.owner,"owner");
});
