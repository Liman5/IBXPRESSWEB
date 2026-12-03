/**
 * IBXpress – MISSION 10 : HARNAIS HTTP AUTHENTIFIÉ (checkout réel).
 *
 * Démarre le serveur Next de test, crée des comptes ISOLÉS, s'authentifie avec
 * le VRAI mécanisme Supabase, appelle POST /api/checkout, vérifie la base,
 * puis nettoie tout et arrête le serveur. Aucune donnée réelle n'est touchée.
 */

import fs from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

const PORT = 3950;
const BASE = `http://127.0.0.1:${PORT}`;

function env(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) out[match[1]] = match[2].replace(/^"|"$/g, "");
  }
  return out;
}

const results: { name: string; ok: boolean; detail: string }[] = [];
function record(name: string, ok: boolean, detail: string) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "OK   " : "ECHEC"} ${name} — ${detail}`);
}

async function waitForServer(timeoutMs = 180_000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(`${BASE}/api/ibx-ai/credits`);
      if (response.status > 0) return true;
    } catch {
      /* pas encore prêt */
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return false;
}

async function main() {
  const e = env();
  const service = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
  const anon = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });

  const stamp = Date.now().toString(36);
  const buyerEmail = `ibx-http-buyer-${stamp}@example.com`;
  const sellerEmail = `ibx-http-seller-${stamp}@example.com`;
  const password = `Test-${stamp}-Z7`;
  const created = {
    buyerId: "",
    sellerUserId: "",
    sellerId: "",
    productId: "",
    variantId: "",
    addressId: "",
    orderIds: [] as string[],
  };
  let server: ChildProcess | null = null;

  try {
    server = spawn(
      process.execPath,
      ["./node_modules/next/dist/bin/next", "start", "-p", String(PORT)],
      {
        cwd: process.cwd(),
        env: { ...process.env, PORT: String(PORT), NODE_ENV: "production" },
        stdio: "ignore",
      },
    );

    const ready = await waitForServer();
    record("harness : serveur Next démarré", ready, ready ? `port ${PORT}` : "timeout");
    if (!ready) throw new Error("Serveur indisponible : harnais arrêté.");

    const buyer = await service.auth.admin.createUser({ email: buyerEmail, password, email_confirm: true });
    const seller = await service.auth.admin.createUser({ email: sellerEmail, password, email_confirm: true });
    created.buyerId = buyer.data.user?.id ?? "";
    created.sellerUserId = seller.data.user?.id ?? "";
    if (!created.buyerId || !created.sellerUserId) throw new Error("Création des comptes impossible.");

    const sellerProfile = await service
      .from("seller_profiles")
      .insert({ user_id: created.sellerUserId, shop_name: `HTTP Test ${stamp}` })
      .select("id")
      .maybeSingle();
    created.sellerId = String((sellerProfile.data as { id?: string } | null)?.id ?? "");

    /* PARAMÈTRES DE LIVRAISON : sans ligne ici, aucun mode n'est « proposé »
       par le vendeur (refus au checkout). */
    const settings = await service.from("seller_delivery_settings").insert({
      seller_id: created.sellerId,
      enabled_modes: ["seller_pickup"],
      default_mode: "seller_pickup",
      supports_local: true,
      country_code: "TG",
      currency: "XOF",
    });
    record(
      "harnais : paramètres de livraison",
      !settings.error,
      settings.error?.message?.slice(0, 90) ?? "seller_pickup activé",
    );

    const product = await service
      .from("products")
      .insert({
        seller_id: created.sellerId,
        name: `Produit HTTP ${stamp}`,
        price: 4000,
        category: "Vêtements",
        stock: 5,
        is_active: true,
      })
      .select("id")
      .maybeSingle();
    created.productId = String((product.data as { id?: string } | null)?.id ?? "");

    const variant = await service
      .from("product_variants")
      .insert({
        product_id: created.productId,
        sku: `HTTP-${stamp}`,
        option1_name: "Taille",
        option1_value: "M",
        stock: 5,
        price: 4500,
        is_active: true,
      })
      .select("id")
      .maybeSingle();
    created.variantId = String((variant.data as { id?: string } | null)?.id ?? "");

    /* GRILLE DE LIVRAISON : sans option valide, le checkout est refusé
       (« Ce vendeur ne propose pas … pour votre adresse »). */
    const rate = await service.from("delivery_rates").insert({
      seller_id: created.sellerId,
      mode: "seller_pickup",
      rate_model: "seller_flat",
      flat_amount: 0,
      currency: "XOF",
      is_active: true,
    });
    record(
      "harnais : option de retrait configurée",
      !rate.error,
      rate.error?.message?.slice(0, 90) ?? "seller_pickup",
    );

    const address = await service
      .from("addresses")
      .insert({
        user_id: created.buyerId,
        label: "Test",
        street: "Rue test 12",
        city: "Lomé",
        country: "TG",
        /* Contrat réel : `deliveryAddress.ts` exige ces deux colonnes. */
        contact_name: "Client Test",
        contact_phone: "+22890000000",
      })
      .select("id")
      .maybeSingle();
    created.addressId = String((address.data as { id?: string } | null)?.id ?? "");

    record(
      "harnais : données de test créées",
      Boolean(created.productId && created.variantId && created.addressId),
      `produit ${created.productId.slice(0, 8)}`,
    );

    const signIn = await anon.auth.signInWithPassword({ email: buyerEmail, password });
    const token = signIn.data.session?.access_token ?? "";
    record("harnais : session Supabase réelle", token.length > 0, token ? "Bearer obtenu" : "échec");
    const checkout = async (key: string, payloadBody: Record<string, unknown>) => {
      const response = await fetch(`${BASE}/api/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...payloadBody, idempotencyKey: key }),
      });
      const payload = await response.json().catch(() => null);
      return { status: response.status, payload };
    };

    const body = {
      items: [{ productId: created.productId, quantity: 1, variantId: created.variantId }],
      addressId: created.addressId,
      /* Mode de réception OBLIGATOIRE (retrait chez le vendeur ici). */
      deliveries: [{ sellerId: created.sellerId, mode: "seller_pickup" }],
      currency: "XOF",
    };

    const key1 = `http-${stamp}-1`;
    const first = await checkout(key1, body);
    record(
      "HTTP 1. première commande",
      first.status === 201,
      `status ${first.status} · ${String((first.payload as { error?: string })?.error ?? "")}`.slice(0, 140),
    );
    const firstOrderId = String(
      (first.payload as { data?: { orders?: { id?: string }[] } })?.data?.orders?.[0]?.id ?? "",
    );
    if (firstOrderId) created.orderIds.push(firstOrderId);

    const replay = await checkout(key1, body);
    record(
      "HTTP 2. rejeu identique → résultat initial",
      replay.status === 200 &&
        (replay.payload as { data?: { replayed?: boolean } })?.data?.replayed === true,
      `status ${replay.status}`,
    );

    const conflict = await checkout(key1, {
      ...body,
      items: [{ productId: created.productId, quantity: 2, variantId: created.variantId }],
    });
    record("HTTP 3. même clé, contenu différent → refus", conflict.status === 409, `status ${conflict.status}`);

    const key2 = `http-${stamp}-2`;
    const concurrent = await Promise.all([checkout(key2, body), checkout(key2, body)]);
    const statuses = concurrent.map((entry) => entry.status).sort();
    record(
      "HTTP 4. deux requêtes simultanées",
      statuses[0] === 201 && statuses[1] === 409,
      statuses.join(" / "),
    );
    const concurrentOrder = String(
      (concurrent.find((entry) => entry.status === 201)?.payload as {
        data?: { orders?: { id?: string }[] };
      })?.data?.orders?.[0]?.id ?? "",
    );
    if (concurrentOrder) created.orderIds.push(concurrentOrder);

    /* ── Scénario 14 : instantané réellement persisté ──────────────────── */
    if (firstOrderId) {
      const { data: items } = await service
        .from("order_items")
        .select("product_id, quantity, unit_price, variant_id, variant_label, variant_sku")
        .eq("order_id", firstOrderId);

      const line = (items ?? [])[0] as Record<string, unknown> | undefined;
      record(
        "14. variante persistée dans la commande",
        Boolean(line?.variant_id) &&
          String(line?.variant_id) === created.variantId &&
          String(line?.variant_label ?? "").includes("Taille") &&
          String(line?.variant_sku ?? "").length > 0,
        `label=${String(line?.variant_label ?? "")} sku=${String(line?.variant_sku ?? "")}`,
      );

      /* ── Scénario 15 : historique immuable ───────────────────────────── */
      await service
        .from("product_variants")
        .update({ option1_value: "XL", sku: "MODIFIE", price: 9999, is_active: false })
        .eq("id", created.variantId);

      const { data: after } = await service
        .from("order_items")
        .select("variant_label, variant_sku, unit_price")
        .eq("order_id", firstOrderId);
      const afterLine = (after ?? [])[0] as Record<string, unknown> | undefined;

      record(
        "15. instantané inchangé après modification du catalogue",
        String(afterLine?.variant_label ?? "") === String(line?.variant_label ?? "") &&
          String(afterLine?.variant_sku ?? "") === String(line?.variant_sku ?? ""),
        `${String(afterLine?.variant_label ?? "")} / ${String(afterLine?.variant_sku ?? "")}`,
      );
    }

    /* ── RLS : écriture cliente interdite ──────────────────────────────── */
    const rlsAttempt = await anon
      .from("checkout_operations")
      .insert({ user_id: created.buyerId, idempotency_key: `rls-${stamp}`, payload_hash: "x" });
    record("RLS. écriture cliente interdite", Boolean(rlsAttempt.error), rlsAttempt.error?.code ?? "aucune erreur");

    /* ── Vendeur A ne peut pas modifier le produit de B via IBX AI ─────── */
    const crossSeller = await fetch(`${BASE}/api/ibx-ai/products/${created.productId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ tool: "products.publish", payload: { name: "pirate" } }),
    });
    record(
      "Sécurité. acheteur sans fiche vendeur → refus",
      crossSeller.status === 403 || crossSeller.status === 404,
      `status ${crossSeller.status}`,
    );
  } finally {
    for (const orderId of created.orderIds) {
      await service.from("order_items").delete().eq("order_id", orderId);
      await service.from("orders").delete().eq("id", orderId);
    }
    if (created.addressId) await service.from("addresses").delete().eq("id", created.addressId);
    if (created.productId) {
      await service.from("product_variants").delete().eq("product_id", created.productId);
      await service.from("products").delete().eq("id", created.productId);
    }
    if (created.sellerId) await service.from("seller_profiles").delete().eq("id", created.sellerId);
    for (const userId of [created.buyerId, created.sellerUserId]) {
      if (!userId) continue;
      await service.from("checkout_operations").delete().eq("user_id", userId);
      await service.from("checkout_groups").delete().eq("buyer_id", userId);
      await service.from("profiles").delete().eq("id", userId);
      await service.auth.admin.deleteUser(userId);
    }
    if (server) server.kill();

    const passed = results.filter((entry) => entry.ok).length;
    console.log(`\nBILAN : ${passed}/${results.length} — serveur arrêté, données de test supprimées.`);
    if (passed !== results.length) process.exitCode = 1;
  }
}

void main();
