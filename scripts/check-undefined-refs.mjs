/**
 * IBXpress – GARDE-FOU : plus jamais d'identifiant non défini dans les pages.
 *
 * POURQUOI CE CONTRÔLE EXISTE
 *   `tsconfig.json` a `checkJs: false`. Les fichiers `.jsx` ne sont donc PAS
 *   vérifiés par `npm run typecheck` : un nom utilisé mais non défini (par
 *   exemple une constante supprimée alors qu'elle sert encore) ne se voit
 *   qu'à l'exécution — c'est-à-dire devant l'utilisateur :
 *
 *       PROFILE_LINKS is not defined  (TopNavbar.jsx, au clic sur le menu)
 *
 *   Ce script active `checkJs` sur tout `app/` et n'échoue QUE sur les erreurs
 *   qui provoquent un plantage réel :
 *     TS2304  identifiant non défini      (« Cannot find name 'X' »)
 *     TS2552  identifiant probablement mal orthographié
 *     TS2305  un module n'exporte pas ce membre
 *     TS2307  module introuvable
 *     TS2724  export inexistant (nom proche)
 *   Les autres codes (TS2339 « telle propriété n'existe pas », TS7006 « any
 *   implicite »…) sont normaux en JavaScript et ne sont PAS des plantages : ils
 *   sont donc ignorés.
 *
 * Usage : node scripts/check-undefined-refs.mjs
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const configPath = path.join(root, "scripts", "tsconfig.checkjs.json");

/** Codes d'erreur qui font réellement planter l'application. */
const FATAL_CODES = ["TS2304", "TS2552", "TS2305", "TS2307", "TS2724"];

const tscPath = path.join(root, "node_modules", "typescript", "bin", "tsc");

if (!existsSync(configPath)) {
  console.error(`Configuration absente : ${configPath}`);
  process.exit(2);
}

const result = spawnSync(process.execPath, [tscPath, "-p", configPath], {
  cwd: root,
  encoding: "utf8",
  shell: false,
});

const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
const lines = output.split(/\r?\n/);

const fatal = lines.filter((line) => FATAL_CODES.some((code) => line.includes(`error ${code}`)));

// Le fichier de sortie n'est pas utilisé par le script : on n'en garde aucun.
if (!fatal.length) {
  console.log("Aucun identifiant non défini : les pages ne peuvent pas planter pour cette raison.");
  process.exit(0);
}

console.error(`Identifiant(s) non défini(s) détecté(s) — ${fatal.length} ligne(s) :`);
for (const line of fatal) console.error(`  ${line.trim()}`);
console.error(
  "\nCorrigez ces références (import manquant, constante supprimée) avant de livrer : " +
    "ce sont exactement les erreurs qui s'affichent à l'utilisateur.",
);
process.exit(1);
