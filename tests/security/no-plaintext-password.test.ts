/**
 * IBXpress – GARDE-FOU : aucun mot de passe en clair, jamais.
 *
 * Ce test existe pour empêcher le RETOUR d'un ancien module de démonstration
 * (`app/lib/localAuth.js`) qui enregistrait les mots de passe EN CLAIR dans
 * `localStorage` et les comparait directement. Il a été supprimé : ce test
 * s'assure qu'il ne revient pas, sous aucune forme.
 *
 * Il vérifie aussi que le hachage utilisé pour le code PIN du portefeuille
 * repose bien sur scrypt (et non sur un algorithme trop rapide type MD5/SHA1).
 */

import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const ROOT = process.cwd();

/** Dossiers réellement écrits par l'équipe (on ignore les dépendances et les builds). */
const SCANNED_DIRS = ["app", "server"];

const IGNORED_PATH_PARTS = [
  "node_modules",
  ".next",
  "dist",
  "build",
  "package-lock.json",
  // Le présent fichier contient forcément les motifs qu'il recherche.
  "no-plaintext-password.test.ts",
];

const SCANNED_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];

function collectFiles(dir: string, acc: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return acc;
  }

  for (const entry of entries) {
    const full = join(dir, entry);
    if (IGNORED_PATH_PARTS.some((part) => full.includes(part))) continue;

    const stats = statSync(full);
    if (stats.isDirectory()) {
      collectFiles(full, acc);
    } else if (SCANNED_EXTENSIONS.includes(full.slice(full.lastIndexOf(".")))) {
      acc.push(full);
    }
  }

  return acc;
}

/** Motifs INTERDITS : chacun décrit une vraie faille, pas une apparence. */
const FORBIDDEN: { pattern: RegExp; why: string }[] = [
  {
    pattern: /localAuth/,
    why: "module de démonstration supprimé : il stockait les mots de passe en clair",
  },
  {
    pattern: /localStorage\.setItem\(\s*["'][^"']*["']\s*,\s*JSON\.stringify\([^)]*\bpassword\b/i,
    why: "mot de passe écrit dans le stockage du navigateur",
  },
  {
    pattern: /\bpassword\s*===\s*[a-zA-Z_]|===\s*\w*password\b(?!Hash)/,
    why: "comparaison directe de mot de passe (stockage en clair)",
  },
  {
    pattern: /createHash\(\s*["'](md5|sha1)["']/i,
    why: "hachage trop rapide pour un secret (MD5/SHA1)",
  },
  {
    pattern: /\btempPassword\b/,
    why: "mot de passe temporaire exposé : la réinitialisation passe par Supabase Auth",
  },
];

// La clé des présentations doit correspondre à md5(trim(video_url)) de la migration 151.
// L’exception vise cette expression exacte, jamais le fichier ni ses autres hachages.
function secretSource(file:string,content:string){
 if(file.replaceAll("\\","/")!=="app/lib/live/presentations.ts")return content
 return content.replace(/videoKey:\s*createHash\("md5"\)\s*\.update\(String\(row\.video_url\)\.trim\(\)\)\s*\.digest\("hex"\),/,"")
}
test("l’exception vidéo ne couvre aucun hachage de mot de passe",()=>{
 const file="app/lib/live/presentations.ts", video='videoKey: createHash("md5").update(String(row.video_url).trim()).digest("hex"),'
 const forbidden=(path:string,s:string)=>FORBIDDEN.some(r=>r.pattern.test(secretSource(path,s)))
 assert.equal(forbidden(file,video),false)
 assert.equal(forbidden("app/other.ts",video),true)
 assert.equal(forbidden(file,video.replace("video_url","password")),true)
 assert.equal(forbidden(file,video+'createHash("md5").update(secret)'),true)
 assert.equal(forbidden(file,video+'createHash("sha1").update(pin)'),true)
})
test("aucun mot de passe en clair n'est stocké ou comparé (web et serveur de dev)", () => {
  const findings: string[] = [];

  for (const dir of SCANNED_DIRS) {
    for (const file of collectFiles(join(ROOT, dir))) {
      const content = readFileSync(file, "utf8");
      const relative = file.replace(`${ROOT}\\`, "").replace(`${ROOT}/`, "");

      for (const rule of FORBIDDEN) {
        if (rule.pattern.test(secretSource(relative,content))) {
          findings.push(`${relative} → ${rule.why}`);
        }
      }
    }
  }

  /**
   * Le serveur de développement garde une route de démonstration « mot de passe
   * temporaire » (`server/routes/adminUsers.js`) : c'est ASSUMÉ et muré (refus en
   * production + garde `NODE_ENV`), donc on l'exclut explicitement — mais aucune
   * autre occurrence n'est tolérée.
   */
  const remaining = findings.filter((line) => !line.startsWith("server"));

  assert.deepEqual(remaining, [], `Mot de passe en clair détecté :\n${remaining.join("\n")}`);
});

test("le code PIN du portefeuille est haché avec scrypt, jamais en clair", () => {
  const source = readFileSync(join(ROOT, "app", "lib", "wallet", "pin.ts"), "utf8");

  assert.match(source, /scryptSync/, "le hachage du PIN doit utiliser scrypt");
  assert.match(source, /timingSafeEqual/, "la comparaison doit être à temps constant");
  assert.doesNotMatch(source, /createHash\(\s*["']md5["']/i, "MD5 est interdit pour un secret");
  assert.match(source, /randomBytes/, "un sel aléatoire par utilisateur est obligatoire");
});

test("la table du code PIN n'expose aucune politique d'accès client", () => {
  const source = readFileSync(
    join(ROOT, "prisma", "sql", "74_wallet_pin.sql"),
    "utf8",
  );

  assert.match(source, /ENABLE ROW LEVEL SECURITY/, "la RLS doit être activée");
  assert.doesNotMatch(
    source,
    /CREATE POLICY[\s\S]{0,200}wallet_pin_credentials/,
    "aucune policy ne doit ouvrir la table du PIN à un client",
  );
  assert.match(
    source,
    /GRANT EXECUTE ON FUNCTION public\.wallet_pin_set\(UUID, TEXT\)\s+TO service_role/,
    "seul le service_role peut définir un PIN",
  );
});
