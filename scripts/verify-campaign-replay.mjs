import {build} from "esbuild";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {preset} from "../app/lib/appearance/model.ts";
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
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const id=randomUUID(), product=randomUUID();
 const {maxViews:_,...legacy}=preset("popup","gift");
 const expired={...legacy,frequency:24,title:"Coffret ancien",id,revision:2,published:true,enabled:true,starts:"2020-01-01T00:00:00Z",ends:"2020-01-02T00:00:00Z",ids:[product],mode:"manual"};
 const active={...expired,id:randomUUID(),title:"Coffret futur",starts:"2090-01-01T00:00:00Z",ends:"2090-01-02T00:00:00Z"};
 const history=[{campaign_id:id,revision:1,created_at:"2020-01-01T00:00:00Z",actor:"local",snapshot:{config:expired,enabled:false,published:false}}];
 const goods=[{id:product,name:"Produit test",image:"/campaigns/studio/gift-box.webp",price:2000,original:3000,choice:false,expires:null,category:"Electronics",seller_id:randomUUID(),public_stock:5,discount:0,sold:0,begins:null,deadline:null}];
 let writes=0;
 await page.route("**/*",async r=>{
  const u=new URL(r.request().url());
  if(u.pathname==="/api/admin/appearance"){
   const body=r.request().postDataJSON();
   if(body?.preview)return r.fulfill({json:{ok:true,data:goods}});
   if(body){writes++;return r.fulfill({status:409,json:{ok:false,error:"Mutation interdite"}});}
   if(u.searchParams.get("picker")==="1")return r.fulfill({json:{ok:true,data:{items:goods,selected:goods,productNames:{[product]:"Produit test"},sellerNames:{}}}});
   return r.fulfill({json:{ok:true,data:{assets:[],campaigns:[expired,active],history}}});
  }
  if(u.pathname.startsWith("/campaigns/")){
    try{return r.fulfill({contentType:u.pathname.endsWith(".mp3")?"audio/mpeg":"image/webp",body:readFileSync("public"+u.pathname)});}catch{return r.fulfill({status:404,body:"absent"});}
  }
  return r.fulfill({contentType:"text/html",body:"<!doctype html><meta charset=utf-8><body></body>"});
 });
 const open=async()=>{await page.goto("http://localhost/?campaign="+id);for(const f of bundle.outputFiles)if(f.path.endsWith(".css"))await page.addStyleTag({content:f.text});for(const f of bundle.outputFiles)if(f.path.endsWith(".js"))await page.addScriptTag({content:f.text});};
 await open();
 const btn=(name)=>page.getByRole("button",{name,exact:true}).first();
 await btn("Rejouer la simulation").waitFor();
 await page.getByText(/Hors période réelle : aperçu visuel/).waitFor();
 await page.waitForTimeout(1000);
 await btn("Rejouer la simulation").click();
 const phone=page.locator("[data-dark]");
 await phone.getByText("Ouvrir le coffret",{exact:true}).click();
 await phone.getByText("Produit test",{exact:true}).first().waitFor();
 await phone.getByText("Ajouter au panier",{exact:false}).first().click();
 await phone.getByText(/Simulation ·/).waitFor();
 await btn("Rejouer").click();
 await phone.getByText("Ouvrir le coffret",{exact:true}).waitFor();
 await phone.getByText("Ouvrir le coffret",{exact:true}).click();
 await phone.getByText("Produit test",{exact:true}).first().waitFor();
 await page.getByText(/^Historique des versions/).click();
 await page.getByText(/^v1 ·/).click();
 await btn("Retirer de l’affichage").click();
 assert.equal(await page.getByText(/^v1 ·/).count(),0);
 await btn("Afficher les versions retirées").click();
 await page.getByText(/^v1 ·/).click();
 await btn("Restaurer dans la liste").click();
 await page.getByText(/^v1 ·/).waitFor();
 await page.getByRole("button",{name:/5 · Programmation/}).click();
 const frequency=page.getByLabel("Fréquence d'affichage du pop-up");
 assert.equal(await frequency.inputValue(),"legacy");
 assert.equal(await page.getByLabel("Délai entre deux vues (h)").inputValue(),"24");
 await frequency.selectOption("opening");
 assert.equal(await frequency.inputValue(),"opening");
 await frequency.selectOption("limit");
 await page.getByLabel("Nombre maximum d’affichages pendant la campagne").fill("5");
 assert.equal(await page.getByLabel("Nombre maximum d’affichages pendant la campagne").inputValue(),"5");
 await btn("Calendrier").click();
 // Invalid drafts may appear under À corriger instead of Expirées; either way only the expired campaign is removable.
 const expiredRow=page.getByRole("button",{name:/Coffret ancien/});
 for(const label of [/Expirées/,/À corriger/]){if(!await expiredRow.isVisible())await page.getByRole("button",{name:label}).first().click();}
 await expiredRow.waitFor();
 await btn("Retirer du calendrier").click();
 assert.equal(await expiredRow.count(),0);
 await page.getByRole("button",{name:/Afficher les campagnes retirées/}).click();
 await expiredRow.waitFor();
 await btn("Restaurer dans le calendrier").click();
 assert.equal(writes,0);assert.deepEqual(errors,[]);
 console.log("OK simulation rejouée deux fois, historique et calendrier masqués/restaurés, aucune écriture.");
}finally{await browser.close();}
