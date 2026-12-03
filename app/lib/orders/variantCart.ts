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
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { HttpError } from "../http";

export interface CartLineInput {
  productId: string;
  quantity: number;
  variantId?: string;
}

export interface ResolvedVariantLine {
  productId: string;
  variantId: string;
  label: string;
  sku: string | null;
  /** Prix réel de la variante (base), jamais celui du client. */
  price: number;
}

/** Valide les variantes demandées et renvoie leurs données réelles. */
export async function resolveVariantLines(
  supabase: SupabaseClient,
  items: CartLineInput[],
): Promise<ResolvedVariantLine[]> {
  const wanted = items.filter((item) => typeof item.variantId === "string" && item.variantId.length > 0);
  if (wanted.length === 0) return [];

  const variantIds = [...new Set(wanted.map((item) => String(item.variantId)))];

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
    if (Number(row.stock ?? 0) < item.quantity) {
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

    /* Décrément ATOMIQUE : refuse un stock insuffisant, jamais de négatif. */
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
