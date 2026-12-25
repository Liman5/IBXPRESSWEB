import { test } from "node:test";
import assert from "node:assert/strict";
import { offerTerms } from "../../app/lib/benefits";
const A="00000000-0000-4000-8000-000000000001", B="00000000-0000-4000-8000-000000000002", C="00000000-0000-4000-8000-000000000003";
const goods=[{id:A,name:"A",category:"Audio",price:1000},{id:B,name:"B",category:"Mode",price:2000}];
const base={product_ids:[],category:"",discount:"10",cap:"",max_uses:""};
test("un choix explicite de produits ne peut pas devenir une offre boutique entière",()=>{
  assert.throws(()=>offerTerms({...base,scope_mode:"products"},goods,false),/Choisissez/);
  assert.throws(()=>offerTerms({...base,scope_mode:""},goods,false),/Choisissez/);
  assert.throws(()=>offerTerms({...base,scope_mode:"all",product_ids:[A]},goods,false),/Choisissez/);
  assert.throws(()=>offerTerms({...base,scope_mode:"category"},goods,false),/Choisissez/);
  assert.deepEqual(offerTerms({...base,scope_mode:"all"},goods,false).targets,[]);
});
test("seuls les produits réellement liés à la boutique peuvent être associés",()=>{
  assert.deepEqual(offerTerms({...base,scope_mode:"products",product_ids:[A,B]},goods,false).targets,[A,B]);
  assert.deepEqual(offerTerms({...base,scope_mode:"category",category:"Audio"},goods,false).targets,[A]);
  assert.throws(()=>offerTerms({...base,scope_mode:"products",product_ids:[A,C]},goods,false),/introuvable/);
  assert.throws(()=>offerTerms({...base,scope_mode:"category",category:"Inconnue"},goods,false),/introuvable/);
});
