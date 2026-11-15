import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/**
 * Garde anti-régression : en mode OSM, AUCUN code Google ne doit être chargé.
 * On vérifie la STRUCTURE du module : l'import du fournisseur Google doit être
 * DYNAMIQUE et cantonné à la branche `google`. Un import statique en tête de
 * fichier ferait charger (et potentiellement appeler) Google en mode OSM.
 */
test("façade cartes : l'import du fournisseur Google reste dynamique et isolé", () => {
  const file = path.join(process.cwd(), "app", "lib", "maps", "index.ts");
  const source = fs.readFileSync(file, "utf8");

  /* Aucun import statique du dossier Google en tête de fichier. */
  const staticImport = /^\s*import\s+[^;]*from\s+["'][^"']*delivery\/maps[^"']*["']/m;
  assert.equal(staticImport.test(source), false, "aucun import statique du fournisseur Google");

  /* Les seules occurrences doivent être des imports dynamiques. */
  const dynamicImports = source.match(/import\(\s*["'][^"']*delivery\/maps[^"']*["']\s*\)/g) ?? [];
  assert.ok(dynamicImports.length > 0, "le code Google doit rester présent (non supprimé)");

  /* Chaque appel Google est dans une fonction dédiée, atteinte après la bascule. */
  assert.ok(source.includes("config.provider === \"google\""), "la bascule MAP_PROVIDER doit exister");
  assert.ok(source.includes("getGoogleRoute"), "la branche Google doit exister");
});

test("façade cartes : la clé ORS n'est jamais écrite dans un log", () => {
  const file = path.join(process.cwd(), "app", "lib", "maps", "orsClient.ts");
  const source = fs.readFileSync(file, "utf8");

  /* Une seule écriture autorisée : le journal d'usage, qui n'inclut pas la clé. */
  const logLines = source.split("\n").filter((line) => line.includes("console.log"));
  for (const line of logLines) {
    assert.equal(line.includes("apiKey"), false, `log exposant la clé : ${line.trim()}`);
    assert.equal(line.includes("Authorization"), false, `log exposant l'en-tête : ${line.trim()}`);
  }
});
