import {build} from "esbuild";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {preset} from "../app/lib/appearance/model.ts";
import {incompatibilities} from "../app/lib/appearance/picker.ts";
const {chromium}=await import(process.env.IBX_PLAYWRIGHT || "../dist/livraison-tools/node_modules/playwright-core/index.mjs");
const bundle = await build({
  stdin: {
    contents:
      'import React from "react";import {createRoot} from "react-dom/client";import Studio from "./app/components/admin/appearance/Studio";createRoot(document.body.appendChild(document.createElement("main"))).render(<Studio/>)',
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  outdir: "dist/qa-campaign",
  jsx: "automatic",
  plugins: [
    {
      name: "session",
      setup(b) {
        b.onResolve({ filter: /delivery\/clientApi|AuthContext/ }, () => ({
          path: "stub",
          namespace: "stub",
        }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
          contents: "export const useAuth=()=>({user:{uid:'local'}});export async function getAccessToken(){return 'isolated'}",
        }));
      },
    },
  ],
});
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 page.setDefaultTimeout(15000);
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 const id=randomUUID(),shop=randomUUID(),other=randomUUID();
 const goods=[
 {id:randomUUID(),name:"Téléphone de test",image:"/campaigns/tech.webp",category:"Electronics",seller_id:shop,price:80000,public_stock:3,discount:0,sold:0,begins:null,deadline:null},
 {id:randomUUID(),name:"Meuble de test",image:"/campaigns/home.webp",category:"Home & Furniture",seller_id:other,price:125000,public_stock:5,discount:0,sold:0,begins:null,deadline:null},
 ];
 const campaign={...preset("popup","gift"),id,revision:1,mode:"manual",ids:goods.map(p=>p.id),sellers:[shop],category:"Tout ",from:"2026-12-25T00:00:00.000Z",discount:10};
 let last, writes=0;
 await page.route("**/*",async r=>{
  const u=new URL(r.request().url());
  if(u.pathname==="/api/admin/appearance"){
   const body=r.request().postDataJSON();
   let data={assets:[],campaigns:[campaign],history:[]};
   if(body?.preview){
    last=body.campaign;
    data=goods.filter(p=>!incompatibilities(last,p).length).map(p=>({...p,original:p.price,choice:false,expires:null}));
   }else if(u.searchParams.get("picker")==="1"){
    const ids=(u.searchParams.get("ids")||"").split(",");
    const q=u.searchParams.get("q")||"";
    data={items:goods.filter(p=>p.name.toLowerCase().includes(q.toLowerCase())),selected:goods.filter(p=>ids.includes(p.id)),productNames:Object.fromEntries(goods.map(p=>[p.id,p.name])),sellerNames:{[shop]:"Boutique test A",[other]:"Boutique test B"}};
   }else if(body){writes++;return r.fulfill({status:409,json:{ok:false,error:"test : mutation interdite"}});}
   return r.fulfill({json:{ok:true,data}});
  }
  if(u.pathname.startsWith("/campaigns/")){
    try{return r.fulfill({contentType:u.pathname.endsWith(".mp3")?"audio/mpeg":"image/webp",body:readFileSync("public"+u.pathname)});}catch{return r.fulfill({status:404,body:"absent"});}
  }
  return r.fulfill({contentType:"text/html",body:"<!doctype html><meta charset=utf-8><body></body>"});
 });
 await page.goto("http://localhost/?campaign="+id);
 for(const f of bundle.outputFiles)if(f.path.endsWith(".css"))await page.addStyleTag({content:f.text});
 for(const f of bundle.outputFiles)if(f.path.endsWith(".js"))await page.addScriptTag({content:f.text});
 const btn=(name)=>page.getByRole("button",{name,exact:true}).first();
 await page.getByText("Simulation et publication",{exact:true}).waitFor();
 await btn("Mode rapide").click();
 const picker=page.locator("details").filter({has:page.locator("summary").filter({hasText:"Choisir des articles et vendeurs"})});
 await picker.locator("summary").click();
 await picker.getByRole("button",{name:"Retirer Téléphone de test"}).waitFor();
 const category=page.getByLabel("Catégorie des articles",{exact:false});
 assert.equal(await category.inputValue(),"Tout ");
 assert.match(await category.locator("option:checked").textContent(),/Filtre existant/);
 await category.selectOption("");
 assert.equal(await category.inputValue(),"");
 await page.waitForTimeout(450);
 await category.selectOption("Food & Fast Food");
 assert.equal(await category.inputValue(),"Food & Fast Food");
 await picker.getByText(/Catégorie différente de Food & Fast Food/).first().waitFor();
 await picker.getByText(/Aucune vente flash valable/).first().waitFor();
 await picker.getByRole("button",{name:"Boutique test A ×",exact:true}).waitFor();
 await picker.getByLabel("Recherche par nom").fill("impossible");
 await picker.getByText("Aucun article trouvé pour cette recherche.").waitFor();
 await picker.getByRole("button",{name:"Retirer Meuble de test"}).waitFor();
 await btn("Conserver les articles choisis, retirer les filtres facultatifs").click();
 await page.waitForFunction(()=>document.body.textContent.includes("Filtres facultatifs actifs : Aucun."));
 await page.waitForTimeout(600);
 assert.equal(last.mode,"manual");assert.deepEqual(last.ids,campaign.ids);assert.deepEqual(last.sellers,[]);assert.equal(last.category,"");assert.equal(last.from,"");assert.equal(last.stock,1);
 assert.equal(writes,0);assert.deepEqual(errors,[]);
 console.log("OK Studio réel : filtres incompatibles explicités, noms conservés hors recherche, choix manuels préservés, aucun enregistrement.");
}finally{await browser.close();}
