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
    deviceScaleFactor: 3,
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
      if (body?.preview || u.searchParams.has("q")) data = catalog;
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
  await phone.waitFor();
  await page.addStyleTag({
    content:
      "[data-dark]{width:360px!important;max-width:none!important;height:800px!important;position:fixed!important;top:0!important;left:0!important;z-index:999;pointer-events:none;border-radius:0!important;box-shadow:none!important}aside{position:relative!important;top:auto!important}main{width:1120px}img{display:block}",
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
      console.log(kind, k);
    }
  }
  await sharp({
    create: { width: 891, height: 972, channels: 3, background: "#e8e7e6" },
  })
    .composite(proof)
    .webp({ quality: 87 })
    .toFile("docs/campaigns/interactions.webp");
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
