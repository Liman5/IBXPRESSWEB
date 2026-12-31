import { build } from "esbuild";
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { initial, rank } from "../app/lib/smart/engine.ts";
import { preview } from "../app/lib/smart/service.ts";
const { chromium } = await import(
  process.env.IBX_PLAYWRIGHT ||
    "../dist/livraison-tools/node_modules/playwright-core/index.mjs"
);
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "jsx",
    contents: `
import {createRoot} from "react-dom/client"
import Center from "./app/components/SmartCenter"
createRoot(document.querySelector("main")).render(<Center/>)`,
  },
  plugins: [
    {
      name: "mock",
      setup(b) {
        b.onResolve({ filter: /marketKit/ }, () => ({
          path: "api",
          namespace: "mock",
        }));
        b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
          contents: "export const request=window.demo",
        }));
      },
    },
  ],
  jsx: "automatic",
  outdir: "dist/ui",
  bundle: true,
  write: false,
});
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
try {
  const page = await browser.newPage({
    viewport: { width: 1320, height: 1024 },
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  page.on("dialog", (d) => d.accept());
  const row = {
    visitors: 124,
    searches: 87,
    missing: 8,
    views: 86,
    impressions: 397,
    clicks: 96,
    carts: 23,
    sales: 7,
    attributed: 2,
    favorites: 11,
    ads: 12,
    volume: 450,
  };
  const make = (axis, label, r) => ({
    ...Object.fromEntries(
      Object.entries(row).map(([k, v]) => [k, Math.round(v * r)]),
    ),
    axis,
    label,
  });
  const current = [
    make("total", "Tous", 1),
    ...[0.12, 0.1, 0.11, 0.15, 0.2, 0.13, 0.19].map((n, i) =>
      make("jour", "2026-12-" + (25 + i), n),
    ),
    ...["Téléphonie", "Mode", "Audio", "Beauté"].map((x, i) =>
      make("catégorie", x, [0.4, 0.3, 0.2, 0.1][i]),
    ),
    make("recherche", "smartphone", 0.4),
  ];
  const pool = ["Smartphone", "Écouteurs", "Baskets", "Smartphone compact"].map(
    (name, i) => ({
      id: String(i),
      name,
      category: i % 3 ? "Mode" : "Téléphonie",
      seller: String(i),
      stock: 5 + i,
      price: 12500 * (i + 1),
      shop: "Boutique " + (i + 1),
      created_at: "2026-12-21",
      free_shipping: true,
      sales: i + 5,
    }),
  );
  const data = {
    current,
    previous: current.map(({ axis, label }) => make(axis, label, 0.8)),
    flags: [],
    testers: [{ buyer: "demo", alias: "Téléphone de démonstration" }],
    resources: {
      timings: { requests: 125, hits: 60, p95: 90, mean: 55 },
      refresh: {
        finished: "Simulation",
        checked: "Simulation",
        duration_ms: 1123,
      },
      profiles: 8,
      accepted: 130,
      retained: 120,
      rejected: 9,
      sizes: { smart_events: { bytes: 504000, indexes: 105000 } },
      annual: { "2026-12": 130 },
    },
    versions: [],
    live: initial,
    pool,
  };
  await page.exposeFunction("demo", (_, b) => {
    if (!b) return data;
    if (b.op === "inspect")
      return {
        name: "Android simulé",
        automatic: false,
        interests: ["favoris"],
        history: [],
        card: {
          title: "Sélection IBXpress",
          body: "Casque audio · 20 000 FCFA",
          path: "/product/exemple",
          image: "",
          topic: "demo",
        },
      };
    if (b.op === "simulate") {
      const products = rank(
        pool,
        [{ product: "0", kind: "cart", at: new Date().toISOString() }],
        "test",
        b.rules,
      );
      return {
        samples: 1,
        products,
        notification: preview(products[0], b.rules, {
          consent: b.consent,
          hour: b.hour,
          week: 0,
          repeat: false,
          times: [],
        }),
      };
    }
    assert.equal(b.op, "draft");
    data.versions = [
      { id: 1, at: new Date().toISOString(), action: "draft", rules: b.rules },
    ];
    return { id: 1 };
  });
  await page.setContent(
    '<meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;background:#f4f6f8;font:14px system-ui}aside{background:#be4600;color:white;padding:8px;text-align:center}</style><aside>IBXpress　 /　 Simulation locale · statistiques fictives</aside><main></main>',
  );
  for (const f of bundle.outputFiles)
    if (f.path.endsWith(".css")) await page.addStyleTag({ content: f.text });
  for (const f of bundle.outputFiles)
    if (f.path.endsWith(".js")) await page.addScriptTag({ content: f.text });
  const btn = (name) => page.getByRole("button", { name, exact: true }).first();
  mkdirSync("docs/smart", { recursive: true });
  const shot = async (name) => {
    await sharp(await page.screenshot({ fullPage: true }))
      .webp({ quality: 89 })
      .toFile("docs/smart/" + name + ".webp");
  };
  await page.getByText("Activité quotidienne").waitFor();
  await shot("centre");
  await btn("Configuration de l’algorithme").click();
  assert.ok(await btn("Activer après simulation").isDisabled());
  await shot("regles");
  await btn("Enregistrer le brouillon").click();
  await page.getByText(/Version 1 enregistrée/).waitFor();
  await btn("Simuler").click();
  await page.getByText("Sélection simulée").waitFor();
  assert.ok(await btn("Activer après simulation").isEnabled());
  await btn("Notifications intelligentes").click();
  await page.locator('select:has(option[value="demo"])').selectOption("demo");
  await btn("Vérifier et actualiser").click();
  await page
    .getByText("Compact · aperçu des règles actives", { exact: true })
    .waitFor();
  await shot("simulation");
  await btn("Performances et ressources").click();
  await shot("ressources");
  await page.setViewportSize({ width: 360, height: 800 });
  await btn("Vue d’ensemble").click();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    360,
  );
  await shot("compact");
  assert.deepEqual(errors, []);
  console.log(
    "OK Centre, simulation, brouillon, activation verrouillée, 360 px",
  );
} finally {
  await browser.close();
}
