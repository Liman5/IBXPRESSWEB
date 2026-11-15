import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/**
 * AUDIT DES JOURNAUX (exigence de confidentialité).
 *
 * Interdit dans TOUT log du module cartographique :
 *   * la clé d'API (`ORS_API_KEY`, en-tête `Authorization`) ;
 *   * une adresse de client (paramètre `text=`, `q=`, `query`).
 *
 * Autorisé : le type d'appel, le statut HTTP et les en-têtes `x-ratelimit-*`.
 */

const MAPS_DIR = path.join(process.cwd(), "app", "lib", "maps");

function logLines(source: string): string[] {
  const lines = source.split(/\r?\n/);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (/console\.(log|warn|error|info)/.test(lines[i])) {
      /* On capture l'appel et les 2 lignes suivantes (gabarits multi-lignes). */
      out.push(lines.slice(i, i + 3).join(" "));
    }
  }
  return out;
}

test("aucun journal du module cartographique ne contient la clé d'API", () => {
  const files = fs.readdirSync(MAPS_DIR).filter((f) => f.endsWith(".ts"));
  assert.ok(files.length > 0);

  for (const file of files) {
    const source = fs.readFileSync(path.join(MAPS_DIR, file), "utf8");
    for (const line of logLines(source)) {
      assert.equal(line.includes("apiKey"), false, `${file} : clé dans un log → ${line.trim()}`);
      assert.equal(line.includes("ORS_API_KEY"), false, `${file} : nom de clé dans un log`);
      assert.equal(line.includes("Authorization"), false, `${file} : en-tête d'auth dans un log`);
    }
  }
});

test("aucun journal du module cartographique ne contient une adresse recherchée", () => {
  const files = fs.readdirSync(MAPS_DIR).filter((f) => f.endsWith(".ts"));

  for (const file of files) {
    const source = fs.readFileSync(path.join(MAPS_DIR, file), "utf8");
    for (const line of logLines(source)) {
      for (const needle of ["text=", "q=", "query=", "address"]) {
        assert.equal(line.includes(needle), false, `${file} : adresse dans un log → ${line.trim()}`);
      }
    }
  }
});

test("le journal d'usage expose uniquement type, statut et quotas", () => {
  const source = fs.readFileSync(path.join(MAPS_DIR, "orsClient.ts"), "utf8");
  assert.ok(source.includes('[maps] ${kind} status=${status}'), "format de journal attendu");
  assert.ok(source.includes("x-ratelimit"), "les quotas doivent être journalisés");
});
