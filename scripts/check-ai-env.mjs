/**
 * IBXpress – Diagnostic des variables d'environnement de l'IA.
 *
 * UTILISATION :  node scripts/check-ai-env.mjs
 *
 * CE QU'IL VÉRIFIE
 *   1. les noms EXACTEMENT attendus par l'IBX AI Core sont présents ;
 *   2. quelles clés de fournisseur sont réellement renseignées (valeur masquée) ;
 *   3. les noms proches mais NON lus par le code (piège classique) ;
 *   4. les doublons de clés et les lignes non reconnues (sans « = ») ;
 *   5. le verdict : l'IA est-elle prête, en attente d'une clé, ou coupée ?
 *
 * Il n'affiche JAMAIS une clé en clair. Aucune dépendance : lecture de fichier.
 */

import { existsSync, readFileSync } from "node:fs";

const FILES = [".env.local", ".env"];

/** Variables lues par le code (le reste est ignoré par l'IBX AI Core). */
const EXPECTED = [
  "IBX_AI_ENABLED",
  "IBX_AI_DEFAULT_PROVIDER",
  "IBX_AI_TEXT_MODEL",
  "IBX_AI_VISION_MODEL",
  "IBX_AI_IMAGE_MODEL",
  "IBX_AI_EMBED_MODEL",
  "IBX_AI_IMAGE_EDIT_MODEL",
  "IBX_AI_DEEPSEEK_MODEL",
  "IBX_AI_GEMINI_MODEL",
  "IBX_AI_OPENAI_MODEL",
  "IBX_AI_DAILY_BUDGET_USD",
  "IBX_AI_MONTHLY_BUDGET_USD",
  "IBX_AI_USER_DAILY_LIMIT",
  "IBX_AI_VECTOR_SEARCH",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "DEEPSEEK_API_KEY",
];

/** Noms qui « ressemblent » à une clé mais ne sont PAS lus par IBXpress. */
const LOOKALIKES = [
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "GOOGLE_API_KEY",
  "ANTHROPIC_API_KEY",
  "CLAUDE_API_KEY",
  "MISTRAL_API_KEY",
];

const PROVIDER_KEYS = ["OPENAI_API_KEY", "GEMINI_API_KEY", "DEEPSEEK_API_KEY"];

function parse(content) {
  const values = new Map();
  const duplicates = [];
  const orphans = [];

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;

    const separator = line.indexOf("=");
    if (separator < 1) {
      orphans.push(line);
      continue;
    }

    const key = line.slice(0, separator).trim();
    if (values.has(key)) duplicates.push(key);

    // Valeur : espaces retirés, guillemets éventuels enlevés. Un commentaire en
    // fin de ligne est conservé tel quel (il est signalé plus bas s'il y en a).
    values.set(key, line.slice(separator + 1).trim().replace(/^["']|["']$/g, ""));
  }

  return { values, duplicates, orphans };
}

/** Valeur affichable sans jamais révéler une clé. */
function mask(key, value) {
  if (value.length === 0) return "(vide)";
  if (key.endsWith("_API_KEY")) return `•••• ${value.slice(-4)} (${value.length} caractères)`;
  return value;
}

const file = FILES.find((candidate) => existsSync(candidate));
if (!file) {
  console.log("✖ Aucun fichier .env.local ni .env trouvé à la racine.");
  process.exit(1);
}

const content = readFileSync(file, "utf8");
const { values, duplicates, orphans } = parse(content);

console.log(`\nFichier analysé : ${file}\n`);

console.log("① Variables attendues par l'IBX AI Core");
for (const key of EXPECTED) {
  const present = values.has(key);
  console.log(
    `  ${present ? "✔" : "·"} ${key.padEnd(28)} ${
      present ? mask(key, values.get(key) ?? "") : "absente (valeur : défaut du code)"
    }`,
  );
}

const missing = EXPECTED.filter((key) => !values.has(key));
console.log(
  `\n② Verdict\n  Clés de fournisseur renseignées : ${
    PROVIDER_KEYS.filter((key) => (values.get(key) ?? "").length > 0).length
  } sur 3`,
);

const configured = PROVIDER_KEYS.filter((key) => (values.get(key) ?? "").length > 0);
const enabled = ["1", "true", "yes", "oui", "on"].includes(
  (values.get("IBX_AI_ENABLED") ?? "").toLowerCase(),
);

if (configured.length === 0) {
  console.log(
    "  → IA ACTIVÉE mais AUCUN fournisseur : les fonctions affichent « IA sans fournisseur » "
      + "tant qu'aucune clé n'est posée. Les suggestions animées expliquent ce qui s'activera.",
  );
} else if (!enabled) {
  console.log(
    `  → Clé(s) présente(s) (${configured.join(", ")}) mais IBX_AI_ENABLED ne vaut pas 1 : `
      + "l'IA reste coupée par le repli. Activez-la aussi depuis /admin > Centre de contrôle IA.",
  );
} else {
  console.log(`  → IA PRÊTE (${configured.join(", ")}). Redémarrez le serveur pour en tenir compte.`);
}

const lookalikes = LOOKALIKES.filter((key) => values.has(key));
if (lookalikes.length > 0) {
  console.log(
    `\n⚠️  Noms proches mais NON lus par IBXpress (${lookalikes.join(", ")}).\n`
      + "   Gemini doit être écrit GEMINI_API_KEY, OpenAI OPENAI_API_KEY, DeepSeek DEEPSEEK_API_KEY.",
  );
}

if (missing.length > 0) {
  console.log(`\n· Variables absentes (facultatif) : ${missing.join(", ")}`);
}

if (duplicates.length > 0) {
  console.log(`\n⚠️  Clés présentes plusieurs fois (la dernière gagne) : ${duplicates.join(", ")}`);
}

if (orphans.length > 0) {
  console.log(
    `\n⚠️  Lignes NON reconnues (sans « = ») — souvent un copier-coller malheureux :\n   ${orphans
      .map((line) => `« ${line} »`)
      .join("\n   ")}`,
  );
}

console.log("\nRappel : aucune clé ne doit être préfixée NEXT_PUBLIC_\n");
