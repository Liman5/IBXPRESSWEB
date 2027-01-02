import { build } from "esbuild";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const { chromium } = await import(process.env.IBX_PLAYWRIGHT || "../dist/livraison-tools/node_modules/playwright-core/index.mjs");
const id=randomUUID();
const bundle=await build({
 stdin:{resolveDir:process.cwd(),loader:"jsx",contents:`
 import {createRoot} from "react-dom/client";
 import Board from "./app/components/affiliate/Board";
 createRoot(document.getElementById("root")).render(<Board admin={location.search.includes("admin")}/>);
 `},
 bundle:true,jsx:"automatic",outdir:"dist/affiliate-preprod-ui",write:false,
 plugins:[{name:"mock",setup(b){b.onResolve({filter:/AuthContext|clientApi/},()=>({path:"session",namespace:"demo"}));b.onLoad({filter:/.*/,namespace:"demo"},()=>({contents:'const data={user:{uid:"session"}};export const useAuth=()=>data;export const getAccessToken=async()=>"local"'}));}}]
});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 const page=await browser.newPage({viewport:{width:1100,height:900}});
 page.setDefaultTimeout(12000);
 let recorded=null,privateCalls=0,joined=false;
 const errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("dialog",d=>d.accept());
 const rules={preproduction:true,enabled:false,auto_accept:false,terms:"",version:1,window_days:7,delay_days:0,share:50,rate_cap:10,ceiling:0,products:[],categories:[],excluded:[],starts:null,ends:null};
 const data={rules,rate:10,realRate:10,commissionPolicy:{version:1,default_bps:1000,category_bps:{Electronics:500,Fashion:0}},preproduction:true,canConfigure:true,canPay:false,stats:{hits:0,visitors:0,orders:0,validated:0,conversion:0,pending:0,approved:0,credited:0,cancelled:0,top:[]},members:[],audit:[],sales:[],withdrawals:[]};
 await page.route("**/*",async route=>{
  const u=new URL(route.request().url());
  if(u.pathname==="/api/affiliation/test"){privateCalls++;return route.fulfill({json:{ok:true,data:{active:false}}});}
  if(u.pathname==="/api/affiliation"){
    const body=route.request().postDataJSON();
    if(body){recorded=body;if(body.op==="rules"){Object.assign(rules,body,{version:rules.version+1});} if(body.op==="apply")joined=true;return route.fulfill({json:{ok:true,data:{}}});}
    if(u.searchParams.has("catalog"))return route.fulfill({json:{ok:true,data:{items:[{id,name:"Casque studio",category:"Electronics",price:10000,is_active:true}],stored:[],total:1,limit:30,page:0,categories:[{value:"Electronics",label:"Électronique"},{value:"Fashion",label:"Mode & Vêtements"}]}}});
    if(!u.searchParams.has("admin")){const member={preproduction:true,enabled:true,state:joined?"active":"none",terms:rules.terms,auto:true,version:rules.version,days:30,share:40,delay:0};return route.fulfill({json:{ok:true,data:joined?{...member,stats:data.stats,programmeBalance:0,available:0,library:[],catalog:[{product:id,status:"Éligible",title:"Casque studio",price:10000,stock:5,eligible:true,potential:400,referenceFee:1000,referenceRate:10,actualFeeRate:10,share:40,ceiling:0,image:"/x.webp"}],withdrawals:[],sales:[]}:member}});}
    return route.fulfill({json:{ok:true,data}});
  }
  if(u.pathname.endsWith(".webp"))return route.fulfill({status:404,body:""});
  return route.fulfill({contentType:"text/html",body:'<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0}</style><div id="root"></div>'});
 });
 await page.goto("http://localhost/?admin=1");
 for(const f of bundle.outputFiles)if(f.path.endsWith(".css"))await page.addStyleTag({content:f.text});
 for(const f of bundle.outputFiles)if(f.path.endsWith(".js"))await page.addScriptTag({content:f.text});
 await page.getByRole("heading",{name:"2. Catégories et produits autorisés"}).waitFor();
 await page.getByLabel("Ouvrir le programme",{exact:true}).check();
 await page.getByLabel("Admission automatique",{exact:true}).check();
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
 await page.getByLabel(/Part de la commission attribuée/).fill("40");
 await page.getByLabel(/Validité du lien après le clic/).fill("30");
 await page.getByText("Plafonds et période du programme",{exact:true}).click();
 await page.getByLabel(/Commission maximale par ligne/).fill("");
 const amounts=(await box.innerText()).replace(/\s/g,"");
 assert.match(amounts,/Vendeur\(tauxréel\)90000/);
 assert.match(amounts,/Basepartageable10000/);
 assert.match(amounts,/Affilié4000/);
 assert.match(amounts,/Commissionréelle10000/);
 await page.getByLabel("Catégorie de la vente").selectOption("Electronics");
 assert.match((await box.innerText()).replace(/\s/g,""),/Affilié2000/);
 await page.getByLabel("Catégorie de la vente").selectOption("Fashion");
 assert.match((await box.innerText()).replace(/\s/g,""),/Affilié0/);
 await page.getByLabel("Catégorie de la vente").selectOption("");
 await save.click();
 await page.waitForFunction(()=>document.body.textContent.includes("Modification enregistrée."));
 assert.deepEqual(recorded.categories,["Electronics","Fashion"]);
 assert.deepEqual(recorded.products,[]);
 assert.deepEqual(recorded.excluded,[id]);
 assert.equal(recorded.delay_days,0);
 assert.equal(recorded.share,40);
 assert.equal(recorded.window_days,30);
 assert.equal(recorded.ceiling,0);
 assert.equal(recorded.enabled,true);
 assert.equal(recorded.auto_accept,true);
 assert.match(recorded.terms,/Participation/);
 await page.getByText(/Configuration du programme · version 2/).waitFor();
 assert.equal(await page.getByLabel("Ouvrir le programme",{exact:true}).isChecked(),true);
 await page.getByLabel("Mode & Vêtements",{exact:true}).uncheck();
 await page.getByLabel("Ouvrir le programme",{exact:true}).uncheck();
 await save.click();
 await page.getByText(/Configuration du programme · version 3/).waitFor();
 assert.deepEqual(recorded.categories,["Electronics"]);
 assert.equal(recorded.enabled,false);
 assert.equal(privateCalls,0);
 await page.setViewportSize({width:360,height:740});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),360);
 assert.deepEqual(errors,[]);
 console.log("OK administration préproduction : taux réels par catégorie 10/5/0 %, part 40 %, plafond vide, catégories/exclusion persistées et fermeture, écran 360px sans module privé");
 await page.goto("http://localhost/");
 for(const f of bundle.outputFiles)if(f.path.endsWith(".css"))await page.addStyleTag({content:f.text});
 for(const f of bundle.outputFiles)if(f.path.endsWith(".js"))await page.addScriptTag({content:f.text});
 await page.getByText(/Rejoindre le programme/).waitFor();
 await page.getByRole("checkbox").check();
 await page.getByRole("button",{name:"Activer mon espace"}).click();
 await page.getByRole("heading",{name:/À promouvoir/}).waitFor();
 await page.getByText(/400 F CFA de commission estimée/).waitFor();
 assert.match(await page.locator("main").innerText(),/Non retirable/);
 assert.equal(await page.getByRole("link",{name:/Portefeuille/}).count(),0);
 assert.equal(privateCalls,0);
 assert.deepEqual(errors,[]);
 console.log("OK adhésion explicite, affichage du calcul réel par produit avant partage et solde hors portefeuille");
}finally{await browser.close();}
