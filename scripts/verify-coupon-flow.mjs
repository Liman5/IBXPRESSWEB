import {build} from "esbuild";
import assert from "node:assert/strict";
const {chromium}=await import("../dist/livraison-tools/node_modules/playwright-core/index.mjs");
const bundle=await build({
 stdin:{resolveDir:process.cwd(),loader:"jsx",contents:'import{createRoot}from"react-dom/client";import{SellerBenefits}from "./app/components/benefits/SellerBenefits";import{BenefitPage}from "./app/components/benefits/Benefits";createRoot(document.getElementById("root")).render(location.search.includes("client")?<BenefitPage/>:<SellerBenefits admin={location.search.includes("admin")}/>);'},
 jsx:"automatic",bundle:true,outdir:"dist/check-coupons",write:false,plugins:[{name:"mock-session",setup(b){
  b.onResolve({filter:/AuthContext|delivery\/clientApi/},()=>({path:"session",namespace:"demo"}));
  b.onLoad({filter:/.*/,namespace:"demo"},()=>({contents:'export const useAuth=()=>({user:{uid:"session"}});export const getAccessToken=async()=>"local"'}));
 }}]
});
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try {
 const page=await browser.newPage({viewport:{width:390,height:820}});
 page.setDefaultTimeout(8000);
 const errors=[],calls=[];
 page.on("pageerror",e=>{errors.push(e.message);console.error(e.message)});
 page.on("dialog",d=>d.accept());
 const products=[{id:"p1",name:"Casque bleu",category:"Audio",price:5000},{id:"p2",name:"Chaussure",category:"Mode",price:10000}];
 const state={products,shops:[{id:"shop1",shop_name:"Boutique test"}],offers:[],promos:[],archivedPromos:[],tickets:[{id:"t1",shop:"Boutique test",label:"Coupon casque",code:"BON10",discount:10,status:"Actif",available:true,products:[products[0]],scope:"Casque bleu",issuer:"seller",visibility:"public"}],count:1};
 await page.route("**/*",async r=>{
  const u=new URL(r.request().url());
  if(u.pathname.startsWith("/api/")){
   if(r.request().method()==="POST"){calls.push(r.request().postDataJSON());return r.fulfill({json:{ok:true,data:{id:"coupon1"}}});}
   return r.fulfill({json:{ok:true,data:u.searchParams.get("view")==="coupon_catalog"?{products}:state}});
  }
  if(u.pathname.startsWith("/benefits/"))return r.fulfill({status:404});
  return r.fulfill({contentType:"text/html",body:'<!doctype html><meta charset=utf-8><style>*{box-sizing:border-box}body{margin:0;font:14px system-ui}button,input{font:inherit}</style><div id="root"></div>'});
 });
 async function go(slot){await page.goto("http://localhost/?"+slot);for(const f of bundle.outputFiles)if(f.path.endsWith(".css"))await page.addStyleTag({content:f.text});else if(f.path.endsWith(".js"))await page.addScriptTag({content:f.text});}
 const btn=name=>page.getByRole("button",{name,exact:true});
 await go("seller");
 await btn("Créer un coupon pour ma boutique").click();
 assert.equal(await btn("Enregistrer le brouillon").isEnabled(),false);
 await btn("Produits choisis").click();
 await page.getByLabel("Sélectionner Casque bleu",{exact:true}).click();
 assert.equal(await btn("Enregistrer le brouillon").isEnabled(),true);
 await page.getByLabel("Retirer Casque bleu",{exact:true}).click();
 assert.equal(await btn("Enregistrer le brouillon").isEnabled(),false);
 await page.getByLabel("Sélectionner Casque bleu",{exact:true}).click();
 await page.getByLabel("Nom du coupon").fill("Coupon test");
 await page.getByLabel("Réduction maximale (%)").fill("10");
 await btn("Visible dans Coupons").click();
 await btn("Publier").click();
 await page.getByText("Coupon enregistré.").waitFor();
 assert.deepEqual(calls.at(-1).offer.product_ids,["p1"]);
 assert.equal(calls.at(-1).offer.scope_mode,"products");
 assert.equal(calls.at(-1).offer.visibility,"public");
 await go("admin");
 await btn("Préparer un coupon IBXpress").click();
 assert.equal(await btn("Enregistrer le brouillon").isEnabled(),false);
 await btn("Boutique test").click();
 await btn("Produits choisis").click();
 await page.getByLabel("Sélectionner Chaussure",{exact:true}).click();
 assert.equal(await btn("Enregistrer le brouillon").isEnabled(),true);
 assert.equal(await btn("Publier").count(),0);
 await btn("Enregistrer le brouillon").click();
 assert.equal(calls.at(-1).offer.seller_id,"shop1");
 assert.deepEqual(calls.at(-1).offer.product_ids,["p2"]);
 assert.equal(calls.at(-1).action,"draft");
 await go("client");
 await page.getByText("BON10",{exact:true}).waitFor();
 assert.equal(await page.getByRole("button",{name:/Créer un coupon/}).count(),0);
 await page.getByLabel("Voir Casque bleu",{exact:true}).waitFor();
 assert.deepEqual(errors,[]);
 console.log("OK parcours réel React avec données fictives : produit sélectionné, désélection bloquée, publication vendeur, brouillon admin et produit client sans bouton de création.");
}finally{await browser.close();}
