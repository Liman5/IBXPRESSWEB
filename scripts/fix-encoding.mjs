/**
 * IBXpress — répare les textes doublement encodés (accents « mal formés »).
 *
 * SIMULATION PAR DÉFAUT : rien n'est écrit tant que `--apply` n'est pas donné.
 * La correction s'appuie sur un décodage réel des suites d'octets Windows-1252
 * relues en UTF-8 (voir `scripts/lib/encoding.mjs`) — aucune table de cas
 * particuliers, et le texte correct n'est jamais touché.
 *
 * USAGE
 *   node scripts/fix-encoding.mjs app/category            (simulation)
 *   node scripts/fix-encoding.mjs app/category --apply    (écriture)
 *   node scripts/fix-encoding.mjs --apply                 (tout `app`)
 */
import { readdirSync, readFileSync, writeFileSync, statSync, existsSync } from "node:fs";
import { join, extname, relative } from "node:path";
import { lignesAbimees, reparerEncodage } from "./lib/encoding.mjs";

const arguments_ = process.argv.slice(2);
const appliquer = arguments_.includes("--apply");
const demandes = arguments_.filter((argument) => !argument.startsWith("--"));
const RACINES = demandes.length > 0 ? demandes : ["app"];
const EXTENSIONS = new Set([".js", ".jsx", ".ts", ".tsx", ".css", ".sql", ".mjs", ".md"]);
const IGNORES = new Set(["node_modules", ".next", ".git", ".expo", "dist"]);

const fichiers = [];
function parcourir(dossier) {
  for (const entree of readdirSync(dossier)) {
    if (IGNORES.has(entree)) continue;
    const complet = join(dossier, entree);
    if (statSync(complet).isDirectory()) {
      parcourir(complet);
      continue;
    }
    if (EXTENSIONS.has(extname(entree))) fichiers.push(complet);
  }
}
for (const racine of RACINES) if (existsSync(racine)) parcourir(racine);

let corriges = 0;
for (const fichier of fichiers) {
  const original = readFileSync(fichier, "utf8");
  const corrige = reparerEncodage(original);
  if (corrige === original) continue;

  corriges += 1;
  console.log(`\n${appliquer ? "CORRIGÉ" : "À CORRIGER"} : ${relative(process.cwd(), fichier)}`);
  const avant = original.split(/\r?\n/);
  const apres = corrige.split(/\r?\n/);
  for (const numero of lignesAbimees(original)) {
    console.log(`  ligne ${numero}`);
    console.log(`    avant : ${avant[numero - 1].trim().slice(0, 95)}`);
    console.log(`    apres : ${apres[numero - 1].trim().slice(0, 95)}`);
  }

  // UTF-8 SANS BOM : un BOM casserait la première ligne du fichier.
  if (appliquer) writeFileSync(fichier, corrige, { encoding: "utf8" });
}

console.log(`\nFichiers analysés : ${fichiers.length} · fichiers concernés : ${corriges}`);
if (corriges === 0) {
  console.log("Rien à corriger : tous les accents sont corrects.");
} else if (!appliquer) {
  console.log("Simulation terminée. Relancez avec --apply pour écrire.");
}
