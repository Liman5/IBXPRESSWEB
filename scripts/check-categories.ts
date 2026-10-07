/**
 * IBXpress — « quand je choisis une catégorie dans la boutique, rien ne change »
 * (LECTURE SEULE : aucun écriture, aucun secret affiché).
 *
 * La vitrine filtre par ÉGALITÉ STRICTE : `produit.category === valeur choisie`.
 * Si la base contient une autre forme (ancienne valeur, libellé français,
 * minuscules), aucune correspondance n'est trouvée et la liste semble ne pas
 * réagir. Ce script lit les valeurs RÉELLEMENT enregistrées, les compare aux
 * catégories proposées par la boutique, et rejoue les deux comparaisons :
 *   1. égalité stricte  → ce que fait le filtre AUJOURD'HUI ;
 *   2. forme normalisée → ce que ferait un filtre tolérant.
 *
 * Usage :   node --import tsx scripts/check-categories.ts
 */

import { readFileSync } from "node:fs";

import { createClient } from "@supabase/supabase-js";

import { CATEGORIES } from "../app/lib/mockMarketplace";
import { normalizeShopCategory } from "../app/lib/products/categories";

function envFromFile(path) {
  const out = {};
  let raw = "";
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return out;
  }
  for (const line of raw.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (match) out[match[1]] = match[2];
  }
  return out;
}

const env = { ...envFromFile(".env.local"), ...envFromFile(".env"), ...process.env };
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.log("URL ou clé service absente de .env.local : impossible de lire la base.");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

const { data, error } = await supabase.from("products").select("category").limit(5000);

if (error) {
  console.log(`Lecture impossible : ${error.message}`);
  process.exit(1);
}

const rows = data ?? [];
console.log(`Produits lus : ${rows.length}`);

/** Valeurs telles qu'elles sont enregistrées (espaces compris). */
const compteBrut = new Map();
for (const row of rows) {
  const value = typeof row.category === "string" ? row.category : "(vide)";
  compteBrut.set(value, (compteBrut.get(value) ?? 0) + 1);
}

console.log("\n① Ce qui est ENREGISTRÉ dans products.category :");
for (const [value, count] of [...compteBrut.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`   ${String(count).padStart(5)}  « ${value} »`);
}

console.log("\n② Ce que le filtre de la boutique trouve (comparaison stricte) :");
const boutique = CATEGORIES.filter((cat) => cat.slug !== "all");
let cassées = 0;
for (const cat of boutique) {
  const strict = rows.filter((row) => row.category === cat.value).length;
  const tolérant = rows.filter((row) => normalizeShopCategory(row.category) === cat.value).length;
  const alerte = strict === 0 && tolérant > 0 ? "  ← INVISIBLE aujourd'hui" : "";
  if (alerte) cassées += 1;
  console.log(
    `   ${cat.value.padEnd(20)} stricte=${String(strict).padStart(5)}  normalisée=${String(tolérant).padStart(5)}${alerte}`,
  );
}

console.log("\n③ Verdict :");
if (cassées === 0) {
  console.log("   Aucune catégorie perd des produits à cause de la casse ou des accents.");
} else {
  console.log(
    `   ${cassées} catégorie(s) existent en base sous une AUTRE forme : le filtre strict ne les trouve pas.`,
  );
}
