/**
 * IBXpress – garde-fous statiques du live.
 *
 * Ces tests ne lancent ni navigateur ni base : ils relisent le code et la
 * migration de confidentialité. Ils empêchent les régressions les plus coûteuses
 * avant une mise en production :
 *   1. aucun module LiveKit ne doit être importé ailleurs que dans les fichiers
 *      prévus (le reste du site ne paie donc pas son poids) ;
 *   2. le chat ne doit JAMAIS utiliser l'e-mail comme nom affiché ;
 *   3. la migration RLS doit retirer les colonnes personnelles aux clients.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const ROOT = process.cwd();

function listFiles(directory: string): string[] {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(absolute));
    else if (/\.(js|jsx|ts|tsx)$/.test(entry.name)) files.push(absolute);
  }
  return files;
}

function relative(file: string): string {
  return path.relative(ROOT, file).replace(/\\/g, "/");
}

const APP_FILES = listFiles(path.join(ROOT, "app")).map((file) => ({
  path: relative(file),
  content: fs.readFileSync(file, "utf8"),
}));

describe("live – isolation du code LiveKit", () => {
  it("le SDK navigateur n'est importé que par le hook du live", () => {
    // On cherche de VRAIS imports (statiques ou dynamiques), pas une simple
    // mention dans un commentaire : le commentaire du verrou /live cite le nom
    // du paquet pour expliquer pourquoi il n'est PAS chargé.
    const importPattern =
      /(?:from\s+["']livekit-client["']|import\s*\(\s*["']livekit-client["']\s*\))/;
    const matches = APP_FILES.filter((file) => importPattern.test(file.content)).map(
      (file) => file.path,
    );

    assert.deepEqual(matches, ["app/lib/live/useLiveRoom.ts"]);
  });

  it("le SDK serveur n'est importé que par le pont serveur du live", () => {
    const importPattern = /from\s+["']livekit-server-sdk["']/;
    const matches = APP_FILES.filter((file) => importPattern.test(file.content)).map(
      (file) => file.path,
    );

    assert.deepEqual(matches, ["app/lib/live/livekit.ts"]);
  });
});

describe("live – aucune donnée personnelle dans le chat", () => {
  it("le service n'utilise pas l'e-mail comme nom affiché", () => {
    const service = APP_FILES.find((file) => file.path === "app/lib/live/service.ts");
    const access = APP_FILES.find((file) => file.path === "app/lib/live/access.ts");
    assert.ok(service && access);
    assert.equal(service.content.includes('"full_name, email"'), false);
    assert.equal(access.content.includes('"full_name, email"'), false);
  });

  it("la migration 91 retire author_id/deleted_by aux clients", () => {
    const sql = fs.readFileSync(
      path.join(ROOT, "prisma/sql/91_live_privacy.sql"),
      "utf8",
    );

    assert.match(sql, /REVOKE ALL ON public\.live_messages FROM anon, authenticated;/);
    assert.match(
      sql,
      /GRANT SELECT \(id, live_id, author_name, is_seller, body, created_at\)\s+ON public\.live_messages TO anon, authenticated;/,
    );
    // Aucun GRANT ne doit mentionner une colonne personnelle.
    assert.equal(/GRANT SELECT[^;]*author_id/.test(sql), false);
    assert.equal(/GRANT SELECT[^;]*deleted_by/.test(sql), false);
    assert.match(sql, /CHECK \(author_name NOT LIKE '%@%'\)/);
    assert.match(sql, /REVOKE ALL ON public\.live_bans FROM anon, authenticated;/);
    assert.match(sql, /REVOKE ALL ON public\.live_reports FROM anon, authenticated;/);
  });
});

describe("live – lectures compatibles avec les permissions par colonne", () => {
  it("aucune lecture select('*') sur live_messages, live_bans, live_reports", () => {
    // Depuis la migration 91, seules quelques colonnes de live_messages sont
    // lisibles par un client. Un `select('*')` casserait avec « permission
    // denied for column … ». Toutes les lectures doivent être explicites.
    const forbidden =
      /\.from\(\s*["']live_(messages|bans|reports)["']\s*\)[\s\S]{0,240}?\.select\(\s*["']\*["']\s*\)/;

    const offenders = APP_FILES.filter((file) => forbidden.test(file.content)).map(
      (file) => file.path,
    );

    assert.deepEqual(offenders, []);
  });
});

describe("live – compteur de débit partagé", () => {
  it("la migration 90 crée une fonction atomique réservée au serveur", () => {
    const sql = fs.readFileSync(
      path.join(ROOT, "prisma/sql/90_rate_limit_counters.sql"),
      "utf8",
    );

    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.consume_rate_limit/);
    assert.match(sql, /ON CONFLICT \(bucket_key\) DO UPDATE/);
    assert.match(sql, /REVOKE ALL ON public\.rate_limit_counters FROM anon, authenticated;/);
    assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.consume_rate_limit/);
  });

  it("aucun compteur en mémoire ne subsiste dans le module de débit", () => {
    const module = fs.readFileSync(
      path.join(ROOT, "app/lib/live/rateLimit.ts"),
      "utf8",
    );
    assert.equal(module.includes("new Map("), false);
    assert.equal(module.includes("allowWithinWindow"), false);
    assert.match(module, /consume_rate_limit/);
  });
});
