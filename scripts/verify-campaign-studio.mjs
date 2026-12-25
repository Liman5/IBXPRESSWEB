// Rendu du composant réel. La session et le transport sont simulés localement.
const { chromium } = await import(
  process.env.IBX_PLAYWRIGHT ||
    "../dist/livraison-tools/node_modules/playwright-core/index.mjs"
);
import { build } from "esbuild";
import { readFileSync, mkdirSync } from "node:fs";
import sharp from "sharp";
import { templates, sections } from "../app/lib/appearance/model.ts";
import assert from "node:assert/strict";
mkdirSync("docs/campaigns/posters", { recursive: true });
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
try {
  const page = await browser.newPage({
    viewport: { width: 1230, height: 1000 },
    deviceScaleFactor: process.argv.includes("--video")?2:3,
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
  const loaded = new Map();
  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith("/campaigns/")) loaded.set(u.pathname,readFileSync("public"+u.pathname).length);
    if (u.pathname.startsWith("/campaigns/"))
      return r.fulfill({
        contentType: u.pathname.endsWith(".mp3")?"audio/mpeg":"image/webp",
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
  await page.evaluate(()=>performance.mark('mount'));
  for (const file of bundle.outputFiles)
    if (file.path.endsWith(".js"))
      await page.addScriptTag({ content: file.text });
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const phone = page.locator("[data-dark]");
  if(process.argv.includes("--perf")){
    await button("Mode rapide").click();
    await page.emulateMedia({reducedMotion:"no-preference"});
    await button(templates.launch.orbit).click();
    await button("Rejouer").click();
    await page.waitForFunction(()=>document.getAnimations().length>0);
    const sample=await page.evaluate(async()=>{
      const frames=[];
      const start=performance.now();
      let before=start;
      while(before-start<2500){
        const time=await new Promise(resolve=>requestAnimationFrame(resolve));
        if(time>before)frames.push(time-before);
        before=time;
        window.scrollTo(0,300*(1-Math.cos((time-start)/400)));
      }
      const elapsed=before-start;
      return {elapsed,frames:frames.length,fps:Math.round(frames.length*1000/elapsed),p95:frames.sort((a,b)=>a-b)[Math.floor(frames.length*.95)],heap:performance.memory?.usedJSHeapSize}
    });
    console.log("Animation et défilement Chrome",sample);
    assert.deepEqual(errors,[]);
    await browser.close();
    process.exit(0);
  }
  if(process.argv.includes("--video")){
    // Capture local simulator only, using Playwright's controlled clock.
    await button("Mode rapide").click()
    await page.emulateMedia({reducedMotion:"no-preference"})
    await page.addStyleTag({content:"[data-dark]{width:360px!important;max-width:none!important;height:800px!important;position:fixed!important;top:0!important;left:0!important;z-index:999;pointer-events:none;border-radius:0!important;box-shadow:none!important}aside{position:relative!important;top:auto!important;overflow:visible!important;max-height:none!important} [data-dark]::after{position:absolute;bottom:2px;left:50%;transform:translateX(-50%);content:'SIMULATION';letter-spacing:2px;font-size:9px;background:#170d15ad;color:white;padding:1px 10px;border-radius:15px;pointer-events:none}"})
    const act=async label=>button(label).evaluate(e=>e.click())
    await act(templates.launch.orbit)
    await page.clock.install()
    await page.clock.pauseAt(new Date(Date.now()+1500))
    const shots="dist/studio-movie/"
    mkdirSync(shots,{recursive:true})
    let frame=0
    async function take(n){
      for(let i=0;i<n;i++){
        await page.clock.runFor(50)
        await page.evaluate(async()=>{
          const frame=document.querySelector('[data-dark]')
          await Promise.all([...frame.querySelectorAll("img")].map(x=>x.decode().catch(()=>{})))
          for(const a of frame.getAnimations({subtree:true})){
           if(a.ibx==null){a.pause();a.ibx=0}
           a.currentTime=a.ibx;a.ibx+=50
          }
        })
        await page.screenshot({clip:{x:0,y:0,width:360,height:800},path:shots+String(frame++).padStart(4,"0")+".jpg",quality:94,type:"jpeg"})
      }
    }
    await act("Rejouer");await take(49)
    await act(sections.popup);await act(templates.popup.gift)
    await page.clock.runFor(600)
    await act("Rejouer");await take(30)
    await act("Ouvrir le coffret");await take(88)
    await page.evaluate(()=>{document.querySelector('[data-dark] button[aria-pressed="true"]')?.click()})
    await take(8)
    await page.evaluate(()=>{const box=document.querySelector('[data-dark]>div');box.scrollTop=box.scrollHeight})
    await take(17)
    await phone.getByText(/Ajouter au panier/).last().evaluate(e=>e.click())
    await page.evaluate(()=>{document.querySelector('[data-dark]>div').scrollTop=0})
    await take(48)
    assert.deepEqual(errors,[])
    console.log("12 s de simulation · 240 images")
    await browser.close()
    process.exit(0)
  }
  if(process.argv.includes("--edit")){
    await button("Mode rapide").waitFor()
    const mount=await page.evaluate(()=>Math.round(performance.measure('dashboard','mount').duration))
    const capture=async name=>{await page.waitForTimeout(350);await sharp(await page.screenshot({scale:"css"})).webp({quality:88}).toFile("docs/campaigns/"+name+".webp")}
    await page.setViewportSize({width:1440,height:1024})
    await capture("dashboard")
    console.log({mount,files:loaded.size,bytes:[...loaded.values()].reduce((a,b)=>a+b,0),heap:await page.evaluate(()=>performance.memory?.usedJSHeapSize)})

    await button("Calendrier").click()
    await page.locator('input[type="datetime-local"]').first().fill("2027-03-05T19:00")
    await capture("calendar")
    await button("Aujourd’hui").click()
    await button("Mode rapide").click()
    await button(templates.launch.orbit).click()
    await page.locator('[data-field=duration] input').fill("10000")
    await button("Rejouer").click()
    await page.getByText("Passer · 10 s").waitFor()
    await page.getByText("Passer · 9 s").waitFor()
    await button("Pause").click()
    const current=await phone.locator("[data-skip]").textContent()
    await page.waitForTimeout(1100);assert.equal(await phone.locator("[data-skip]").textContent(),current)
    await phone.locator("[data-skip]").click()
    await phone.getByText("Accueil").waitFor()
    await button("Rejouer").click()
    await button("Studio graphique").click()
    const title=page.locator('[data-edit="true"] [data-layer="title"]')
    await title.scrollIntoViewIfNeeded()
    const rect=await title.boundingBox(),before=await title.getAttribute("style")
    await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2)
    await page.mouse.down()
    await page.mouse.move(rect.x+rect.width/2+3,rect.y+rect.height/2-62,{steps:10})
    await page.mouse.up()
    const after=await title.getAttribute("style")
    assert.notEqual(after,before)
    await page.getByTitle("Annuler",{exact:true}).click()
    assert.equal(await title.getAttribute("style"),before)
    await page.getByTitle("Rétablir").click()
    assert.equal(await title.getAttribute("style"),after)
    await page.getByTitle("Dupliquer le calque").click()
    assert.equal(await page.locator('[data-edit="true"] [data-layer]').count(),4)
    await page.getByTitle("Supprimer le calque").click()
    await page.evaluate(()=>window.scrollTo(0,285))
    await capture("editor")
    await button("Logo IBXpress").click()
    await button("Personnaliser").click()
    const mark = phone.locator('[data-layer="logo"] img')
    await page.getByLabel("Nom affiché").fill("IBXstudio")
    await button("Dégradé du fond").click()
    assert.match(decodeURIComponent(await mark.getAttribute("src")),/linearGradient/)
    assert.equal(await mark.getAttribute("alt"),"IBXstudio")
    await capture("logo")
    await button("Fond transparent").click()
    assert.doesNotMatch(decodeURIComponent(await mark.getAttribute("src")),/<rect/)
    await page.getByTitle("Afficher ou masquer").click()
    assert.equal(await mark.count(),0)
    await page.getByTitle("Afficher ou masquer").click()
    await button("Restaurer IBXpress").click()
    assert.equal(await mark.getAttribute("alt"),"IBXpress")
    await page.getByTitle("Supprimer le calque").click()
    assert.equal(await mark.count(),0)
    await page.getByTitle("Annuler",{exact:true}).click()
    assert.equal(await mark.count(),1)
    await button("3 · Animations et audio").click()
    await button("+ Scène").click()
    await page.locator('[data-field=sceneName] input').fill("Plan matière")
    await page.locator('[data-field=sceneMs] input').fill("1600")
    await page.getByTitle("Copier la scène").click()
    await page.getByTitle("Supprimer la scène").click()
    await button("6 · Simulation et publication").click()
    await button("Enregistrer le brouillon").click()
    await page.getByText("Version enregistrée.").first().waitFor()
    assert.equal(campaigns[0].studio.scenes.length,2)
    assert.equal(campaigns[0].duration,11600)
    assert.equal(campaigns[0].studio.scenes[1].name,"Plan matière")
    await button(sections.popup).click()
    await page.locator('[data-field=title] input').fill("Coffret de décembre")
    await button("Publier et activer").click()
    await page.locator('[data-field=ends][data-error=true]').waitFor()
    assert.equal(await page.locator('[data-field=title] input').inputValue(),"Coffret de décembre")
    await page.locator('[data-field=ends] input').fill("2028-12-25T18:00")
    await button("Studio graphique").click()
    await button("3 · Animations et audio").click()
    await page.locator('[data-field=sceneName] input').fill("")
    await button("6 · Simulation et publication").click()
    await button("Enregistrer le brouillon").click()
    await page.locator('[data-field=sceneName][data-error=true]').waitFor()
    await page.locator('[data-field=sceneName] input').fill("Entrée du coffret")
    await page.evaluate(()=>window.scrollTo(0,310))
    await capture("sequence")
    await button("Activer le son").click()
    await button("Rejouer").click()
    await phone.getByText("Ouvrir le coffret").click()
    await phone.locator('[data-role=product]').waitFor()
    await phone.locator('[data-role=deal]').waitFor()
    await phone.getByText("Ajouter au panier",{exact:false}).first().click()
    await phone.getByText(/Simulation ·/).waitFor()
    assert.equal(campaigns.length,1)
    assert.deepEqual(errors,[])
    console.log("OK calendrier, 10 s, pause, passer, déplacement, annuler/rétablir, calques, scènes, durée, validation ciblée, séquence, simulation sans écriture")
    await browser.close()
    process.exit(0)
  }
  await button("Mode rapide").click();await phone.waitFor();
  await page.addStyleTag({
    content:
      "[data-dark]{width:360px!important;max-width:none!important;height:800px!important;position:fixed!important;top:0!important;left:0!important;z-index:999;pointer-events:none;border-radius:0!important;box-shadow:none!important}aside{position:relative!important;top:auto!important;max-height:none!important;overflow:visible!important}[data-skip]{display:none!important}main{width:1120px}img{display:block}",
  });
  let sheet = [];
  if (process.argv.includes("--render")) {
    for (const [key, label] of Object.entries(templates.launch)) {
      await button(label).click();
      await page.locator('[data-scene="' + key + '"]').waitFor();
      await phone
        .locator("img")
        .evaluateAll((xs) => Promise.all(xs.map((x) => x.decode())));
      const path = "docs/campaigns/posters/" + key + ".webp";
      const buf = await phone.screenshot({ animations: "disabled" });
      const meta = await sharp(buf).webp({ quality: 90 }).toFile(path);
      assert.equal(meta.width, 1080);
      assert.equal(meta.height, 2400);
      sheet.push({
        input: await sharp(path).resize(216, 480).png().toBuffer(),
        left: (sheet.length % 5) * 216,
        top: Math.floor(sheet.length / 5) * 480,
      });
      console.log(key, meta.width, meta.height, meta.size);
    }
    await sharp({
      create: { width: 1080, height: 960, channels: 3, background: "black" },
    })
      .composite(sheet)
      .webp({ quality: 88 })
      .toFile("docs/campaigns/posters.webp");
  }
  await page.addStyleTag({
    content: "[data-dark]{position:relative!important;pointer-events:auto}",
  });
  await button("Enregistrer le brouillon").click();
  await page.getByText("Version enregistrée.").first().waitFor();
  await button("Dupliquer").click();
  await button("Enregistrer le brouillon").click();
  await page.waitForTimeout(150);
  assert.equal(campaigns.length, 2);
  await page.addStyleTag({
    content:
      "main{width:auto} [data-dark]{width:100%!important;height:auto!important;max-width:310px!important;border-radius:30px!important}",
  });
  await button("Nouvelle").click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: "dist/campaign-panel.png", scale: "css" });
  await sharp("dist/campaign-panel.png")
    .webp()
    .toFile("docs/campaigns/studio.webp");
  let proof = [];
  const panels = {popup:[], festive:[], widget:[]};
  for (const kind of ["popup", "festive", "widget"]) {
    await button(sections[kind]).click();
    for (const [k, label] of Object.entries(templates[kind])) {
      await button(label).click();
      let before;
      if (kind !== "festive") {
        await page
          .locator('[data-scene="' + k + '"]')
          .first()
          .waitFor();
        if (["gift", "wheel", "scratch"].includes(k)) {
          await page.waitForTimeout(670);
          before = await phone.screenshot({
            scale: "css",
            animations: "disabled",
          });
        }
        if (["gift", "wheel", "scratch", "confetti"].includes(k))
          await button(
            k === "wheel"
              ? "Faire tourner"
              : k === "scratch"
                ? "Révéler sans gratter"
                : "Ouvrir le coffret",
          ).click();
        await phone.locator("del").first().waitFor();
        if (kind === "popup")
          await phone.locator("button[aria-pressed=true]").first().click();
        if (kind === "widget")
          await phone.getByText("Sous la recherche").first().click();
      } else await page.locator('[data-kind="' + k + '"]').waitFor();
      if (
        [
          "gift",
          "wheel",
          "scratch",
          "bundle",
          "lantern",
          "snow",
          "cyber",
          "festival",
        ].includes(k)
      ) {
        const shot =
          before ??
          (await phone.screenshot({
            scale: "css",
            animations: "disabled",
          }));
        proof.push({
          input: await sharp(shot).resize(216, 480).png().toBuffer(),
          left: (proof.length % 4) * 225,
          top: Math.floor(proof.length / 4) * 492,
        });
      }
      const art=phone.locator('[data-kind="'+kind+'"][data-edit="false"]').first()
      await art.locator('img').evaluateAll(xs=>Promise.all(xs.map(x=>x.decode())))
      const tile = await art.screenshot({animations:"disabled"})
      const pos=panels[kind].length
      const square=kind==="popup"
      panels[kind].push({
        input:await sharp(tile).resize(square?256:600).png().toBuffer(),
        left:square?(pos%5)*266:kind==="festive"?685:12,
        top:square?Math.floor(pos/5)*266:545+pos*195+(kind==="festive"?65:0)
      })
      console.log(kind, k);
    }
  }
  await sharp({
    create: { width: 891, height: 972, channels: 3, background: "#e8e7e6" },
  })
    .composite(proof)
    .webp({ quality: 87 })
    .toFile("docs/campaigns/interactions.webp");
  await sharp({create:{width:1320,height:1520,channels:3,background:"#f4efea"}})
    .composite(Object.values(panels).flat()).webp({quality:91})
    .toFile("docs/campaigns/details.webp")
  await button("Sombre").click();
  assert.equal(await phone.getAttribute("data-dark"), "true");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await button(sections.launch).click();
  await button(templates.launch.tech).click();
  await page.waitForFunction(() => document.getAnimations().length > 0);
  await page.setViewportSize({ width: 360, height: 760 });
  await page.evaluate(() => (document.body.style.margin = "0"));
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    360,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Aperçus, duplication, sélection, placement, modes sombre et animé, largeur 360 px OK",
  );
} finally {
  await browser.close();
}
