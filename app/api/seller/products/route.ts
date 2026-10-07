/**
 * IBXpress – Produits du vendeur connecté (§5, §7).
 *
 * GET  : produits réels du vendeur, avec leurs médias R2 et leurs variantes.
 * POST : création ou mise à jour complète (attributs, variantes, SKU, livraison,
 *        carrousel) — le vendeur vient TOUJOURS de la session.
 *
 * Une seule source de vérité pour le web ET le mobile : `public.products`
 * (+ `product_media` pour les médias, `product_variants` pour les déclinaisons).
 * Les colonnes historiques `image_url` / `images` / `video_url` sont
 * resynchronisées par le serveur à partir des médias enregistrés.
 */

import { getQueryParam, handleApiError, jsonError, jsonOk, readJsonBody } from "../../../lib/http";
import { assertDbOk, createServiceClient, requireSeller } from "../../../lib/supabaseServer";
import { scheduleProductIndexing } from "../../../lib/ai/indexing";
import type { ServiceClient } from "../../../lib/delivery/missionService";
import type { DbRow } from "../../../lib/delivery/mappers";
import {
  listMediaByProduct,
  syncProductMediaColumns,
} from "../../../lib/products/productMediaService";
import {
  mapVariantRow,
  validateProductInput,
  type ProductVariantInput,
  type ProductVariantView,
} from "../../../lib/products/productValidation";

type Row = DbRow;

export const dynamic = "force-dynamic";

/** Remplace toutes les variantes d'un produit (l'interface envoie l'état final). */
async function replaceVariants(
  supabase: ServiceClient,
  productId: string,
  variants: ProductVariantInput[],
): Promise<void> {
  const { error: deleteError } = await supabase
    .from("product_variants")
    .delete()
    .eq("product_id", productId);
  if (deleteError) throw new Error(`Variantes : ${deleteError.message}`);

  if (!variants || variants.length === 0) return;

  const { error } = await supabase
    .from("product_variants")
    .insert(variants.map((variant) => ({ ...variant, product_id: productId })));

  if (error) throw new Error(`Variantes : ${error.message}`);
}

async function loadVariantsByProduct(
  supabase: ServiceClient,
  productIds: string[],
): Promise<Record<string, ProductVariantView[]>> {
  const map: Record<string, ProductVariantView[]> = {};
  for (const id of productIds) map[id] = [];
  if (productIds.length === 0) return map;

  const { data, error } = await supabase
    .from("product_variants")
    .select("*")
    .in("product_id", productIds)
    .order("position", { ascending: true });

  // Table absente (migration 38 non appliquée) : on n'échoue pas, on renvoie [].
  if (error) return map;

  for (const row of (data ?? []) as Row[]) {
    const key = String(row.product_id);
    if (!map[key]) map[key] = [];
    map[key].push(mapVariantRow(row));
  }
  return map;
}

export async function GET(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const supabase = createServiceClient();

    const withMedia = getQueryParam(request, "withMedia") === "1";

    const { data, error } = await supabase
      .from("products")
      .select("*")
      .eq("seller_id", sellerId)
      .order("created_at", { ascending: false });

    assertDbOk(error, "products");

    const rows = data ?? [];
    const ids = rows.map((row) => String(row.id));
    const variants = await loadVariantsByProduct(supabase, ids);

    const products = rows.map((row) => ({
      ...row,
      variants: variants[String(row.id)] ?? [],
    }));

    if (!withMedia || rows.length === 0) {
      return jsonOk({ sellerId, products, media: {} });
    }

    /*
     * UNE SEULE requête pour tous les médias (au lieu d'une par produit).
     * Voir `listMediaByProduct` : une boutique de 100 produits ne consomme plus
     * 100 allers-retours à chaque ouverture de l'écran.
     */
    const media = await listMediaByProduct(supabase, ids);
    return jsonOk({ sellerId, products, media });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const { sellerId } = await requireSeller(request);
    const payload = await readJsonBody(request);

    const validation = validateProductInput(payload);
    if (!validation.ok || !validation.value) {
      return jsonError(400, "Produit invalide.", validation.errors);
    }

    const supabase = createServiceClient();
    const values = { ...validation.value, seller_id: sellerId };
    const productId = typeof payload.productId === "string" ? payload.productId : "";

    let savedId = productId;

    if (productId) {
      // Le produit doit appartenir au vendeur connecté.
      const { data: existing } = await supabase
        .from("products")
        .select("id, seller_id")
        .eq("id", productId)
        .maybeSingle();
      if (!existing || String(existing.seller_id) !== sellerId) {
        return jsonError(404, "Produit introuvable.");
      }

      const { error } = await supabase.from("products").update(values).eq("id", productId);
      assertDbOk(error, "products");
    } else {
      const { data, error } = await supabase
        .from("products")
        .insert(values)
        .select("id")
        .maybeSingle();
      assertDbOk(error, "products");
      if (!data) return jsonError(500, "Le produit n'a pas pu être créé.");
      savedId = String(data.id);
    }

    // Les variantes ne sont remplacées QUE si le client en envoie explicitement :
    // une mise à jour partielle (activation/désactivation, changement de prix…)
    // ne doit jamais effacer les déclinaisons existantes.
    if (Array.isArray(payload.variants)) {
      try {
        await replaceVariants(supabase, savedId, validation.variants ?? []);
      } catch (variantError) {
        return jsonError(
          500,
          variantError instanceof Error ? variantError.message : "Variantes non enregistrées.",
        );
      }
    }

    // Les colonnes de médias sont normalisées (référence d'affichage du catalogue).
    await syncProductMediaColumns(supabase, savedId);

    /*
     * RÉINDEXATION SILENCIEUSE de la recherche sémantique.
     *
     * La fiche vient de changer (création ou modification) : son vecteur est donc
     * obsolète. L'appel n'attend AUCUNE réponse et n'échoue jamais bruyamment :
     * enregistrer un produit ne doit jamais dépendre de l'IA.
     */
    scheduleProductIndexing(supabase as unknown as never, savedId);

    return jsonOk(
      {
        productId: savedId,
        updated: Boolean(productId),
        created: !productId,
        variants: (validation.variants ?? []).length,
      },
      productId ? 200 : 201,
    );
  } catch (error) {
    return handleApiError(error);
  }
}
