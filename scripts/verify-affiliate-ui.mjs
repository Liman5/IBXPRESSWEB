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
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "jsx",
    contents: `
import {createRoot} from "react-dom/client";
import {Attribution,AffiliateTools} from "./app/components/affiliate/Links";
import Board from "./app/components/affiliate/Board";
const root=createRoot(document.getElementById("root"));
const params=new URLSearchParams(location.search);
root.render(<><Attribution/>{params.has("product")?<AffiliateTools product="${id}"/>:<Board admin={params.has("admin")}/>}</>);`,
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
            'const data={user:{id:"session"}};export const useAuth=()=>data;export const getAccessToken=async()=>"local"',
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
    viewport: { width: 1230, height: 1030 },
  });
  page.setDefaultTimeout(12000);
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (s) => (window.copied = s) },
    });
    Object.defineProperty(navigator, "share", {
      value: async (x) => (window.shared = x.url),
    });
  });
  const rules = {
    enabled: true,
    terms: "Conditions de démonstration uniquement.",
    version: 1,
    window_days: 7,
    delay_days: 7,
    share: 50,
    rate_cap: 10,
    ceiling: 0,
    products: [],
    categories: [],
    excluded: [],
  };
  const data = {
    canConfigure: true,
    canPay: true,
    state: "none",
    version: 1,
    enabled: true,
    auto: true,
    share: 50,
    days: 7,
    delay: 7,
    terms: rules.terms,
    available: 18000,
    sales: [1200, 1400, 2400, 2600, 1800, 2500, 3000, 2200, 2700, 0].map(
      (amount, i) => ({
        item: randomUUID(),
        order_id: "TEST000" + Math.min(9, i + 1),
        affiliate: id,
        created_at: new Date(Date.now() - i * 86400000).toISOString(),
        state:
          i < 2
            ? "pending"
            : i < 4
              ? "approved"
              : i < 9
                ? "credited"
                : "cancelled",
        amount,
        initial: amount || 900,
      }),
    ),
    withdrawals: [],
    members: [
      { uid: id, state: "review", accepted_at: new Date().toISOString() },
    ],
    audit: [],
    rate: 10,
    rules,
    stats: {
      hits: 180,
      visitors: 144,
      orders: 9,
      validated: 7,
      pending: 2600,
      approved: 5000,
      credited: 12200,
      cancelled: 900,
      conversion: 5,
      top: [{ title: "Casque studio", sales: 3, total: 5000 }],
    },
    library: ["tech", "orbit", "beauty", "gold"].map((k, i) => ({
      product: i ? randomUUID() : id,
      link,
      title: [
        "Casque studio",
        "Baskets en cuir",
        "Rituel nacré",
        "Montre prestige",
      ][i],
      image: "/campaigns/" + k + ".webp",
      price: 20000 + i * 10000,
      potential: i === 3 ? 0 : 1000 + i * 500,
      stock: i === 3 ? 0 : 4,
      eligible: i !== 3,
      status: i === 3 ? "Indisponible" : "Éligible",
    })),
  };
  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith("/campaigns/")||u.pathname.startsWith("/benefits/"))
      return r.fulfill({
        body: readFileSync("public" + u.pathname),
        contentType: "image/webp",
      });
    if (u.pathname === "/api/affiliation") {
      const body = r.request().postDataJSON();
      let out = { ...data };
      if (body) {
        calls.push(body.op);
        out = { link };
        if (body.op === "apply") data.state = "active";
        if (body.op === "click")
          out = {
            receipt: id,
            expires: new Date(Date.now() + 3600000).toISOString(),
          };
        if (body.op === "remove")
          data.library = data.library.filter((x) => x.product !== body.product);
      } else if (u.searchParams.has("product"))
        out = { eligible: true, stock: 5, rate: 5, potential: 1000 };
      else if (data.state === "none") delete out.stats;
      return r.fulfill({ json: { ok: true, data: out } });
    }
    return r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;background:#faf8f6}</style><div style="font:13px system-ui;text-align:center;padding:6px;background:#fff0d8">Démonstration locale · données fictives</div><div id="root"></div>',
    });
  });
  const go = async (params) => {
    await page.goto("http://localhost/?" + params);
    for (const f of bundle.outputFiles)
      if (f.path.endsWith(".css")) await page.addStyleTag({ content: f.text });
    for (const f of bundle.outputFiles)
      if (f.path.endsWith(".js")) await page.addScriptTag({ content: f.text });
  };
  const btn = (name) => page.getByRole("button", { name, exact: true }).first();
  const shot = async (name) => {
    await page.waitForTimeout(250);
    await sharp(await page.screenshot({ fullPage: true }))
      .webp({ quality: 91 })
      .toFile("docs/campaigns/" + name + ".webp");
  };
  await go("");
  await page.getByRole("checkbox").check();
  await btn("Activer mon espace").click();
  await btn("Partager").waitFor();
  await shot("affiliation");
  await btn("Partager").click();
  await page.waitForFunction(() => window.shared);
  await btn("Copier").click();
  await page.waitForFunction(() => window.copied);
  assert.equal(
    await page.evaluate(() => window.shared === window.copied),
    true,
  );
  await page.getByPlaceholder("Chercher un produit").fill("Casque");
  await btn("Retirer").click();
  await page.getByText("Mes produits (0)").waitFor();
  await go("product=1&aff=" + link);
  await btn("Copier mon lien d’affiliation").click();
  await btn("Ajouter à mon espace affilié").click();
  await page.getByText("Produit enregistré.").waitFor();
  await go("admin=1");
  await page.locator("summary").first().click();
  await shot("affiliation-admin");
  await page.setViewportSize({ width: 360, height: 740 });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    360,
  );
  for (const op of ["claim", "click", "save", "apply", "remove", "link"])
    assert.ok(calls.includes(op), op);
  assert.deepEqual(errs, []);
  console.log(
    "OK adhésion, clic, attribution, bibliothèque, partage, copie, retrait, administration, largeur 360 px",
  );
} finally {
  await browser.close();
}
