/**
 * TEST RÉEL — WORKFLOW DES IMAGES D'IBX AI (aucun upload avant confirmation).
 *
 *   node ./node_modules/tsx/dist/cli.mjs scripts/_test-images-workflow.mts http://localhost:3600
 *
 * Vérifie, avec une session authentifiée RÉELLE et la vraie base :
 *   1. composer une fiche avec des photos locales ne crée AUCUN fichier R2 ;
 *   2. un refus n'écrit rien ;
 *   3. approuver sans les photos est REFUSÉ (jamais de fiche incomplète) ;
 *   4. à l'approbation, les photos sont envoyées au stockage puis les URLs sont
 *      enregistrées en base ;
 *   5. une modification conserve les images déjà hébergées (aucun ré-upload).
 */

import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

const baseUrl = process.argv[2] ?? "http://localhost:3600";

function loadEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return env;
}

const env = loadEnv();
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const results: Array<[string, boolean, string]> = [];
function check(label: string, ok: boolean, detail = ""): void {
  results.push([label, ok, detail]);
  console.log(`${ok ? "OK   " : "ECHEC"} ${label}${detail ? ` → ${detail}` : ""}`);
}

/** PNG 1×1 valide (signature binaire réelle, ~92 caractères de base64). */
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";

const stamp = Date.now();
const password = `Test-${stamp}-Aa1!`;
const email = `ibx-ai-img-${stamp}@example.invalid`;
const shopName = `Boutique Images ${stamp}`;

async function createUser(): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) throw new Error(error?.message ?? "création impossible");
  return data.user.id;
}

async function token(): Promise<string> {
  const { data, error } = await admin.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(error?.message ?? "connexion impossible");
  return data.session.access_token;
}

function call(path: string, accessToken: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${accessToken}`,
    },
  });
}

async function readEvents(response: Response): Promise<Array<Record<string, unknown>>> {
  const text = await response.text();
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line) as Record<string, unknown>;
      } catch {
        return { type: "unparsable" };
      }
    });
}

const userId = await createUser();
let sellerId = "";
const createdProductIds: string[] = [];

try {
  const accessToken = await token();

  /* Boutique de test. */
  const { data: shop, error: shopError } = await admin
    .from("seller_profiles")
    .insert({ user_id: userId, shop_name: shopName })
    .select("id")
    .maybeSingle();
  if (shopError || !shop) throw new Error(shopError?.message ?? "boutique non créée");
  sellerId = String((shop as { id: string }).id);

  /* Autorisations d'écriture accordées par le test. */
  await call("/api/ibx-ai/permissions", accessToken, {
    method: "PATCH",
    body: JSON.stringify({
      assistantEnabled: true,
      grants: { publish_product: true, update_product: true },
    }),
  });

  /** Un tour de conversation ; renvoie l'action éventuellement préparée. */
  async function turn(message: string, localImages: number) {
    const response = await call("/api/ibx-ai/chat", accessToken, {
      method: "POST",
      body: JSON.stringify({ message, localImages }),
    });
    const all = await readEvents(response);
    const done = all.find((event) => event.type === "done") as
      | { reply?: string; action?: Record<string, unknown> | null }
      | undefined;
    return {
      status: response.status,
      reply: String(done?.reply ?? ""),
      action: (done?.action ?? null) as Record<string, unknown> | null,
    };
  }

  async function productCount(): Promise<number> {
    const { count } = await admin
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("seller_id", sellerId);
    return count ?? 0;
  }

  const prompt =
    "Prépare une fiche produit pour « Sac cuir » à 5000 FCFA, stock 3, catégorie Electronics.";

  /* ── 1) Composer NE DOIT RIEN envoyer au stockage ────────────────────────── */
  const first = await turn(prompt, 2);
  check("1. brouillon préparé", Boolean(first.action?.id), first.reply.slice(0, 90));

  const payload1 = (first.action?.payload ?? {}) as Record<string, unknown>;
  check(
    "1. le brouillon attend 2 photos",
    Number(payload1.localImageCount) === 2,
    `localImageCount=${String(payload1.localImageCount)}`,
  );
  check(
    "1. AUCUNE URL dans le brouillon (donc aucun upload)",
    !JSON.stringify(payload1).includes("http"),
    JSON.stringify(payload1).slice(0, 110),
  );

  /* ── 2) Refus : rien n'est écrit ─────────────────────────────────────────── */
  const reject = await call("/api/ibx-ai/actions", accessToken, {
    method: "POST",
    body: JSON.stringify({ action: "reject", actionId: first.action?.id }),
  });
  check("2. refus accepté", reject.status === 200, `statut=${reject.status}`);
  check("2. aucun produit créé après refus", (await productCount()) === 0, `produits=0`);

  /* ── 3) Approuver SANS les photos doit échouer ───────────────────────────── */
  const second = await turn(prompt, 2);
  const withoutImages = await call("/api/ibx-ai/actions", accessToken, {
    method: "POST",
    body: JSON.stringify({
      action: "approve",
      actionId: second.action?.id,
      hash: second.action?.payloadHash,
    }),
  });
  check(
    "3. confirmation sans photos refusée",
    withoutImages.status === 409,
    `statut=${withoutImages.status}`,
  );
  check("3. aucune fiche incomplète créée", (await productCount()) === 0, "produits=0");

  /* ── 4) Upload À LA CONFIRMATION puis approbation ────────────────────────── */
  const upload = await call("/api/ibx-ai/attachments", accessToken, {
    method: "POST",
    body: JSON.stringify({
      files: [
        { mimeType: "image/png", dataBase64: PNG },
        { mimeType: "image/png", dataBase64: PNG },
      ],
    }),
  });
  const uploadPayload = (await upload.json()) as Record<string, any>;
  const urls: string[] = uploadPayload?.data?.urls ?? [];
  check("4. photos envoyées au stockage à la confirmation", urls.length === 2, `${urls.length} URL(s)`);

  const approve = await call("/api/ibx-ai/actions", accessToken, {
    method: "POST",
    body: JSON.stringify({
      action: "approve",
      actionId: second.action?.id,
      hash: second.action?.payloadHash,
      images: urls,
    }),
  });
  const approvePayload = (await approve.json()) as Record<string, any>;
  check(
    "4. approbation exécutée",
    approve.status === 200,
    approvePayload?.error ?? approvePayload?.data?.message ?? "",
  );

  const { data: created } = await admin
    .from("products")
    .select("id, name, price, stock, image_url, images")
    .eq("seller_id", sellerId)
    .maybeSingle();
  const product = created as
    | {
        id: string;
        name: string;
        price: number;
        stock: number;
        image_url: string | null;
        images: string[] | null;
      }
    | null;
  if (product) createdProductIds.push(product.id);
  check("4. produit réellement créé", Boolean(product), product?.name ?? "aucun");
  check(
    "4. les 2 URLs R2 sont enregistrées",
    Array.isArray(product?.images) && product.images.length === 2 && product.images[0] === urls[0],
    JSON.stringify(product?.images ?? []).slice(0, 120),
  );
  check(
    "4. image principale = 1re photo",
    product?.image_url === urls[0],
    String(product?.image_url ?? ""),
  );

  /* ── 5) Modification : images existantes conservées, aucune ré-upload ────── */
  const third = await turn(
    "Change le prix de « Sac cuir » à 6500 FCFA et joins une photo à sa fiche.",
    1,
  );
  const payload3 = (third.action?.payload ?? {}) as Record<string, unknown>;
  const keptImages = Array.isArray(payload3.images) ? (payload3.images as string[]) : [];
  check(
    "5. les images hébergées sont conservées dans le brouillon",
    keptImages.length === 2 && keptImages[0] === urls[0] && keptImages[1] === urls[1],
    `${keptImages.length} image(s)`,
  );
  check(
    "5. une seule nouvelle photo attendue",
    Number(payload3.localImageCount) === 1,
    `localImageCount=${String(payload3.localImageCount)}`,
  );

  const upload2 = await call("/api/ibx-ai/attachments", accessToken, {
    method: "POST",
    body: JSON.stringify({ files: [{ mimeType: "image/png", dataBase64: PNG }] }),
  });
  const upload2Payload = (await upload2.json()) as Record<string, any>;
  const newUrls: string[] = upload2Payload?.data?.urls ?? [];
  check("5. nouvelle photo envoyée à la confirmation", newUrls.length === 1, `${newUrls.length} URL`);

  const approve2 = await call("/api/ibx-ai/actions", accessToken, {
    method: "POST",
    body: JSON.stringify({
      action: "approve",
      actionId: third.action?.id,
      hash: third.action?.payloadHash,
      images: newUrls,
    }),
  });
  const approve2Payload = (await approve2.json()) as Record<string, any>;
  check("5. modification exécutée", approve2.status === 200, approve2Payload?.error ?? "");

  const { data: updated } = await admin
    .from("products")
    .select("price, images, image_url")
    .eq("id", product?.id ?? "")
    .maybeSingle();
  const after = updated as
    | { price: number; images: string[] | null; image_url: string | null }
    | null;
  check("5. nouveau prix enregistré", Math.round(Number(after?.price)) === 6500, `${after?.price}`);
  check(
    "5. les 2 anciennes URLs sont intactes (aucun ré-upload)",
    Array.isArray(after?.images) &&
      after.images.length === 3 &&
      after.images[0] === urls[0] &&
      after.images[1] === urls[1],
    JSON.stringify(after?.images ?? []).slice(0, 150),
  );
} catch (error) {
  check("exécution sans exception", false, error instanceof Error ? error.message : String(error));
} finally {
  /* Nettoyage : produits, boutique, compte de test. */
  if (sellerId) await admin.from("products").delete().eq("seller_id", sellerId);
  await admin.from("ibx_ai_actions").delete().eq("user_id", userId);
  await admin.from("ibx_ai_conversations").delete().eq("user_id", userId);
  await admin.from("seller_profiles").delete().eq("user_id", userId);
  const { error: delError } = await admin.auth.admin.deleteUser(userId);
  console.log(
    delError ? `nettoyage partiel : ${delError.message}` : "nettoyage : compte de test supprimé",
  );

  const passed = results.filter(([, ok]) => ok).length;
  console.log(`\nBILAN : ${passed}/${results.length} réussis`);
  process.exit(passed === results.length ? 0 : 1);
}


