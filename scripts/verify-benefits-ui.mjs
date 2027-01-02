// Interface réelle, transport et authentification simulés sans connexion distante.
import { build } from "esbuild";
import sharp from "sharp";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const { chromium } = await import(
  process.env.IBX_PLAYWRIGHT ||
    "../dist/livraison-tools/node_modules/playwright-core/index.mjs"
);
const id = randomUUID(),
  link = randomUUID(),
  calls = [];
import { nativeBundle, verifyNative } from "./verify-benefits-native.mjs";
const native = process.argv.includes("--native");
const bundle = native
  ? await nativeBundle()
  : await build({
      stdin: {
        resolveDir: process.cwd(),
        loader: "jsx",
        contents: `
import {createRoot} from "react-dom/client";
import {ProfileBenefits,BenefitPage,Suggestions} from "./app/components/benefits/Benefits";
import {SellerBenefits} from "./app/components/benefits/SellerBenefits";
import {Management} from "./app/components/benefits/Management";
const slot=location.search.slice(1);
createRoot(document.getElementById('root')).render(slot==="profile"?<ProfileBenefits/>:slot==="seller"?<SellerBenefits/>:slot==="admin"?<Management/>:slot==="studio"?<Management assets={[]}/>:slot==="cart"?<Suggestions items={[{productId:"p",quantity:1}]} choose={code=>window.chosen=code}/>:<BenefitPage coins={slot==="coins"}/>);`,
      },
      jsx: "automatic",
      bundle: true,
      outdir: "dist/check-affiliation",
      write: false,
      plugins: [
        {
          name: "session",
          setup(b) {
            b.onResolve({ filter: /AuthContext|delivery\/clientApi/ }, () => ({
              path: "session",
              namespace: "demo",
            }));
            b.onLoad({ filter: /.*/, namespace: "demo" }, () => ({
              contents:
                'const data={user:{uid:"session"}};export const useAuth=()=>data;export const getAccessToken=async()=>"local"',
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

import { defaultTiles, simulateBenefits } from "../app/lib/benefits.ts";
import { mkdirSync } from "node:fs";
mkdirSync("docs/smart/benefits", { recursive: true });
try {
  const page = await browser.newPage({
    viewport: { width: 360, height: 820 },
    deviceScaleFactor: 2,
  });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on("pageerror", (err) => {
    console.error(err.message);
    errors.push(err.message);
  });
  page.on("dialog", (d) => d.accept());
  const goods = ["tech", "orbit", "beauty", "gold"].map((name, i) => ({
    id: String(i),
    category: i < 2 ? "Style" : "Beauté",
    name: [
      "Casque audio",
      "Baskets en cuir",
      "Rituel nacré",
      "Montre prestige",
    ][i],
    image: "/campaigns/" + name + ".webp",
    price: 20000 + i * 5000,
    max: 2000,
    needed: 2000,
    spent: 1250,
    final: 18750 + i * 5000,
  }));
  const tickets = [
    "Sélection audio",
    "Fête de fin d’année",
    "Douceur de soie",
  ].map((label, i) => ({
    id: i,
    label,
    discount: [10, 15, 8][i],
    shop: ["Studio Audio", "IBXpress", "Maison Coton"][i],
    code: ["AUDIO10", "FETE15", "MODE08"][i],
    issuer: i === 1 ? "event" : "seller",
    min_order: [10000, 20000, 8000][i],
    available: true,
    status: "Actif",
    end_date: "2026-12-31",
    stack: false,
    saved: i === 1,
  }));
  const state = {
    cards: defaultTiles,
    count: 3,
    member: false,
    active: true,
    canClaim: true,
    claimed: false,
    day: 4,streak:4,available:30,zone:'UTC',nextDate:'2027-01-01',
    week: [10, 15, 20, 25, 30, 40, 55],
    balance: 1250,
    history: [],
    expiry: 60,
    tickets,
    goods,
    products: goods,
    promos: [],
    offers: [],
    version: 1,
  };
  let bytes = 0,
    offline = false;
  const calls = [];
  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (/^\/(campaigns|benefits)\//.test(u.pathname)) {
      const body = readFileSync("public" + u.pathname);
      bytes += body.length;
      return r.fulfill({ body, contentType: "image/webp" });
    }
    if (u.pathname.startsWith("/api/")) {
      if (offline) return r.abort("failed");
      if (u.searchParams.get("view") === "settings")
        return r.fulfill({
          json: {
            ok: true,
            data: {
              rules: {
                unit: "1000",
                maximum: "5000",
                share: "50",
                budget: "100000",
                limit: "3000",
                week: "10,15,20,25,30,40,55",
                expiry: "60",
                priority: "best",
              },
              offers: [
                {
                  id,
                  label: "Sélection audio",
                  status: "Participation",
                  scope: "Casque audio",
                  budget: 40000,
                },
              ],
              events: [],
              anomalies: [],
              version: 1,
            },
          },
        });
      const x = r.request().postDataJSON();
      let data = state;
      if (x) {
        calls.push(x.op);
        if (x.op === "simulate")
          data = simulateBenefits(
            x.rules,
            x,
            {
              discount: 10,
              max_uses: 20,
              used: 0,
              spent: 0,
              budget: 40000,
              cap: 2000,
            },
            { ...goods[0], discount: 0 },
          );
        if (x.op === "collect") tickets[x.id].saved = true;
        if (x.op === "daily") {
          state.balance += 30;
          state.claimed = true;state.streak=5;
          state.canClaim = false;
          data = { earned: 30 };
        }
        if (x.op === "suggest") data = [{ code: "AUDIO10", amount: 2000 }];
        if (x.op === "estimate")
          data = {
            rows: [{ ...goods[0], max: 2000, fee: 1800, net: 16200 }],
            rate: 10,
            budget: 40000,
          };
      }
      return r.fulfill({ json: { ok: true, data } });
    }
    return r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;background:#fffbf3;font:14px system-ui}button,input{font:inherit}#root{padding:5px}select{max-width:100%}</style><div style="text-align:center;background:#563919;color:white;padding:5px;font-size:11px">IBXpress · Simulation locale · données fictives</div><div id="root"></div>',
    });
  });
  const go = async (name) => {
    await page.goto("http://localhost/?" + name);
    for (const f of bundle.outputFiles)
      if (f.path.endsWith(".css")) await page.addStyleTag({ content: f.text });
    for (const f of bundle.outputFiles)
      if (f.path.endsWith(".js")) await page.addScriptTag({ content: f.text });
  };
  const shot = async (name, fullPage = false) => {
    await page.waitForTimeout(450);
    await sharp(await page.screenshot({ fullPage }))
      .webp({ quality: 90 })
      .toFile("docs/smart/benefits/" + name + ".webp");
  };
  const btn = (name) => page.getByRole("button", { name, exact: true }).first();
  const start = performance.now();
  await go("profile");
  await page.getByText("3 disponibles").waitFor();
  console.log(
    "Profil simulé, montage et réponse locale en ms",
    Math.round(performance.now() - start),
  );
  if (native) await verifyNative({ page, go, shot, errors });
  else {
    await page.waitForTimeout(300);
    await sharp(
      await page.screenshot({ clip: { x: 0, y: 0, width: 360, height: 128 } }),
    )
      .webp({ quality: 94 })
      .toFile("docs/smart/benefits/cartes.webp");
    const meter = await page.evaluate(async () => {
      const t = performance.now();
      let n = 0;
      while (performance.now() - t < 1500) {
        await new Promise((r) => requestAnimationFrame(r));
        n++;
      }
      return {
        frames: n,
        animations: document.getAnimations().length,
        heap: performance.memory.usedJSHeapSize,
        width: document.documentElement.scrollWidth,
      };
    });
    console.log({ bytes, meter });
    assert.ok(meter.animations > 0);
    await page.evaluate(() => {
      document.body.style.height = "2400px";
      window.scrollTo(0, 1000);
    });
    await page.waitForFunction(() => document.getAnimations().length === 0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => document.getAnimations().length > 0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    await go("coins");
    await page.getByText("Casque audio").waitFor();
    for(let day=1;day<=7;day++)await page.getByText("Jour "+day,{exact:true}).waitFor();
    await shot("coins", true);
    await btn("Récolter mes pièces").click();
    await page.getByText("Récolté aujourd’hui").waitFor();
    await btn("Petits prix").click();
    await go("coupons");
    await page.getByText("AUDIO10").waitFor();
    await shot("coupons", true);
    await btn("Récolter").click();
    await btn("Mes coupons").click();
    await page.getByText("AUDIO10").waitFor();
    await page.setViewportSize({ width: 320, height: 720 });
    await page.emulateMedia({ colorScheme: "dark" });
    await go("coins");
    await page.getByText("Casque audio").waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      320,
    );
    await shot("compact", true);
    offline = true;
    await go("coupons");
    await btn("Actualiser").waitFor();
    assert.equal(await page.getByText("AUDIO10").count(), 0);
    offline = false;
    await btn("Actualiser").click();
    await page.getByText("AUDIO10").waitFor();
    await page.setViewportSize({ width: 360, height: 820 });
    await page.emulateMedia({ colorScheme: "light" });
    await go("cart");
    await page.getByText(/AUDIO10/).click();
    assert.equal(await page.evaluate(() => window.chosen), "AUDIO10");
    await go("seller");
    await btn("Créer un coupon pour ma boutique").click();
    const fill = (key, v) =>
      page.getByLabel(key, { exact: false }).first().fill(v);
    await fill("Nom du coupon", "Sélection audio");
    await fill("Réduction maximale", "10");
    await fill("Nombre maximal", "20");
    await fill("Minimum d’achat", "10000");
    await btn("Visible dans Coupons").click();await btn("Toute la boutique").click();
    await shot("vendeur", true);
    await btn("Enregistrer le brouillon").click();
    await page.getByText("Coupon enregistré.").waitFor();
    await btn("IBX Coins").click();
    await btn("Préparer une offre").click();
    await fill("Nom de l’offre", "Sélection audio");
    await fill("Réduction maximale", "10");
    await fill("Nombre maximal", "20");
    await fill("Plafond", "2000");
    await fill("Budget total", "40000");
    await fill("Date de début", "2026-12-25");
    await fill("Date de fin", "2027-12-31"); await btn("Produits choisis").click();
    await page.getByText("Casque audio").first().click();
    await page.getByText(/Budget engagé/).waitFor();
    await shot("participation", true);
    await page.setViewportSize({ width: 980, height: 870 });
    await go("studio");
    await page.locator("summary").click();
    await page.getByText("IBX Coins", { exact: true }).first().waitFor();
    await shot("studio", true);
    await btn("Valider les mini-cartes").click();
    await page.getByText("Enregistrement effectué.").waitFor();
    await go("admin");
    await page.locator("summary").first().click();
    await page.getByText(/Options avancées · valeur/).click();await page.getByLabel("Offre à comparer").selectOption(id);
    await fill("Nombre de pièces pour estimation", "1250");
    await fill("Réduction coupon estimée", "500");
    await btn("Comparer les économies").click();
    await page.getByText(/18750 FCFA/).waitFor();
    assert.ok(!calls.includes("settings"));
    await shot("administration", true);
    assert.deepEqual(errors, []);
    console.log("OK", calls);
  }
} finally {
  await browser.close();
}
