/**
 * IBXpress – génère le MIROIR web de l'arbre de catégories.
 *
 *   node scripts/sync-category-tree.mjs
 *
 * Source : IBXpressMobile/src/data/categoryTree.ts (référence unique)
 * Cible  : app/lib/marketplace/categoryTree.js
 *
 * Le script ne réécrit que les annotations TypeScript : les DONNÉES (ids,
 * libellés, sous-catégories) sont recopiées telles quelles, donc les deux
 * plateformes ne peuvent pas diverger.
 */
import fs from "node:fs";

const SOURCE = "C:/IBXpressMobile/src/data/categoryTree.ts";
const TARGET = "C:/IBXPRESSWEB/app/lib/marketplace/categoryTree.js";

let text = fs.readFileSync(SOURCE, "utf8").replace(/\r\n/g, "\n");

/* 1) En-tête : adaptation du commentaire (le miroir est généré). */
const bodyStart = text.indexOf("export type Subcategory");
if (bodyStart < 0) throw new Error("Bloc de types introuvable : source inattendue.");
const header = `/**
 * IBXpress – ARBRE DE CATÉGORIES (miroir web, GÉNÉRÉ).
 *
 * ⚠️ FICHIER GÉNÉRÉ — ne pas modifier à la main.
 * Source : IBXpressMobile/src/data/categoryTree.ts
 * Commande : node scripts/sync-category-tree.mjs
 *
 * Mêmes ids et mêmes libellés que le mobile : le web et l'application
 * filtrent donc EXACTEMENT les mêmes sous-catégories.
 */
`;
let body = text.slice(bodyStart);

/* 2) Suppression des types (2 blocs `export type X = {...};`). */
body = body.replace(/export type \w+ = \{[\s\S]*?\n\};\n\n/g, "");

/* 3) Annotations et generics TypeScript → JavaScript. */
const replacements = [
  ["const RAW: Array<[string, string, string]>", "const RAW"],
  ["export const CATEGORY_TREE: CategoryNode[]", "export const CATEGORY_TREE"],
  ["export function categoryById(id: string | null | undefined): CategoryNode | null {", "export function categoryById(id) {"],
  [
    "export function subcategoryById(\n  id: string | null | undefined,\n): { category: CategoryNode; subcategory: Subcategory } | null {",
    "export function subcategoryById(id) {",
  ],
  ["export function categoryTreeProblems(): string[] {", "export function categoryTreeProblems() {"],
  ["const problems: string[] = [];", "const problems = [];"],
  ["const categoryIds = new Set<string>();", "const categoryIds = new Set();"],
  ["const categoryNames = new Set<string>();", "const categoryNames = new Set();"],
  ["const subIds = new Set<string>();", "const subIds = new Set();"],
  ["const subNames = new Map<string, string>();", "const subNames = new Map();"],
  ["function slugify(value: string): string {", "function slugify(value) {"],
  ['if (typeof __DEV__ !== "undefined" && __DEV__) {', 'if (process.env.NODE_ENV !== "production") {'],
  ["    // eslint-disable-next-line no-console\n", ""],
];

for (const [from, to] of replacements) {
  if (!body.includes(from)) {
    console.log(`!! motif absent (ignoré) : ${from.split("\n")[0]}`);
    continue;
  }
  body = body.split(from).join(to);
}

fs.writeFileSync(TARGET, header + body.replace(/\n/g, "\r\n"), "utf8");

/* 4) Contrôle : les deux fichiers portent-ils les mêmes ids ? */
const ids = (source) =>
  [...fs.readFileSync(source, "utf8").matchAll(/\["([a-z0-9-]+)", "/g)].map((match) => match[1]);
const sourceIds = ids(SOURCE);
const targetIds = ids(TARGET);
const same = sourceIds.length === targetIds.length && sourceIds.every((id, index) => id === targetIds[index]);

console.log(`Catégories : source=${sourceIds.length} miroir=${targetIds.length} identiques=${same}`);
console.log(same ? "✅ Miroir à jour." : "❌ DIVERGENCE entre les deux fichiers.");
