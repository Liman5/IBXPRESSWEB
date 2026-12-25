import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {preset} from "../../app/lib/appearance/model";
import {filterSummary,incompatibilities,manualSelectionReset,type CatalogCandidate} from "../../app/lib/appearance/picker";
import {createClient} from "@supabase/supabase-js";
import {selectOffers} from "../../app/lib/appearance/service";
const p:CatalogCandidate={id:randomUUID(),seller_id:randomUUID(),name:"Téléphone",category:"Electronics",image:null,price:80000,public_stock:2,discount:0,deadline:null,begins:null,sold:0};
test("sélection manuelle cumulée : explique les filtres qui écartent un article",()=>{
  const d={...preset("popup","gift"),mode:"manual" as const,ids:[p.id],category:"Food & Fast Food",sellers:[randomUUID()],min:100000,max:150000,discount:20,stock:3,from:"2026-12-25T00:00:00.000Z",until:"2026-12-27T00:00:00.000Z"};
  const why=incompatibilities(d,p);
  for(const label of ["Catégorie","Vendeur","Prix inférieur","Remise réelle","Stock","après","avant"])assert.ok(why.some(r=>r.includes(label)),label);
  assert.equal(filterSummary(d).length,7);
  const next={...d,...manualSelectionReset(d)};
  assert.equal(next.mode,"manual");assert.deepEqual(next.ids,[p.id]);assert.deepEqual(incompatibilities(next,p),[]);
  assert.ok(incompatibilities(next,{...p,public_stock:0}).some(r=>r.includes("Stock")));
  assert.equal(d.category,"Food & Fast Food");assert.equal(d.stock,3);
});
test("le passage manuel ne simule aucune promotion ni stock et respecte les dates",()=>{
  const d={...preset("popup","gift"),mode:"promo" as const,ids:[]};
  assert.ok(incompatibilities(d,p).includes("Aucune réduction réelle"));
  assert.deepEqual(incompatibilities(d,p,Date.now(),true),[]);
  const flash={...d,mode:"flash" as const};
  assert.ok(incompatibilities(flash,p).includes("Aucune vente flash active"));
  const now=Date.parse("2026-12-25T12:00:00.000Z");
  assert.deepEqual(incompatibilities(flash,{...p,discount:10,deadline:"2026-12-25T13:00:00.000Z"},now),[]);
});
test("la sélection serveur conserve tous les filtres stricts et la vue publique",async()=>{
 const d={...preset("popup","gift"),ids:[p.id],mode:"manual" as const,category:"Food & Fast Food",stock:2,discount:10,sellers:[p.seller_id],from:"2026-12-25T00:00:00.000Z"};
 let u:URL|undefined;
 const db=createClient("https://example.invalid","local",{global:{fetch:async input=>{u=new URL(String(input));return Response.json([]);}}});
 await selectOffers(db,d);
 assert.ok(u?.pathname.endsWith("/ibx_offers"));assert.equal(u?.searchParams.get("category"),"eq.Food & Fast Food");
 assert.equal(u?.searchParams.get("public_stock"),"gte.2");assert.equal(u?.searchParams.get("discount"),"gte.10");
 await selectOffers(db,{...d,...manualSelectionReset(d)});
 assert.equal(u?.searchParams.get("public_stock"),"gte.1");assert.equal(u?.searchParams.get("id"),"in.("+p.id+")");assert.equal(u?.searchParams.get("category"),null);assert.equal(u?.searchParams.get("deadline"),null);
});
