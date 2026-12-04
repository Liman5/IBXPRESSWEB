/**
 * IBXpress – panier : VARIANTES (taille/couleur/capacité…) côté serveur.
 *
 * Le client n'envoie QUE des identifiants (`productId` + `variantId`) : le prix,
 * le libellé, le SKU et la disponibilité sont relus en base. Aucun prix fourni
 * par le navigateur ou l'application mobile n'est utilisé.
 *
 * Trois temps :
 *   1. `resolveVariantLines` : validation AVANT la création de la commande ;
 *   2. création de la commande par le service existant (inchangé) ;
 *   3. `applyVariantLines` : écriture des colonnes de variante + décrément
 *      atomique du stock de la variante (`ibx_take_variant_stock`).
 *
 * STOCK : la disponibilité d'une variante suit la MÊME règle que la fiche
 * produit (`lib/products/stock.js`) — le vendeur peut suivre son stock au niveau
 * du produit (variantes à 0) ou par variante. Sans cela, un client qui choisissait
 * « Noir » sur un produit à 30 unités était bloqué au paiement (« stock
 * insuffisant ») alors que la fiche affichait le produit en stock.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../http";
import { variantStockOf, variantsTrackStock } from "../products/stock";

export interface CartLineInput {
  productId: string;
  quantity: number;
  variantId?: string;
  /**
   * Image choisie par l'acheteur (produit à plusieurs images). Optionnelle :
   * les anciennes applications ne l'envoient pas et tout fonctionne comme avant.
   */
  selectedImage?: string | null;
}

export interface ResolvedVariantLine {
  productId: string;
  variantId: string;
  label: string;
  sku: string | null;
  /** Prix réel de la variante (base), jamais celui du client. */
  price: number;
  /**
   * Le vendeur suit-il le stock de cette variante ? Si non, la quantité est
   * décomptée du stock PRODUIT (déjà fait par `create_order`) : il ne faut donc
   * pas toucher au stock de la variante, qui resterait à 0.
   */
  trackStock: boolean;
}

/** Valide les variantes demandées et renvoie leurs données réelles. */
export async function resolveVariantLines(
  supabase: SupabaseClient,
  items: CartLineInput[],
): Promise<ResolvedVariantLine[]> {
  const wanted = items.filter((item) => typeof item.variantId === "string" && item.variantId.length > 0);
  if (wanted.length === 0) return [];

  const variantIds = [...new Set(wanted.map((item) => String(item.variantId)))];
  const productIds = [...new Set(wanted.map((item) => String(item.productId)))];

  const { data, error } = await supabase
    .from("product_variants")
    .select(
      "id, product_id, sku, option1_name, option1_value, option2_name, option2_value, option3_name, option3_value, price, stock, is_active",
    )
    .in("id", variantIds);

  if (error) {
    if (error.code === "42P01") return [];
    throw new HttpError(500, "Vérification des variantes impossible.");
  }

  /*
   * Stock du PRODUIT et des AUTRES variantes : nécessaires pour appliquer la
   * règle unique (le vendeur suit-il son stock par variante ?). Lecture
   * tolérante : une table absente ne doit pas bloquer le paiement.
   */
  const [productsRes, siblingsRes] = await Promise.all([
    supabase.from("products").select("id, stock").in("id", productIds),
    supabase
      .from("product_variants")
      .select("id, product_id, stock, is_active")
      .in("product_id", productIds),
  ]);

  const stockByProduct = new Map<string, number>();
  for (const product of (productsRes.data ?? []) as Array<Record<string, unknown>>) {
    stockByProduct.set(String(product.id), Number(product.stock ?? 0));
  }

  const siblingsByProduct = new Map<string, Array<{ id: string; stock: number; isActive: boolean }>>();
  for (const sibling of (siblingsRes.data ?? []) as Array<Record<string, unknown>>) {
    const key = String(sibling.product_id);
    const list = siblingsByProduct.get(key) ?? [];
    list.push({
      id: String(sibling.id),
      stock: Number(sibling.stock ?? 0),
      isActive: sibling.is_active !== false,
    });
    siblingsByProduct.set(key, list);
  }

  const rows = new Map(
    ((data ?? []) as Array<Record<string, unknown>>).map((row) => [String(row.id), row]),
  );

  const resolved: ResolvedVariantLine[] = [];

  for (const item of wanted) {
    const row = rows.get(String(item.variantId));
    if (!row) throw new HttpError(400, "Une variante choisie n'existe plus.");

    if (String(row.product_id) !== item.productId) {
      throw new HttpError(400, "La variante choisie n'appartient pas à ce produit.");
    }
    if (row.is_active === false) {
      throw new HttpError(400, "Une variante choisie n'est plus disponible.");
    }

    const siblings = siblingsByProduct.get(item.productId) ?? [];
    const productStock = stockByProduct.get(item.productId) ?? 0;
    const trackStock = variantsTrackStock(siblings);

    /* Disponibilité : stock de la variante si le vendeur le ventile, sinon
       stock produit (même règle que la fiche produit web ET mobile). */
    const available = variantStockOf(
      { stock: Number(row.stock ?? 0), isActive: row.is_active !== false },
      productStock,
      siblings,
    );

    if (available < item.quantity) {
      throw new HttpError(400, "Stock insuffisant pour une variante choisie.");
    }

    const options: Record<string, string> = {};
    for (let index = 1; index <= 3; index += 1) {
      const name = String(row[`option${index}_name`] ?? "").trim();
      const value = String(row[`option${index}_value`] ?? "").trim();
      if (name && value) options[name] = value;
    }

    resolved.push({
      productId: item.productId,
      variantId: String(row.id),
      label: Object.entries(options)
        .map(([name, value]) => `${name} ${value}`)
        .join(" · "),
      sku: (row.sku as string | null) ?? null,
      price: row.price === null || row.price === undefined ? 0 : Number(row.price),
      trackStock,
    });
  }

  return resolved;
}

/**
 * Écrit la variante sur les lignes de commande et décrémente son stock.
 * Appelé APRÈS la création de la commande, une fois les identifiants connus.
 */
export async function applyVariantLines(
  supabase: SupabaseClient,
  orderId: string,
  lines: ResolvedVariantLine[],
  items: CartLineInput[],
): Promise<void> {
  for (const line of lines) {
    const quantity = items.find(
      (item) => item.productId === line.productId && String(item.variantId) === line.variantId,
    )?.quantity;
    if (!quantity || quantity <= 0) continue;

    const { error } = await supabase
      .from("order_items")
      .update({
        variant_id: line.variantId,
        variant_label: line.label || null,
        variant_sku: line.sku,
      })
      .eq("order_id", orderId)
      .eq("product_id", line.productId)
      .is("variant_id", null);

    if (error) throw new HttpError(500, "Enregistrement de la variante impossible.");

    /*
     * Décrément ATOMIQUE du stock de la variante — UNIQUEMENT si le vendeur suit
     * son stock par variante. Sinon, `create_order` a déjà décrémenté le stock
     * PRODUIT et la variante (restée à 0) refuserait la commande à tort.
     */
    if (!line.trackStock) continue;

    const { error: stockError } = await supabase.rpc("ibx_take_variant_stock", {
      p_variant_id: line.variantId,
      p_quantity: quantity,
    });

    if (stockError) {
      throw new HttpError(
        409,
        "Stock insuffisant pour une variante choisie : la commande n'a pas été finalisée.",
      );
    }
  }
}

/**
 * IMAGE CHOISIE PAR L'ACHETEUR (produit à plusieurs images).
 *
 * Appelé APRÈS la création de la commande. Rétrocompatible :
 *   * aucun `selectedImage` envoyé → rien à faire (comportement inchangé) ;
 *   * colonne absente (migration 133 non appliquée) → on NE bloque PAS la
 *     commande, l'image n'est simplement pas mémorisée. Le déploiement peut donc
 *     se faire dans n'importe quel ordre sans casser le paiement.
 */
export async function applySelectedImages(
  supabase: SupabaseClient,
  orderId: string,
  items: CartLineInput[],
): Promise<void> {
  const wanted = items.filter(
    (item) => typeof item.selectedImage === "string" && item.selectedImage.trim().length > 0,
  );
  if (wanted.length === 0) return;

  for (const item of wanted) {
    const { error } = await supabase
      .from("order_items")
      .update({ selected_image: String(item.selectedImage).trim() })
      .eq("order_id", orderId)
      .eq("product_id", item.productId);

    if (!error) continue;

    /* Colonne absente : migration non encore exécutée → on ignore proprement. */
    const missingColumn =
      error.code === "42703" ||
      error.code === "PGRST204" ||
      /selected_image/i.test(String(error.message ?? ""));
    if (missingColumn) return;

    throw new HttpError(500, "Enregistrement de l'image choisie impossible.");
  }
}
