// Separate, bounded simulation. Never call real affiliation, order, or wallet mutations.
import { check } from "./appearance/validation";
import type { AffiliateRules } from "./affiliate";
import { quote } from "./affiliate";
export const SAMPLE = { product: "sample", title: "Article fictif de démonstration", price: 10000, image: "" };
export const TEST_TERMS = "Simulation privée IBXpress : les clics, commandes, délais et commissions sont fictifs. Aucun achat, versement, retrait ni partage public n’est réalisé.";
type Product = {product:string; title:string; price:number; image?:string; potential:number};
export type Demo = {
  owner:string; enabled:boolean; config:AffiliateRules; referenceBalance:number;
  stage:"none"|"joined"|"linked"|"clicked"|"ordered"|"validated"|"credited"|"cancelled";
  selected?:Product; createdAt:string;
};
function num(v:unknown,min:number,max:number,name:string,integer=false){
  check(typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max&&(!integer||Number.isInteger(v)),name+" invalide.");
  return v;
}
function strList(v:unknown,field:string,uuid=false):string[]{
  check(Array.isArray(v)&&v.length<=120&&v.every(x=>typeof x==="string"&&x.length>0&&x.length<=100&&(!uuid||/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(x))),field+" invalide.");
  return [...new Set(v as string[])];
}
export function demoConfig(input:any):AffiliateRules{
  return {
    enabled:true,auto_accept:true,version:1,terms:TEST_TERMS,
    window_days:num(input.window_days??7,1,90,"Validité du lien",true),
    delay_days:num(input.delay_days??7,0,180,"Délai de validation",true),
    rate_cap:num(input.rate,0.01,50,"Taux fictif"),
    share:num(input.share,0.01,100,"Part fictive"),
    ceiling:num(input.ceiling??0,0,1000000000,"Plafond fictif",true),
    products:strList(input.products??[],"Produits",true),
    excluded:strList(input.excluded??[],"Exclusions",true),
    categories:strList(input.categories??[],"Catégories"),
    starts:null,ends:null,
  };
}
export function startTest(input:any,owner:string,referenceBalance:number,existing?:Demo):Demo{
  check(!existing?.enabled||existing.owner===owner,"Le mode test appartient à un autre administrateur.");
  check(Number.isSafeInteger(referenceBalance)&&referenceBalance>=0,"Solde de référence indisponible.");
  return {owner,enabled:true,config:demoConfig(input),referenceBalance,stage:"none",createdAt:new Date().toISOString()};
}
export function sampleProduct(config:AffiliateRules):Product{
  // The fictitious sample explicitly bypasses category filters; actual catalog respects them.
  const p={id:"sample",name:SAMPLE.title,image:"",price:SAMPLE.price,category:"",public_stock:1,seller_id:"demo"};
  return {...SAMPLE,potential:quote({...config,products:[],excluded:[],categories:[]},p,config.rate_cap).potential};
}
export function ownTest(demo:Demo|undefined,uid:string):demo is Demo{
  return demo?.enabled===true&&demo.owner===uid;
}
export function advanceTest(demo:Demo,op:string,args:any,product?:Product):Demo{
  check(demo.enabled,"Mode test arrêté.");
  if(op==="test_stop")return {...demo,enabled:false};
  if(op==="test_reset")return {...demo,stage:"none",selected:undefined};
  if(op==="test_join"){check(demo.stage==="none"&&args.accepted===true,"Acceptez les conditions du test.");return {...demo,stage:"joined"};}
  if(op==="test_link"){
    check(demo.stage==="joined"&&product&&Number.isSafeInteger(product.potential)&&product.potential>0,"Choisissez un article de simulation éligible.");
    return {...demo,stage:"linked",selected:product};
  }
  const expected:Record<string,Demo["stage"]>={test_click:"linked",test_order:"clicked",test_validate:"ordered",test_credit:"validated"};
  const next:Record<string,Demo["stage"]>={test_click:"clicked",test_order:"ordered",test_validate:"validated",test_credit:"credited"};
  if(op==="test_cancel"){check(["ordered","validated"].includes(demo.stage),"Aucune commande fictive à annuler.");return {...demo,stage:"cancelled"};}
  check(expected[op]===demo.stage&&demo.selected,"Étape de simulation invalide.");
  return {...demo,stage:next[op]};
}
export function testView(demo:Demo, catalog:Product[]=[]){
  const selected=demo.selected, stage=demo.stage;
  const hasOrder=["ordered","validated","credited","cancelled"].includes(stage);
  const credit=stage==="credited"?selected?.potential??0:0;
  return {active:true,testMode:true,terms:TEST_TERMS,stage,rate:demo.config.rate_cap,share:demo.config.share,
    delay:demo.config.delay_days,days:demo.config.window_days,referenceBalance:demo.referenceBalance,
    fictitiousBalance:demo.referenceBalance+credit,earned:credit,pending:stage==="ordered"?selected?.potential??0:0,
    approved:stage==="validated"?selected?.potential??0:0, cancelled:stage==="cancelled"?selected?.potential??0:0,
    clicks:["clicked","ordered","validated","credited","cancelled"].includes(stage)?1:0,orders:hasOrder?1:0,selected:selected??null,catalog};
}
