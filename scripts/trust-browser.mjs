// Rendu des composants réels, transports simulés et toutes les requêtes interceptées.
import { initial } from "../app/lib/trust/settings.ts";
import postcss from "postcss";
import tailwind from "tailwindcss";
import autoprefixer from "autoprefixer";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const { chromium } = createRequire(resolve("dist/trust-lab/package.json"))(
  "playwright-core",
);
const id = "aaaabbbb-1111-4444-8888-111122223333";
const now = new Date().toISOString();
const { css } = await postcss([
  tailwind("./tailwind.config.js"),
  autoprefixer,
]).process(readFileSync("app/index.css", "utf8"), { from: "app/index.css" });
const JS = (
  await build({
    stdin: {
      contents: `
import {beginWithdrawal} from "./app/lib/wallet/withdrawalAttempt"
window.beginWithdrawal=beginWithdrawal
import {createRoot} from "react-dom/client"
import Wallet from "./app/wallet/page"
import Settings from "./app/admin/trust/settings/page"
import Reader from "./app/trust/page"
import AdminLegal from "./app/admin/trust/page"
import Mediate from "./app/trust/mediation/page"
import Protect from "./app/trust/protection/page"
import Packing from "./app/trust/packing/page"
import Review from "./app/admin/trust/review/page"
const Current=({"/wallet":Wallet,"/admin/trust":AdminLegal,"/admin/trust/settings":Settings,"/trust/mediation":Mediate,"/trust/protection":Protect,"/trust/packing":Packing,"/admin/trust/review":Review})[location.pathname]||Reader
createRoot(document.getElementById("root")).render(<Current/>)`,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    jsx: "automatic",
    bundle: true,
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "local",
        setup(b) {
          b.onResolve(
            { filter: /\/(MainLayout|supabaseClient|delivery\/clientApi)$/ },
            (args) => ({ path: args.path, namespace: "wallet" }),
          );
          b.onLoad({ filter: /.*/, namespace: "wallet" }, () => ({
            contents:
              'export default function Stub({children}){return children};export const supabase=null;export const getAccessToken=async()=>"local"',
          }));
          b.onResolve(
            {
              filter:
                /^(next\/link|@\/app\/lib\/(chat\/realtime|auth\/accessToken))$/,
            },
            (args) => ({ path: args.path, namespace: "fake" }),
          );
          b.onLoad({ filter: /.*/, namespace: "fake" }, () => ({
            contents:
              'export default "a"; export const getFreshAccessToken=async()=>"local";export const subscribeToConversation=()=>({unsubscribe(){},stop(){}})',
          }));
        },
      },
    ],
  })
).outputFiles[0].text;
const browser = await chromium.launch({
  executablePath:
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
  args: ["--disable-background-networking", "--disable-sync", "--no-first-run"],
});
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 810 } });
  page.setDefaultTimeout(5000);
  let data = {},
    post,
    failed = false;
  const errors = [],
    withdrawals = [];
  page.on("pageerror", (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  page.on("dialog", (d) => d.accept());
  await page.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.hostname !== "trust.invalid") return route.abort();
    if (u.pathname.startsWith("/api/")) {
      if (u.pathname.startsWith("/api/wallet")) {
        if (req.method() === "POST") {
          assert.equal(u.pathname, "/api/wallet/withdrawals");
          withdrawals.push(req.postDataJSON());
          if (withdrawals.length === 1) return route.abort("failed");
          return route.fulfill({
            json: { ok: true, data: { withdrawal: { id, status: "pending" } } },
          });
        }
        const answer =
          u.pathname === "/api/wallet"
            ? { isSeller: true }
            : u.pathname.endsWith("/pin")
              ? { pin: { enabled: true } }
              : u.pathname.endsWith("/orders")
                ? { orders: [] }
                : {
                    withdrawalsEnabled: !!data.enabled,
                    walletId: id,
                    currency: "XOF",
                    summary: {
                      available: 10000,
                      pending: 0,
                      inDispute: 0,
                      onHold: 0,
                    },
                  };
        return route.fulfill({ json: { ok: true, data: answer } });
      }
      if (failed)
        return route.fulfill({
          status: 403,
          json: { ok: false, error: "Accès réservé au dossier" },
        });
      if (req.method() === "POST") {
        post = req.headers()["content-type"]?.includes("multipart/form-data")
          ? {
              file: req
                .postDataBuffer()
                ?.includes(Buffer.from("piece-test.pdf")),
            }
          : req.postDataJSON();
        if (u.pathname === "/api/trust/legal" && post?.action === "importDrafts") {
          return route.fulfill({ json: { ok: true, data: { created: 36, existing: 0 } } });
        }
        return route.fulfill({ json: { ok: true, data: { recorded: true } } });
      }
      return route.fulfill({ json: { ok: true, data } });
    }
    return route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html lang="fr"><meta charset="utf-8"><main id="root"></main></html>',
    });
  });
  async function render(path, fixture) {
    data = fixture;
    post = undefined;
    await page.goto("https://trust.invalid" + path);
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: JS });
  }
  const visible = (t) => page.getByText(t, { exact: false }).first().waitFor();
  const empty = { rows: [], signedIn: true, more: false };
  await render("/admin/trust", { ...empty, access: { owner: true, edit: true, review: true, publish: false } });
  await visible("Le registre est vide");
  await page.getByRole("button", { name: "Importer les brouillons" }).click();
  await visible("36 brouillon(s) importé(s)");
  assert.deepEqual(post, { action: "importDrafts" });
  await render("/admin/trust", { ...empty, access: { owner: false, edit: true, review: true, publish: false } });
  await visible("Le registre est vide");
  assert.equal(await page.getByRole("button", { name: "Importer les brouillons" }).count(), 0);
  await render("/trust", { ...empty, signedIn: false });
  await visible("Aucun règlement n’est encore publié");
  assert.equal(await page.getByRole("button", { name: "Importer les brouillons" }).count(), 0);
  await render("/trust?id=" + id + "#article-2", {
    signedIn: true,
    rows: [
      {
        id,
        slug: "ordre",
        version: 2,
        current: true,
        body: "## Portée\nTexte\n## Article visé\nSuite <em>texte littéral</em>",
        title: "Règle de test",
        category: "Commande",
        audience: ["all"],
        features: ["all"],
        operator: {},
        published_at: now,
        effective_at: now,
      },
    ],
  });
  await page.locator("#article-2").waitFor();
  await visible("<em>texte littéral</em>");
  assert.equal(await page.locator("article em").count(), 0);
  const legal = {
    ...data.rows[0],
    acceptance: true,
    fingerprint: "a".repeat(64),
    status: "published",
  };
  await render("/trust?id=" + id + "&context=checkout", {
    signedIn: true,
    rows: [legal],
  });
  const confirmTerms = page.getByRole("button", {
    name: "Confirmer mon acceptation",
  });
  assert(await confirmTerms.isDisabled());
  await page.getByRole("checkbox").check();
  await confirmTerms.click();
  await visible("Acceptation enregistrée");
  assert.equal(post.context, "checkout");
  assert.equal(post.hash, legal.fingerprint);
  assert.equal(
    await page.getByText("Historique", { exact: true }).getAttribute("href"),
    "/trust?slug=ordre&context=checkout",
  );
  await render("/trust?id=" + id, {
    signedIn: true,
    rows: [{ ...legal, current: false, version: 1 }],
  });
  await visible("Version 1");
  assert.equal(await confirmTerms.count(), 0);
  console.log(
    "OK lecture • consentement checkout, empreinte et ancienne version sans acceptation",
  );
  await render("/trust/protection?order=" + id, {
    lines: [
      {
        item_id: id,
        mission: id,
        quantity: 3,
        protected_until: new Date(Date.now() + 60000).toISOString(),
        order_items: { product_name: "Colis du laboratoire" },
      },
    ],
  });
  await page.locator('input[type="checkbox"]').first().check();
  await page.locator('input[type="number"]').fill("2");
  await page.locator('[name="reason"]').fill("Article abîmé");
  await page.getByText("Signaler un problème").click();
  await page.waitForTimeout(150);
  assert.equal(post.quantities[id], 2);
  await render("/trust/mediation?id=" + id, {
    thread: id,
    role: "buyer",
    items: [
      {
        id,
        body: "Compte rendu privé",
        created_at: now,
        metadata: { role: "seller" },
      },
    ],
  });
  await visible("Compte rendu privé");
  assert.equal(await page.getByText("Notes internes").count(), 0);
  const uploaded = page.waitForResponse((r) => r.request().method() === "POST");
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "piece-test.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.7\n%%EOF"),
    });
  await uploaded;
  assert.equal(post.file, true);
  await render("/trust/mediation?id=" + id, {
    thread: id,
    role: "mediator",
    items: [],
  });
  const added = page.waitForResponse((r) => r.request().method() === "POST");
  await page.getByText("Ajouter le livreur au dossier").click();
  await added;
  assert.equal(post.action, "driver");
  await render("/trust/mediation?id=" + id, {
    thread: id,
    role: "seller",
    items: [
      {
        id,
        own: true,
        body: "Mon justificatif",
        created_at: now,
        metadata: { role: "seller", evidence: id },
      },
    ],
  });
  await page.getByText("Présenter au nouveau médiateur").click();
  await visible("Pièce présentée");
  assert.equal(post.confirm, true);
  assert.equal(post.id, id);
  console.log(
    "OK médiation • envoi multipart, ajout direct et nouvelle présentation autorisée",
  );
  await render("/trust/packing", {
    parcels: [
      {
        id,
        order: id,
        items: [{ id, product_name: "Livre", quantity: 2, packed: 0 }],
      },
    ],
  });
  await page.locator('[type="number"]').fill("2");
  await page.locator('select[name="goods"]').selectOption("standard");
  await page.getByText("Enregistrer le colis").click();
  await visible("enregistré.");
  assert.equal(post.items[0].qty, 2);
  assert.equal(post.goods, "standard");
  await render("/trust/packing", { parcels: [] });
  await visible("Aucun colis");
  const refundCase = {
    dispute: { subject: "Dossier fictif", status: "review" },
    mission: { id, status: "delivered" },
    order: { id, payment_status: "paid", total_amount: 900, currency: "XOF" },
    codes: [], participants: [], history: [], decisions: [],
    proofs: [{ id, created_at: now }],
    bindings: [{ object_type: "order", version_id: id, trust_versions: { title: "Test", version: 1 } }],
    lines: [{ item_id: id, gross: 900, net: 810, hold_tx: id, quantity: 1, order_items: { product_name: "Article fictif" } }],
  };
  const reviewPath = "/admin/trust/review?id=" + id;
  await render(reviewPath, refundCase);
  const proposal = page.locator("form").filter({ has: page.getByRole("heading", { name: "Proposer une résolution" }) });
  await proposal.locator('select[name="outcome"]').selectOption("refund");
  const sendProposal = proposal.getByRole("button", { name: "Soumettre à validation indépendante" });
  assert.equal(await sendProposal.isDisabled(), true);
  await proposal.locator('select[name="item"]').selectOption(id);
  const refundAmount = proposal.getByLabel("Montant net à rembourser en FCFA");
  await refundAmount.fill("901");
  assert.equal(await sendProposal.isDisabled(), true);
  await refundAmount.fill("899.5");
  assert.equal(await sendProposal.isDisabled(), true);
  await refundAmount.fill("500");
  await visible("Net proposé au client : 500 FCFA");
  assert.equal(post, undefined);
  await proposal.locator('select[name="outcome"]').selectOption("release");
  assert.equal(await proposal.locator('input[name="amount"]').inputValue(), "");
  await proposal.locator('select[name="outcome"]').selectOption("refund");
  await proposal.locator('select[name="item"]').selectOption(id);
  await refundAmount.fill("500");
  await proposal.locator('select[name="evidence"]').selectOption(id);
  await proposal.locator('select[name="rule"]').selectOption(id);
  await proposal.locator('input[name="article"]').fill("1");
  await proposal.locator('textarea[name="reason"]').fill("Vérification du dossier fictif");
  await proposal.locator('input[name="confirm"]').check();
  await sendProposal.click();
  await visible("Enregistré dans le dossier");
  assert.equal(post.action, "propose");
  assert.equal(post.outcome, "refund");
  assert.equal(post.item, id);
  assert.equal(post.amount, "500");
  console.log("OK remboursement • montant net visible, plafond contrôlé, proposition sans exécution");
  const decision = {
    id, item_id: id, state: "proposed", outcome: "refund", amount: 500,
    evidence: id, rule: id, article: 1, reason: "Examen fictif du remboursement",
    canApprove: false, canReview: false, canExecute: false, restoreOriginal: false,
  };
  const decisionCard = page.locator("section").filter({
    has: page.getByRole("heading", { name: /Remboursement net : 500 FCFA/ }),
  });
  await render(reviewPath, { ...refundCase, decisions: [decision] });
  await decisionCard.waitFor();
  assert.equal(await decisionCard.locator('select[name="action"]').count(), 0);
  assert.equal(await decisionCard.locator('input[value="execute"]').count(), 0);
  await render(reviewPath, { ...refundCase, decisions: [{ ...decision, canApprove: true }] });
  await decisionCard.locator('select[name="action"]').selectOption("approve");
  const closeReview = decisionCard.getByRole("button", { name: "Consigner la décision" });
  await decisionCard.locator('textarea[name="reason"]').fill("Vérification indépendante fictive");
  await decisionCard.locator('input[name="confirm"]').check();
  const deadline = new Date(Date.now() + 86400000);
  deadline.setMinutes(deadline.getMinutes() - deadline.getTimezoneOffset());
  await decisionCard.locator('input[name="deadline"]').fill(deadline.toISOString().slice(0, 16));
  await closeReview.click();
  await visible("Enregistré dans le dossier");
  assert.equal(post.action, "approve");
  assert.equal(post.id, id);
  assert.equal(Number.isFinite(Date.parse(post.deadline)), true);
  assert.equal(Object.hasOwn(post, "amount"), false);
  console.log("OK remboursement • commande d'approbation pour le second profil simulé, sans exécution");
  failed = true;
  await render("/admin/trust/review?id=" + id, {});
  await visible("Accès réservé");
  // Même action lancée en parallèle, rechargement après perte de réponse,
  // modifications du contenu et confirmation tardive d'une ancienne demande.
  const first = await page.evaluate(async () => {
    const start = () =>
      window.beginWithdrawal("wallet-a", 500, "mobile_money", " 00000000 ");
    const [a, b] = await Promise.all([start(), start()]);
    return [a.key, b.key];
  });
  assert.equal(first[0], first[1]);
  await render("/trust/packing", { parcels: [] });
  const resumed = await page.evaluate(async () => {
    const start = (
      wallet = "wallet-a",
      amount = 500,
      destination = "00000000",
    ) => window.beginWithdrawal(wallet, amount, "mobile_money", destination);
    const old = await start();
    const other = await start("wallet-b");
    const changed = await start("wallet-a", 501);
    const recipient = await start("wallet-a", 500, "00000001");
    await old.confirm();
    const fresh = await start();
    await old.confirm();
    return [
      old.key,
      other.key,
      changed.key,
      recipient.key,
      fresh.key,
      (await start()).key,
    ];
  });
  assert.equal(resumed[0], first[0]);
  assert.equal(new Set(resumed).size, 5);
  assert.equal(resumed[4], resumed[5]);
  console.log(
    "OK Edge • référence de retrait après rechargement, concurrence, contenu distinct et confirmation ancienne",
  );
  failed = false;
  const owner = {
    id: null,
    current: initial,
    history: [],
    enabled: false,
    owner: true,
    reviewer: false,
  };
  await render("/admin/trust/settings", owner);
  await page
    .getByLabel("Rubrique")
    .selectOption({ label: "Commissions et sécurité" });
  await page.getByLabel(/Retour pour changement/).fill("100");
  await page.getByLabel(/Frais en centièmes/).fill("250");
  await page.getByLabel(/Plafond des frais/).fill("200");
  await page.getByText("Simuler les frais de retour").click();
  await page.getByLabel("Montant à rembourser en FCFA").fill("5000");
  await visible("Frais 0 FCFA · Net 5000 FCFA");
  await page.getByLabel("Cause du retour").selectOption("change_of_mind");
  await visible("Frais 200 FCFA · Net 4800 FCFA");
  await page
    .getByLabel("Motif de la décision")
    .fill("Révision proposée au laboratoire");
  await page.getByText("Soumettre au contrôle indépendant").click();
  await visible("Décision enregistrée");
  assert.equal(post.values.feeCap, 200);
  const draft = { values_json: post.values, id, reason: post.reason };
  await render("/admin/trust/settings", {
    ...owner,
    draft,
    owner: false,
    reviewer: true,
  });
  await page
    .getByLabel("Motif de la décision")
    .fill("Examen indépendant complet");
  assert(
    await page
      .getByRole("button", { name: "Approuver cette version" })
      .isDisabled(),
  );
  await page.getByRole("button", { name: "Rejeter" }).click();
  await visible("Décision enregistrée");
  assert.equal(post.action, "reject");
  await render("/admin/trust/settings", { ...owner, owner: false });
  await page.getByLabel("Rubrique").waitFor();
  assert.equal(
    await page.getByText("Soumettre au contrôle indépendant").count(),
    0,
  );
  console.log(
    "OK paramètres • propriétaire, contrôleur verrouillé, consultation, frais exclus ou plafonnés",
  );
  const seller = async (enabled) => {
    await render("/wallet", { enabled });
    await page
      .getByRole("button", { name: "Vendeur", exact: true })
      .first()
      .click();
  };
  await seller(false);
  await page.getByRole("button", { name: /Retrait indisponible/ }).waitFor();
  assert(
    await page
      .getByRole("button", { name: /Retrait indisponible/ })
      .isDisabled(),
  );
  await seller(true);
  const withdraw = page.getByRole("button", { name: /Retirer/ }).first();
  await withdraw.click();
  await page.getByPlaceholder("Ex. 25000").fill("500");
  await page.getByPlaceholder("Ex. 90 12 34 56").fill("00000000");
  const submit = page.getByRole("button", {
    name: "Demander le retrait",
    exact: true,
  });
  assert(await submit.isDisabled());
  await page.locator("input[type=password]").last().fill("7123");
  assert.equal(
    await submit.evaluate((b) => getComputedStyle(b).fontWeight),
    "700",
  );
  await submit.evaluate((b) => {
    b.click();
    b.click();
  });
  await page.getByRole("alert").last().waitFor();
  assert.equal(withdrawals.length, 1);
  await submit.click();
  await visible("retrouvée ou enregistrée");
  assert.equal(withdrawals.length, 2);
  assert.equal(withdrawals[0].idempotencyKey, withdrawals[1].idempotencyKey);
  assert.equal(withdrawals[0].wallet, "seller");
  console.log(
    "OK retrait web • inactif, PIN, double clic, coupure et reprise sous styles Tailwind",
  );
  assert.deepEqual(errors, []);
  console.log(
    "OK Edge • article 2, réclamation 2/3, notes absentes, colis et état vide, accès refusé. API simulées, styles app/index.css.",
  );
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
