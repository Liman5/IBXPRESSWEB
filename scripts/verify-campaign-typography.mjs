// Rendu du composant réel. La session et le transport sont simulés localement.
const { chromium } = await import(
  process.env.IBX_PLAYWRIGHT ||
    "../dist/livraison-tools/node_modules/playwright-core/index.mjs"
);
import { build } from "esbuild";
import { readFileSync, mkdirSync } from "node:fs";
import sharp from "sharp";
import { templates } from "../app/lib/appearance/model.ts";
import { finishes, lettering } from "../app/lib/appearance/art.ts";
import assert from "node:assert/strict";
mkdirSync("dist/campaign-typography", { recursive: true });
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
        b.onResolve({ filter: /delivery\/clientApi/ }, () => ({
          path: "stub",
          namespace: "stub",
        }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
          contents: "export async function getAccessToken(){return 'isolated'}",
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
try {
  const page = await browser.newPage({
    viewport: { width: 1230, height: 1000 },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(14000);
  const errors = [];
  page.on("pageerror", (e) => {
    console.log(e.stack);
    errors.push(e.message);
  });
  let campaigns = [];
  const catalog = Object.keys(templates.launch)
    .slice(1, 5)
    .map((template, i) => ({
      id: String(i),
      image: "/campaigns/" + template + ".webp",
      name: templates.launch[template],
      price: 10000 + 5000 * i,
      original: 20000 + 5000 * i,
      choice: false,
    }));
  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith("/campaigns/"))
      return r.fulfill({
        contentType: "image/webp",
        body: readFileSync("public" + u.pathname),
      });
    if (u.pathname.startsWith("/api/")) {
      const body = r.request().postDataJSON();
      let data = { assets: [], campaigns, history: [] };
      if(u.searchParams.get("picker")==="1"){
        const items=catalog.map(p=>({...p,category:"Electronics",seller_id:"shop",public_stock:2,discount:50,deadline:null,begins:null,sold:1}));
        data={items,selected:items.filter(p=>(u.searchParams.get("ids")||"").split(",").includes(p.id)),productNames:Object.fromEntries(items.map(p=>[p.id,p.name])),sellerNames:{shop:"Boutique fictive"}};
      } else if (body?.preview || u.searchParams.has("q")) data = catalog;
      else if (body) {
        data = {
          ...body.campaign,
          id: body.id || "local" + campaigns.length,
          revision: 1,
        };
        campaigns.push(data);
      }
      return r.fulfill({ json: { ok: true, data } });
    }
    return r.fulfill({
      contentType: "text/html",
      body: "<!doctype html><html><head><meta charset=utf-8></head><body style='margin:20px;font-family:Arial'></body></html>",
    });
  });
  await page.goto("http://localhost/");
  for (const file of bundle.outputFiles)
    if (file.path.endsWith(".css"))
      await page.addStyleTag({ content: file.text });
  for (const file of bundle.outputFiles)
    if (file.path.endsWith(".js"))
      await page.addScriptTag({ content: file.text });
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const phone = page.locator("[data-dark]");
  await button("Mode rapide").click();
  await phone.waitFor();
  await page.addStyleTag({
    content:
      "[data-dark]{width:360px!important;max-width:none!important;height:800px!important;position:fixed!important;top:0!important;left:0!important;z-index:999;pointer-events:none;border-radius:0!important;box-shadow:none!important}aside{position:relative!important;top:auto!important}main{width:1120px}img{display:block}",
  });
  const chooser=page.getByLabel("Style typographique");
  const options=await chooser.locator("option").evaluateAll(items=>items.map(item=>item.value));
  assert.deepEqual(options,Object.keys(finishes));
  const renders=[];
  const img=phone.locator('[data-layer="title"] img').first();
  for(const [finish,label] of Object.entries(finishes)){
    await chooser.selectOption(finish);
    const expected="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(lettering({title:await page.locator("[data-field=title] input").inputValue(),finish,typeSize:Number(await page.locator("[data-field=typeSize] input").inputValue())}).xml);
    assert.equal((await img.getAttribute("src"))===expected,true,"Typographie incorrecte "+finish);
    await img.evaluate(i=>i.decode());
    const picture=await phone.screenshot({animations:"disabled",scale:"css"});
    const tile=await sharp(picture).resize(216,480).png().toBuffer();
    renders.push({input:tile,left:(renders.length%5)*216,top:Math.floor(renders.length/5)*480});
    console.log(finish,label,"selected and rendered");
  }
  await sharp({create:{width:1080,height:960,channels:3,background:"#141414"}}).composite(renders).webp({quality:90}).toFile("dist/campaign-typography/studio-sheet.webp");
  await button("Enregistrer le brouillon").click();
  await page.getByText("Version enregistrée.").first().waitFor();
  assert.equal(campaigns.at(-1)?.finish,Object.keys(finishes).at(-1));
  assert.equal(errors.length,0);
  console.log("10 real Studio styles; final selection saved in simulated API. Sheet: dist/campaign-typography/studio-sheet.webp");
} finally { await browser.close(); }
