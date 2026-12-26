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
 const goods=[{id:product,name:"Produit test",image:"/campaigns/qa-portrait.svg",price:2000,original:3000,choice:false,expires:null,category:"Electronics",seller_id:randomUUID(),public_stock:5,discount:0,sold:0,begins:null,deadline:null}];
 goods.push(...Array.from({length:23},(_,i)=>({...goods[0],id:randomUUID(),name:"Produit "+(i+2),choice:i===22,image:i===0?"/campaigns/qa-landscape.svg":"/campaigns/qa-portrait.svg"})));
 expired.limit=24;expired.ids=goods.map(x=>x.id);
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
  if(u.pathname==="/campaigns/qa-portrait.svg"||u.pathname==="/campaigns/qa-landscape.svg"){
    const portrait=u.pathname.includes("portrait"), width=portrait?300:600, height=portrait?600:300;
    return r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><rect width="100%" height="100%" fill="#1599d4"/></svg>'});
  }
  if(u.pathname.startsWith("/campaigns/")){
    try{return r.fulfill({contentType:u.pathname.endsWith(".mp3")?"audio/mpeg":u.pathname.endsWith(".wav")?"audio/wav":"image/webp",body:readFileSync("public"+u.pathname)});}catch{return r.fulfill({status:404,body:"absent"});}
  }
  return r.fulfill({contentType:"text/html",body:"<!doctype html><meta charset=utf-8><body></body>"});
 });
 const open=async()=>{await page.goto("http://localhost/?campaign="+id);for(const f of bundle.outputFiles)if(f.path.endsWith(".css"))await page.addStyleTag({content:f.text});for(const f of bundle.outputFiles)if(f.path.endsWith(".js"))await page.addScriptTag({content:f.text});};


 await open();
 const btn=(name)=>page.getByRole("button",{name,exact:true}).first();
 await btn("Rejouer la simulation").waitFor();
 await page.waitForTimeout(1000);
 await btn("Rejouer la simulation").click();
 const phone=page.locator("[data-dark]");
 const backdrop=phone.locator("[data-gift-backdrop]");
 await backdrop.waitFor({state:"visible"});
 assert.equal(await backdrop.evaluate(el=>getComputedStyle(el).pointerEvents),"none");
 const giftLid=phone.locator("[data-gift-lid]"),giftBase=phone.locator("[data-gift-base]");
 await giftLid.evaluate(el=>el.decode());
 await giftBase.evaluate(el=>el.decode());
 assert.equal(await giftLid.getAttribute("src"),"/campaigns/studio/gift-lid.webp");
 assert.equal(await giftBase.getAttribute("src"),"/campaigns/studio/gift-box.webp");
 const lidClosed=await giftLid.boundingBox();
 await phone.getByText("Ouvrir le coffret",{exact:true}).click();
 await page.waitForTimeout(1000);
 const lidMoving=await giftLid.boundingBox();
 assert.ok(lidMoving.y<lidClosed.y-5,JSON.stringify({lidClosed,lidMoving}));
 assert.equal(await giftLid.evaluate(el=>getComputedStyle(el).opacity),"1");
 const feature=phone.locator('[data-role=product]');
 await feature.getByText("Produit test",{exact:true}).waitFor();
 const checkFraming=async()=>{
   const img=feature.locator("img").first();
   await img.evaluate(el=>el.decode());
   const dimensions=await img.evaluate(el=>{const st=getComputedStyle(el);return {natural:el.naturalWidth/el.naturalHeight,rendered:el.offsetWidth/el.offsetHeight,background:st.backgroundColor,padding:st.padding,fit:st.objectFit};});
   assert.ok(Math.abs(dimensions.natural-dimensions.rendered)<.04, JSON.stringify(dimensions));
   assert.equal(dimensions.background,"rgba(0, 0, 0, 0)");
   assert.equal(dimensions.padding,"0px");
   assert.equal(dimensions.fit,"contain");
   assert.equal(await feature.locator("img").count(),1);
 };
 await checkFraming();
 await feature.getByText("Produit 2",{exact:true}).waitFor();
 await checkFraming();
 // Explicit skip to selection avoids waiting through all reveal animations.
 await phone.getByRole("button",{name:"Aller aux articles",exact:true}).click();
 await phone.getByText("23 article(s) sélectionné(s)",{exact:true}).waitFor();
 await phone.evaluate(el=>el.scrollIntoView({block:"center"}));
 await phone.getByRole("button",{name:"Tout désélectionner"}).click();
 await phone.getByText("0 article(s) sélectionné(s)",{exact:true}).waitFor();
 await phone.getByRole("button",{name:/^Produit test/}).first().click();
 await phone.getByRole("button",{name:/^Produit 2 /}).first().click();
 await phone.getByText("2 article(s) sélectionné(s)",{exact:true}).waitFor();
 await phone.getByRole("button",{name:"Voir la fiche · Produit 24",exact:true}).click();
 await phone.getByText(/Article à variantes/).waitFor();
 await phone.getByRole("button",{name:"← Revenir à la sélection",exact:true}).click();
 await phone.getByText("2 article(s) sélectionné(s)",{exact:true}).waitFor();
 await phone.getByRole("button",{name:"Tout sélectionner",exact:true}).click();
 await phone.getByText("23 article(s) sélectionné(s)",{exact:true}).waitFor();
 await phone.evaluate(el=>el.scrollIntoView({block:"center"}));
 const box=await phone.boundingBox();
 await page.mouse.click(box.x+5,box.y+box.height/2);
 await phone.getByText("23 article(s) sélectionné(s)",{exact:true}).waitFor();
 await phone.getByRole("button",{name:"Fermer le pop-up",exact:true}).click();
 await phone.getByText("Accueil",{exact:true}).waitFor();
 assert.equal(writes,0);assert.deepEqual(errors,[]);
 console.log("OK 24 articles affichés, multisélection, variantes, retour fiche et fermeture par croix uniquement.");
}finally{await browser.close();}
