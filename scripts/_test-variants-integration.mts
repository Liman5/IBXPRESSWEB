/**
 * IBXpress – MISSION 6 : CAMPAGNE D'INTÉGRATION VARIANTES (données isolées).
 * Vérifie le VRAI code serveur contre la VRAIE base, puis nettoie tout.
 */

import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

import { applyVariantPlan, listProductVariants, sanitizeAttributes } from "../app/lib/ibx-ai/variants";

function env(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) out[match[1]] = match[2].replace(/^"|"$/g, "");
  }
  return out;
}

const results: Array<{ name: string; ok: boolean; detail: string }> = [];

function record(name: string, ok: boolean, detail: string) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "OK   " : "ECHEC"} ${name} — ${detail}`);
}

async function main() {
  const e = env();
  const supabase = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  const stamp = Date.now().toString(36);
  const created: { userId?: string; sellerId?: string; productIds: string[] } = { productIds: [] };

  try {
    const userRes = await supabase.auth.admin.createUser({
      email: `ibx-variants-${stamp}@example.com`,
      password: `Test-${stamp}-A9`,
      email_confirm: true,
    });
    if (userRes.error || !userRes.data.user) throw new Error("Compte de test impossible.");
    created.userId = userRes.data.user.id;

    const { data: seller, error: sellerError } = await supabase
      .from("seller_profiles")
      .insert({
        user_id: created.userId,
        shop_name: `Variantes Test ${stamp}`,
      })
      .select("id")
      .maybeSingle();
    if (sellerError || !seller) throw new Error(`seller_profiles : ${sellerError?.message}`);
    created.sellerId = String((seller as { id: string }).id);

    const { data: product, error: productError } = await supabase
      .from("products")
      .insert({
        seller_id: created.sellerId,
        name: `T-shirt test ${stamp}`,
        description: "Test intégration variantes.",
        price: 5000,
        category: "Vêtements",
        stock: 0,
        is_active: true,
      })
      .select("id")
      .maybeSingle();
    if (productError || !product) throw new Error(`products : ${productError?.message}`);
    const productId = String((product as { id: string }).id);
    created.productIds.push(productId);

    const attributes = sanitizeAttributes([
      { name: "Taille", values: ["S", "M", "L"] },
      { name: "Couleur", values: ["Noir", "Blanc"] },
    ]);
    record("17. attributs acceptés", attributes.length === 2, `${attributes.length} attribut(s)`);

    const applied = await applyVariantPlan(supabase, productId, attributes, { mode: "merge" });
    record(
      "17. variantes écrites en base",
      applied.created === 6 && applied.variants.length === 6,
      `${applied.created} créée(s)`,
    );
    record("17. stock produit synchronisé", applied.totalStock === 0, `total = ${applied.totalStock}`);

    const first = applied.variants[0];
    await supabase.from("product_variants").update({ stock: 7 }).eq("id", first.id);
    const merged = await applyVariantPlan(supabase, productId, attributes, { mode: "merge" });
    const firstAfter = merged.variants.find((variant) => variant.id === first.id);
    record(
      "16. merge sans perte de stock ni doublon",
      merged.created === 0 && firstAfter?.stock === 7,
      `stock conservé = ${firstAfter?.stock}`,
    );

    const replaced = await applyVariantPlan(
      supabase,
      productId,
      sanitizeAttributes([{ name: "Taille", values: ["S"] }]),
      { mode: "replace" },
    );
    record("16b. replace désactive les autres", replaced.disabled > 0, `${replaced.disabled} désactivée(s)`);

    /* Variante active avec stock réel pour les scénarios de commande. */
    await supabase.from("product_variants").update({ is_active: true }).eq("product_id", productId);
    const seeded = await listProductVariants(supabase, productId);
    await supabase.from("product_variants").update({ stock: 5 }).eq("id", seeded[0].id);
    /* ── Scénarios panier/commande : validation serveur des variantes ──── */
    const { resolveVariantLines } = await import("../app/lib/orders/variantCart");
    const { applyVariantLines } = await import("../app/lib/orders/variantCart");

    const all = await listProductVariants(supabase, productId);
    const active = all.find((variant) => variant.isActive && variant.stock > 0);
    if (!active) throw new Error("Aucune variante active pour les tests.");

    /* 1. Produit SANS variante : aucune ligne de variante, aucune erreur. */
    const noVariant = await resolveVariantLines(supabase, [{ productId, quantity: 1 }]);
    record("1. achat sans variante accepté", noVariant.length === 0, "0 ligne de variante");

    /* 2. Variante active : libellé et prix lus en base. */
    const okLine = await resolveVariantLines(supabase, [
      { productId, quantity: 1, variantId: active.id },
    ]);
    record(
      "2. variante active résolue",
      okLine.length === 1 && okLine[0].label.length > 0,
      `« ${okLine[0].label} » · ${okLine[0].price} FCFA (prix base)`,
    );

    /* 8. Prix falsifié : le client n'envoie aucun prix, la base fait foi. */
    record(
      "8. prix imposé par la base",
      okLine[0].price === Number(active.price ?? 0),
      `prix retenu = ${okLine[0].price}`,
    );

    /* 3. Variante INACTIVE refusée (désactivation explicite). */
    await supabase.from("product_variants").update({ is_active: false }).eq("id", active.id);
    let inactiveRefused = false;
    try {
      await resolveVariantLines(supabase, [{ productId, quantity: 1, variantId: active.id }]);
    } catch (error) {
      inactiveRefused = /plus disponible|n'existe plus/i.test(error instanceof Error ? error.message : "");
    }
    await supabase.from("product_variants").update({ is_active: true }).eq("id", active.id);
    record("3. variante inactive refusée", inactiveRefused, "refus serveur vérifié");

    /* 4. RUPTURE refusée. */
    await supabase.from("product_variants").update({ stock: 0 }).eq("id", active.id);
    let ruptureRefused = false;
    try {
      await resolveVariantLines(supabase, [{ productId, quantity: 1, variantId: active.id }]);
    } catch (error) {
      ruptureRefused = /stock insuffisant/i.test(error instanceof Error ? error.message : "");
    }
    record("4. variante en rupture refusée", ruptureRefused, "refus serveur vérifié");

    /* 9. Quantité supérieure au stock refusée. */
    await supabase.from("product_variants").update({ stock: 2 }).eq("id", active.id);
    let qtyRefused = false;
    try {
      await resolveVariantLines(supabase, [{ productId, quantity: 5, variantId: active.id }]);
    } catch (error) {
      qtyRefused = /stock insuffisant/i.test(error instanceof Error ? error.message : "");
    }
    record("9. quantité > stock refusée", qtyRefused, "refus serveur vérifié");

    /* 5. Combinaison INEXISTANTE refusée. */
    let missingRefused = false;
    try {
      await resolveVariantLines(supabase, [
        { productId, quantity: 1, variantId: "00000000-0000-0000-0000-000000000000" },
      ]);
    } catch (error) {
      missingRefused = /n'existe plus|appartient/i.test(error instanceof Error ? error.message : "");
    }
    record("5. variante inexistante refusée", missingRefused, "refus serveur vérifié");

    /* 6. Variante rattachée à un AUTRE produit refusée. */
    let foreignRefused = false;
    try {
      await resolveVariantLines(supabase, [
        {
          productId: "11111111-1111-4111-8111-111111111111",
          quantity: 1,
          variantId: active.id,
        },
      ]);
    } catch (error) {
      foreignRefused = /n'appartient pas/i.test(error instanceof Error ? error.message : "");
    }
    record("6. variante d'un autre produit refusée", foreignRefused, "refus serveur vérifié");

    /* 13. Décrément ATOMIQUE : jamais de stock négatif (valeurs relues en base). */
    await supabase.from("product_variants").update({ stock: 3 }).eq("id", active.id);
    const beforeRow = await supabase
      .from("product_variants")
      .select("stock")
      .eq("id", active.id)
      .maybeSingle();
    const before = Number((beforeRow.data as { stock?: number } | null)?.stock ?? 0);
    const take = await supabase.rpc("ibx_take_variant_stock", {
      p_variant_id: active.id,
      p_quantity: 1,
    });
    const { data: after } = await supabase
      .from("product_variants")
      .select("stock")
      .eq("id", active.id)
      .maybeSingle();
    record(
      "13. décrément atomique",
      !take.error && Number((after as { stock?: number } | null)?.stock) === before - 1,
      `stock ${before} → ${(after as { stock?: number } | null)?.stock}`,
    );

    /* Les erreurs RPC reviennent dans `error` (pas d'exception) : on le vérifie. */
    const over = await supabase.rpc("ibx_take_variant_stock", {
      p_variant_id: active.id,
      p_quantity: 99,
    });
    const overRefused = Boolean(over.error);
    const { data: stillPositive } = await supabase
      .from("product_variants")
      .select("stock")
      .eq("id", active.id)
      .maybeSingle();
    record(
      "13b. refus si stock insuffisant, stock jamais négatif",
      overRefused && Number((stillPositive as { stock?: number } | null)?.stock) >= 0,
      `stock final = ${(stillPositive as { stock?: number } | null)?.stock}`,
    );
    void applyVariantLines;
    void foreignRefused;
    /* 7. ISOLATION ENTRE VENDEURS : une variante d'un autre vendeur est refusée. */
    const otherUser = await supabase.auth.admin.createUser({
      email: `ibx-other-${stamp}@example.com`,
      password: `Test-${stamp}-B9`,
      email_confirm: true,
    });
    const otherUserId = otherUser.data.user?.id;
    let isolationOk = false;
    if (otherUserId) {
      const { data: otherSeller } = await supabase
        .from("seller_profiles")
        .insert({ user_id: otherUserId, shop_name: `Autre vendeur ${stamp}` })
        .select("id")
        .maybeSingle();
      const otherSellerId = (otherSeller as { id?: string } | null)?.id;
      if (otherSellerId) {
        const { data: otherProduct } = await supabase
          .from("products")
          .insert({
            seller_id: otherSellerId,
            name: `Produit autre ${stamp}`,
            price: 3000,
            category: "Vêtements",
            stock: 1,
            is_active: true,
          })
          .select("id")
          .maybeSingle();
        const otherProductId = (otherProduct as { id?: string } | null)?.id;
        if (otherProductId) {
          const { data: otherVariant } = await supabase
            .from("product_variants")
            .insert({
              product_id: otherProductId,
              option1_name: "Taille",
              option1_value: "M",
              stock: 3,
              is_active: true,
            })
            .select("id")
            .maybeSingle();
          const otherVariantId = (otherVariant as { id?: string } | null)?.id;

          /* Variante du vendeur B utilisée avec le produit du vendeur A → refus. */
          if (otherVariantId) {
            try {
              await resolveVariantLines(supabase, [
                { productId: created.productIds[0], quantity: 1, variantId: otherVariantId },
              ]);
              isolationOk = false;
            } catch {
              isolationOk = true;
            }
          }
          await supabase.from("product_variants").delete().eq("product_id", otherProductId);
          await supabase.from("products").delete().eq("id", otherProductId);
        }
        await supabase.from("seller_profiles").delete().eq("id", otherSellerId);
      }
      await supabase.from("profiles").delete().eq("id", otherUserId);
      await supabase.auth.admin.deleteUser(otherUserId);
    }
    record("7. isolation entre vendeurs", isolationOk, "variante étrangère refusée");

    /* 10/11. Deux variantes du même produit : lignes distinctes, aucune fusion. */
    const forTwo = await listProductVariants(supabase, productId);
    if (forTwo.length >= 2) {
      await supabase.from("product_variants").update({ stock: 4, is_active: true }).eq("id", forTwo[0].id);
      await supabase.from("product_variants").update({ stock: 4, is_active: true }).eq("id", forTwo[1].id);
      const lines = await resolveVariantLines(supabase, [
        { productId, quantity: 1, variantId: forTwo[0].id },
        { productId, quantity: 2, variantId: forTwo[1].id },
      ]);
      const distinct = new Set(lines.map((line) => line.variantId)).size === 2;
      record("10. deux variantes = deux lignes", lines.length === 2 && distinct, `${lines.length} ligne(s)`);
      record(
        "11. aucune fusion entre variantes différentes",
        lines[0].variantId !== lines[1].variantId,
        `${lines[0].label} / ${lines[1].label}`,
      );
    } else {
      record("10/11. deux variantes distinctes", false, "moins de 2 variantes");
    }

    /* 12. IDEMPOTENCE : une même clé ne produit qu'une seule opération. */
    const { claimOperation, completeOperation, fingerprint } = await import(
      "../app/lib/orders/checkoutIdempotency"
    );
    const idemKey = `test-${stamp}-checkout`;
    const hash = fingerprint({ items: [{ productId, quantity: 1 }] });

    try {
      const firstClaim = await claimOperation(supabase, created.userId!, idemKey, hash);
      record("12a. première requête acceptée", firstClaim.state === "new", firstClaim.state);

      const concurrent = await Promise.allSettled([
        claimOperation(supabase, created.userId!, idemKey, hash),
        claimOperation(supabase, created.userId!, idemKey, hash),
      ]);
      const concurrentStates = concurrent.map((entry) =>
        entry.status === "fulfilled" ? entry.value.state : "error",
      );
      record(
        "12b. requêtes simultanées : une seule exécution",
        concurrentStates.every((state) => state === "in_progress" || state === "error"),
        concurrentStates.join(" / "),
      );

      const conflict = await claimOperation(
        supabase,
        created.userId!,
        idemKey,
        fingerprint({ items: [{ productId, quantity: 9 }] }),
      );
      record(
        "12c. même clé, contenu différent → refus",
        conflict.state === "conflict",
        conflict.state,
      );

      await completeOperation(supabase, created.userId!, idemKey, { orders: [{ id: "test-order" }] });
      const replay = await claimOperation(supabase, created.userId!, idemKey, hash);
      record("12d. rejeu identique → résultat mémorisé", replay.state === "replay", replay.state);

      const fresh = await claimOperation(supabase, created.userId!, `${idemKey}-2`, hash);
      record("12e. nouvelle clé → nouvelle opération", fresh.state === "new", fresh.state);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      record("12. idempotence checkout", false, `BLOQUÉ : ${message.slice(0, 110)}`);
    }

  } finally {
    for (const id of created.productIds) {
      await supabase.from("product_variants").delete().eq("product_id", id);
      await supabase.from("products").delete().eq("id", id);
    }
    if (created.sellerId) await supabase.from("seller_profiles").delete().eq("id", created.sellerId);
    if (created.userId) {
      await supabase.from("profiles").delete().eq("id", created.userId);
      await supabase.auth.admin.deleteUser(created.userId);
    }
    const passed = results.filter((entry) => entry.ok).length;
    console.log(`\nBILAN : ${passed}/${results.length} — données de test supprimées.`);
    if (passed !== results.length) process.exitCode = 1;
  }
}

void main();
