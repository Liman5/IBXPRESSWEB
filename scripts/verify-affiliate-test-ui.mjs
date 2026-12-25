import { build } from "esbuild";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const { chromium } = await import(process.env.IBX_PLAYWRIGHT || "../dist/livraison-tools/node_modules/playwright-core/index.mjs");
const id=randomUUID();
const bundle=await build({
 stdin:{resolveDir:process.cwd(),loader:"jsx",contents:`
 import {createRoot} from "react-dom/client";
 import AffiliateTest from "./app/components/affiliate/AffiliateTest";
 createRoot(document.getElementById("root")).render(<AffiliateTest admin identity="session" filters={{}}/>);
 `},
 bundle:true,jsx:"automatic",outdir:"dist/affiliate-picker",write:false,
 plugins:[{name:"mock",setup(b){b.onResolve({filter:/AuthContext|clientApi/},()=>({path:"session",namespace:"demo"}));b.onLoad({filter:/.*/,namespace:"demo"},()=>({contents:'const data={user:{id:"session"}};export const useAuth=()=>data;export const getAccessToken=async()=>"local"'}));}}]
});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 const page=await browser.newPage({viewport:{width:1100,height:900}});
 page.setDefaultTimeout(12000);
 let stage="none",active=false;const operations=[];
 const errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("dialog",d=>d.accept());
 const sample={product:"sample",title:"Article fictif de démonstration",price:10000,potential:500};
 const view=()=>({active,testMode:true,terms:"Simulation privée",stage,rate:10,share:50,delay:7,days:7,referenceBalance:25000,fictitiousBalance:stage==="credited"?25500:25000,earned:stage==="credited"?500:0,pending:stage==="ordered"?500:0,approved:stage==="validated"?500:0,clicks:1,orders:1,selected:["none","joined"].includes(stage)?null:sample,catalog:stage==="joined"?[sample]:[]});
 await page.route("**/*",async route=>{
  const u=new URL(route.request().url());
  if(u.pathname==="/api/affiliation/test"){
    const body=route.request().postDataJSON();
    if(body){
      assert.equal(body.confirm,true);operations.push(body.op);
      if(body.op==="test_activate"){assert.equal(body.rate,10);assert.equal(body.share,50);active=true;stage="none";}
      else if(body.op==="test_stop"){active=false;}
      else {stage=({test_join:"joined",test_link:"linked",test_click:"clicked",test_order:"ordered",test_validate:"validated",test_credit:"credited",test_reset:"none"})[body.op];}
      return route.fulfill({json:{ok:true,data:{active}}});
    }
    return route.fulfill({json:{ok:true,data:view()}});
  }
  assert.notEqual(u.pathname,"/api/affiliation","La simulation ne doit jamais appeler l’API réelle.");
  if(u.pathname.endsWith(".webp"))return route.fulfill({status:404,body:""});
  return route.fulfill({contentType:"text/html",body:'<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0}</style><div id="root"></div>'});
 });
 await page.goto("http://localhost/?admin=1");
 for(const f of bundle.outputFiles)if(f.path.endsWith(".css"))await page.addStyleTag({content:f.text});
 for(const f of bundle.outputFiles)if(f.path.endsWith(".js"))await page.addScriptTag({content:f.text});
 const button=name=>page.getByRole("button",{name,exact:true});
 await button("Activer le mode test affiliation").click();
 await page.getByLabel("J’accepte les conditions de simulation.").check();
 await button("Rejoindre en mode test").click();
 await page.getByRole("button",{name:/Article fictif de démonstration/}).click();
 await button("Simuler un clic").click();
 await button("Simuler une commande payée").click();
 await button("Simuler la livraison et la fin de protection").click();
 await button("Créditer le solde fictif").click();
 await page.getByText(/Test réussi/).waitFor();
 assert.deepEqual(operations,["test_activate","test_join","test_link","test_click","test_order","test_validate","test_credit"]);
 await button("Arrêter le mode test").click();
 await button("Activer le mode test affiliation").waitFor();
 assert.ok(operations.includes("test_stop"));
 assert.deepEqual(errors,[]);
 console.log("OK activation privée, adhésion, clic, commande, livraison, crédit fictif et arrêt ; aucune API réelle");
}finally{await browser.close();}
