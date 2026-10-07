/**
 * IBXpress — contrôle d'encodage (LECTURE SEULE, n'écrit jamais).
 *
 * Signale les fichiers dont le texte a été doublement encodé : c'est ce qui
 * affiche des suites de caractères parasites à la place des accents. La
 * détection est générique
 * (voir `scripts/lib/encoding.mjs`) : elle ne dépend d'aucune liste de cas
 * connus, donc elle attrape aussi les caractères qu'on n'avait pas prévus.
 *
 * USAGE
 *   node scripts/check-encoding.mjs            (tout le projet)
 *   node scripts/check-encoding.mjs app/lib    (un dossier précis)
 *
 * Code de sortie : 0 si tout est propre, 1 sinon.
 */
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, extname, relative } from "node:path";
import { lignesAbimees, reparerEncodage } from "./lib/encoding.mjs";

const demandes = process.argv.slice(2).filter((argument) => !argument.startsWith("--"));
const RACINES = demandes.length > 0 ? demandes : ["app", "tests", "prisma", "scripts"];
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

const problemes = [];
for (const fichier of fichiers) {
  const texte = readFileSync(fichier, "utf8");
  const lignes = lignesAbimees(texte);
  if (lignes.length === 0) continue;

  const contenu = texte.split(/\r?\n/);
  problemes.push({
    fichier: relative(process.cwd(), fichier),
    lignes,
    exemples: lignes.slice(0, 3).map((numero) => ({
      avant: contenu[numero - 1].trim().slice(0, 80),
      apres: reparerEncodage(contenu[numero - 1]).trim().slice(0, 80),
    })),
  });
}

console.log(`Fichiers analysés : ${fichiers.length}`);

if (problemes.length === 0) {
  console.log("Encodage OK : aucun texte doublement encodé.");
  process.exit(0);
}

console.log(`\n${problemes.length} fichier(s) à corriger :`);
for (const probleme of problemes) {
  console.log(`  ${probleme.fichier} — ligne(s) ${probleme.lignes.join(", ")}`);
  for (const exemple of probleme.exemples) {
    console.log(`      avant : ${exemple.avant}`);
    console.log(`      apres : ${exemple.apres}`);
  }
}
console.log("\nRéparation : node scripts/fix-encoding.mjs <chemin> --apply");
process.exit(1);
