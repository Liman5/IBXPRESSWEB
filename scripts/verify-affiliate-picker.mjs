import { build } from "esbuild";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const { chromium } = await import(process.env.IBX_PLAYWRIGHT || "../dist/livraison-tools/node_modules/playwright-core/index.mjs");
const id=randomUUID();
const bundle=await build({
 stdin:{resolveDir:process.cwd(),loader:"jsx",contents:`
 import {createRoot} from "react-dom/client";
 import Board from "./app/components/affiliate/Board";
 createRoot(document.getElementById("root")).render(<Board admin/>);
 `},
 bundle:true,jsx:"automatic",outdir:"dist/affiliate-picker",write:false,
 plugins:[{name:"mock",setup(b){b.onResolve({filter:/AuthContext|clientApi/},()=>({path:"session",namespace:"demo"}));b.onLoad({filter:/.*/,namespace:"demo"},()=>({contents:'const data={user:{uid:"session"}};export const useAuth=()=>data;export const getAccessToken=async()=>"local"'}));}}]
});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 const page=await browser.newPage({viewport:{width:1100,height:900}});
 page.setDefaultTimeout(12000);
 let recorded=null;
 const errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("dialog",d=>d.accept());
 const rules={enabled:false,auto_accept:false,terms:"",version:1,window_days:7,delay_days:0,share:50,rate_cap:10,ceiling:0,products:[],categories:[],excluded:[],starts:null,ends:null};
 const data={rules,rate:10,canConfigure:true,canPay:false,stats:{hits:0,visitors:0,orders:0,validated:0,conversion:0,pending:0,approved:0,credited:0,cancelled:0,top:[]},members:[],audit:[],sales:[],withdrawals:[]};
 await page.route("**/*",async route=>{
  const u=new URL(route.request().url());
  if(u.pathname==="/api/affiliation/test")return route.fulfill({json:{ok:true,data:{active:false}}});
  if(u.pathname==="/api/affiliation"){
    const body=route.request().postDataJSON();
    if(body){recorded=body;return route.fulfill({json:{ok:true,data:{}}});}
    if(u.searchParams.has("catalog"))return route.fulfill({json:{ok:true,data:{items:[{id,name:"Casque studio",category:"Electronics",price:10000,is_active:true}],stored:[],total:1,limit:30,page:0,categories:[{value:"Electronics",label:"Électronique"},{value:"Fashion",label:"Mode & Vêtements"}]}}});
    return route.fulfill({json:{ok:true,data}});
  }
  if(u.pathname.endsWith(".webp"))return route.fulfill({status:404,body:""});
  return route.fulfill({contentType:"text/html",body:'<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0}</style><div id="root"></div>'});
 });
 await page.goto("http://localhost/?admin=1");
 for(const f of bundle.outputFiles)if(f.path.endsWith(".css"))await page.addStyleTag({content:f.text});
 for(const f of bundle.outputFiles)if(f.path.endsWith(".js"))await page.addScriptTag({content:f.text});
 await page.getByRole("heading",{name:"2. Catégories et produits autorisés"}).waitFor();
 const save=page.getByRole("button",{name:"Enregistrer les règles",exact:true});
 await page.getByLabel("Choisir les catégories",{exact:true}).check();
 assert.equal(await save.isDisabled(),true);
 await page.getByLabel("Électronique",{exact:true}).check();
 await page.getByLabel("Mode & Vêtements",{exact:true}).check();
 await page.getByText("Options avancées : limiter ou exclure certains produits",{exact:true}).click();
 await page.getByRole("textbox",{name:"Rechercher dans le catalogue"}).fill("Casque");
 await page.locator("label").filter({hasText:"Casque studio"}).getByRole("checkbox").check();
 await page.getByRole("button",{name:"Insérer les conditions proposées"}).click();
 assert.match(await page.getByRole("textbox",{name:"Conditions approuvées pour la participation"}).inputValue(),/Participation/);
 const box=page.getByText("Répartition d’une vente").locator("..");
 await page.getByLabel(/Montant après remises/).fill("100000");
 assert.match((await box.innerText()).replace(/\s/g,""),/90000/);
 await (await import("sharp")).default(await box.screenshot()).webp().toFile("docs/smart/affiliation.webp");
 await save.click();
 await page.waitForFunction(()=>document.body.textContent.includes("Modification enregistrée."));
 assert.deepEqual(recorded.categories,["Electronics","Fashion"]);
 assert.deepEqual(recorded.products,[]);
 assert.deepEqual(recorded.excluded,[id]);
 assert.equal(recorded.delay_days,0);
 assert.match(recorded.terms,/Participation/);
 await page.setViewportSize({width:360,height:740});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),360);
 assert.deepEqual(errors,[]);
 console.log("OK catégories multiples, exclusion UUID exacte, modèle de conditions, délai zéro et écran 360 px");
}finally{await browser.close();}
