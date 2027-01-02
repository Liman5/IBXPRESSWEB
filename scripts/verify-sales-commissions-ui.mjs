import { build } from "esbuild";
import assert from "node:assert/strict";
const { chromium }=await import(process.env.IBX_PLAYWRIGHT||"../dist/livraison-tools/node_modules/playwright-core/index.mjs");
const bundle=await build({stdin:{resolveDir:process.cwd(),loader:"jsx",contents:`import {createRoot} from "react-dom/client";import Panel from "./app/components/admin/AdminSalesCommissionPanel";createRoot(document.getElementById("root")).render(<Panel/>);`},bundle:true,jsx:"automatic",write:false,outdir:"dist/sales-commission-ui",plugins:[{name:"session",setup(b){b.onResolve({filter:/clientApi/},()=>({path:"session",namespace:"fake"}));b.onLoad({filter:/.*/,namespace:"fake"},()=>({contents:'export const getAccessToken=async()=>"fixture"'}));}}]});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 const page=await browser.newPage({viewport:{width:360,height:740}});let policy={version:1,default_bps:1000,category_bps:{}};let saved=[],stale=false; const errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("dialog",d=>d.accept());
 await page.route("**/*",async route=>{
  if(new URL(route.request().url()).pathname!=="/api/admin/sales-commissions")return route.fulfill({contentType:"text/html",body:'<!doctype html><meta charset="utf-8"><div id="root"></div>'});
  if(route.request().method()==="PUT"){const b=route.request().postDataJSON();saved.push(b);if(stale)return route.fulfill({status:409,json:{ok:false,error:"Les taux ont changé. Rechargez la page."}});policy={version:policy.version+1,default_bps:b.default_bps,category_bps:b.category_bps};return route.fulfill({json:{ok:true,data:{policy}}});}
  return route.fulfill({json:{ok:true,data:{policy,categories:[{value:"phones",label:"Téléphones"},{value:"empty-category",label:"Nouvelle catégorie sans produit"}]}}});
 });
 await page.goto("http://localhost/");
 for(const f of bundle.outputFiles)if(f.path.endsWith(".js"))await page.addScriptTag({content:f.text});
 const global=page.getByLabel("Taux global");
 await global.waitFor();assert.equal(await global.inputValue(),"10");
 await page.getByLabel("Téléphones",{exact:true}).check();await page.getByLabel("Taux Téléphones").fill("5");
 await page.getByLabel("Nouvelle catégorie sans produit",{exact:true}).check();await page.getByLabel("Taux Nouvelle catégorie sans produit").fill("0");
 const save=page.getByRole("button",{name:"Enregistrer les commissions"});await save.click();
 await page.getByText(/Version 2/).waitFor();assert.deepEqual(saved[0],{confirm:true,version:1,default_bps:1000,category_bps:{phones:500,"empty-category":0}});
 await page.getByLabel("Téléphones",{exact:true}).uncheck();await global.fill("12.5");await save.click();await page.getByText(/Version 3/).waitFor();
 assert.deepEqual(saved[1],{confirm:true,version:2,default_bps:1250,category_bps:{"empty-category":0}});
 stale=true;await global.fill("11");await save.click();await page.getByRole("alert").waitFor();assert.match(await page.getByRole("alert").textContent(),/Rechargez la page/);assert.deepEqual(errors,[]);
 console.log("OK admin commissions : taux global, taux 5 %, catégorie vide 0 %, réinitialisation au global, conflit de version");
}finally{await browser.close();}
