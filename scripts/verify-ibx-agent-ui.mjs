import { build } from "esbuild";
import { mkdirSync } from "node:fs";
import sharp from "sharp";
import tailwind from "tailwindcss";
import postcss from "postcss";
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.IBX_PLAYWRIGHT ||
    "../dist/livraison-tools/node_modules/playwright-core/index.mjs"
);
const contents = `
import {createRoot} from "react-dom/client"
import {Simulator,Sales,Work} from "./app/components/ibx-ai/Agent"
import Action from "./app/components/ibx-ai/IbxAiActionCard"
const bars=[18,12,40,22,55,31,60].map((n,i)=>({date:(i+1)+" déc.",revenue:n*1000,orders:i+2}))
const jobs=[["analyzing","","Analyse de votre demande"],["memory","","Consultation de la mémoire"],["tool","inventory.list","Recherche de produits"],["tool","sales.stats","Analyse de vos ventes"],["writing","","Rédaction en cours"],["tool","account.me","Consultation du compte"]]
createRoot(document.querySelector("main")).render(<div className="mx-auto grid max-w-4xl gap-4 p-4"><header className="text-xl font-bold">IBX AI <small className="text-sm font-normal"> / Démonstration · données fictives</small></header><div className="grid gap-4 sm:grid-cols-2"><Simulator/><div className="grid gap-3"><section className="rounded-2xl bg-white p-4 text-slate-950"><b>Ma boutique · Décembre</b><Sales bars={bars}/></section><div className="rounded-xl bg-white px-3 pb-2 text-gray-900"><Action action={{tool:"chat.send",payload:{conversationId:"abc12345",body:"Bonjour, la commande sera prête demain."},creditEstimate:1}} onApprove={a=>window.approved=a} onReject={()=>{}}/></div></div></div><section className="grid grid-cols-1 gap-1 rounded-xl bg-white p-2 dark:bg-slate-800 sm:grid-cols-3">{jobs.map(([step,tool,label])=><Work key={label} step={step} tool={tool} label={label}/>)}</section></div>)`;
const b = await build({
  stdin: { resolveDir: process.cwd(), contents, loader: "jsx" },
  write: false,
  jsx: "automatic",
  bundle: true,
});
const css = await postcss([
  tailwind({
    darkMode: "class",
    content: [
      { raw: contents+" min-h-screen bg-slate-100 dark:bg-slate-950 dark:text-white", extension: "jsx" },
      "./app/components/ibx-ai/*.jsx",
    ],
  }),
]).process("@tailwind base;@tailwind components;@tailwind utilities;", {
  from: undefined,
});
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
try {
  mkdirSync("docs/ibx-ai", { recursive: true });
  const page = await browser.newPage({ viewport: { width: 930, height: 810 } });
  page.setDefaultTimeout(6000);
  await page.setContent(
    '<meta charset="UTF-8"><main class="min-h-screen bg-slate-100 dark:bg-slate-950 dark:text-white"></main><style>.material-icons{display:none}</style>',
  );
  await page.addStyleTag({ content: css.css });
  await page.addScriptTag({ content: b.outputFiles[0].text });
  for (const [i, n] of [20000, 11000, 10, 5, 10, 30, 4000].entries())
    await page.locator("input").nth(i).fill(String(n));
  assert.match(
    await page
      .locator("output")
      .innerText()
      .then((s) => s.replace(/\s/g, "")),
    /Bénéfice57000/,
  );
  await page.getByText("Ventes ⇄").click();
  await page.getByRole("button", { name: "3 déc. 4" }).click();
  await page.getByText("3 déc. · 4 commandes").waitFor();
  await page
    .locator("textarea")
    .fill(
      "Bonjour, votre commande sera prête demain matin. Merci pour votre confiance.",
    );
  assert.equal(await page.evaluate(() => window.approved), undefined);
  await page.getByText("Confirmer", { exact: true }).click();
  assert.equal(
    (await page.evaluate(() => window.approved)).edit.body,
    await page.locator("textarea").inputValue(),
  );
  const states = () =>
    page.locator("svg").evaluateAll((nodes) => nodes.map((n) => n.innerHTML));
  const before = await states();
  assert.equal(before.length, 6);
  await page.waitForTimeout(250);
  assert((await states()).every((x, i) => x !== before[i]));
  for (const w of [930, 375]) {
    await page.setViewportSize({ width: w, height: 820 });
    if (w === 375)
      await page.evaluate(() => document.documentElement.classList.add("dark"));
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    await sharp(await page.screenshot({ fullPage: true }))
      .webp()
      .toFile("docs/ibx-ai/studio-" + w + ".webp");
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(250);
  const frozen = await states();
  await page.waitForTimeout(200);
  assert.deepEqual(await states(), frozen);
  console.log(
    "OK 6 SVG, reduced motion, simulation, chart, edit before mocked approval, widths 930/375",
  );
} finally {
  await browser.close();
}
