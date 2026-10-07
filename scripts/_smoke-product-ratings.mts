/**
 * Vérification en LECTURE SEULE des notes par produit.
 *
 * La note affichée dans l'application est la MOYENNE DES AVIS (`reviews`) : la
 * colonne `products.rating` n'est alimentée par aucun code de la plateforme.
 * Ce script emprunte exactement le même chemin que le site et le mobile (clé
 * PUBLIQUE + la fonction partagée `indexRatingByProduct`).
 *
 * Usage : npx tsx scripts/_smoke-product-ratings.mts [sellerId]
 */

import { readFileSync } from "node:fs";

function loadEnv(): void {
  const content = readFileSync(".env.local", "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    if (!process.env[line.slice(0, separator)]) {
      process.env[line.slice(0, separator)] = line.slice(separator + 1);
    }
  }
}

async function main(): Promise<void> {
  loadEnv();

  const sellerId = process.argv[2] ?? "9ca2fde2-31e8-401f-ab7a-55a4df0d7871";

  const { createClient } = await import("@supabase/supabase-js");
  const { indexRatingByProduct } = await import(
    "../app/lib/products/marketplaceCatalog.js"
  );

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY absents de .env.local",
    );
  }

  // Clé publique : c'est le chemin réellement utilisé par le web et le mobile.
  const supabase = createClient(url, anonKey);

  const { data: products, error } = await supabase
    .from("products")
    .select("id, name, rating, sold")
    .eq("seller_id", sellerId)
    .eq("is_active", true);

  if (error) throw new Error(`Lecture des produits impossible : ${error.message}`);

  const ids = (products ?? []).map((row) => String(row.id));

  const { data: reviewRows, error: reviewsError } = ids.length
    ? await supabase.from("reviews").select("product_id, rating").in("product_id", ids)
    : { data: [], error: null };

  if (reviewsError) throw new Error(`Lecture des avis impossible : ${reviewsError.message}`);

  const aggregates = indexRatingByProduct(reviewRows ?? []);

  console.log(
    JSON.stringify(
      {
        vendeur: sellerId,
        avisLus: (reviewRows ?? []).length,
        produits: (products ?? []).map((row) => {
          const aggregate = aggregates.get(String(row.id));
          return {
            produit: row.name,
            colonneProductsRating: row.rating,
            noteAffichee: aggregate ? aggregate.rating : null,
            avisAffiches: aggregate ? aggregate.count : 0,
            unitesVendues: row.sold,
          };
        }),
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
