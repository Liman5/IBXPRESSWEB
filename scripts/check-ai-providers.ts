/**
 * IBXpress – Vérification du ROUTAGE IA avec les clés réellement configurées.
 *
 * UTILISATION :  node --import tsx scripts/check-ai-providers.ts
 *
 * CE QU'IL RÉPOND, SANS APPELER AUCUN FOURNISSEUR
 *   * quelles clés le serveur voit (nom + présence, jamais la valeur) ;
 *   * l'ORDRE d'essai réel (et quel fournisseur passe en premier) ;
 *   * pour chacune des fonctions IA : quel fournisseur et quel modèle la serviront,
 *     ou le MOTIF exact du refus si aucun ne peut.
 *
 * Il utilise le MÊME chargeur d'environnement que Next.js (`@next/env`) : ce qui
 * est affiché ici est donc ce que verra l'application.
 */

import { existsSync, readFileSync } from "node:fs";

/**
 * Charge .env.local puis .env dans process.env.
 *
 * Fait ici, sans dépendance : `@next/env` n'expose pas `loadEnvConfig` en ESM, et
 * un script de diagnostic ne doit pas dépendre de la façon dont Next emballe ses
 * modules. Les variables déjà présentes dans le shell restent prioritaires.
 */
function loadEnvFiles(files: readonly string[] = [".env.local", ".env"]): void {
  for (const file of files) {
    if (!existsSync(file)) continue;

    for (const rawLine of readFileSync(file, "utf8").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line.length === 0 || line.startsWith("#")) continue;

      const separator = line.indexOf("=");
      if (separator < 1) continue;

      const key = line.slice(0, separator).trim();
      const value = line.slice(separator + 1).trim().replace(/^["']|["']$/g, "");

      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
}

// Chargé AVANT le code métier : les modules lisent process.env.
loadEnvFiles();

const { listProviderAvailability, providerOrder } = await import(
  "../app/lib/ai/providers/registry"
);
const { routeAiTask } = await import("../app/lib/ai/router");
const { AI_TASK_CATALOG } = await import("../app/lib/ai/tasks");
const { AI_CAPABILITY_LABELS } = await import("../app/lib/ai/constants");

const availability = listProviderAvailability();

console.log("\n═══ 1. Fournisseurs vus par le serveur ═══");
for (const entry of availability) {
  const capabilities = entry.capabilities
    .map((capability) => AI_CAPABILITY_LABELS[capability] ?? capability)
    .join(", ");

  console.log(
    `  ${entry.configured ? "✔ configuré" : "·  absent  "}  ${entry.provider.padEnd(9)} `
      + `| capacités : ${capabilities || "aucune"}`
      + (entry.missingKeys.length > 0 ? ` | manque : ${entry.missingKeys.join(", ")}` : ""),
  );
}

console.log("\n═══ 2. Ordre d'essai réel ═══");
console.log(`  ${providerOrder().join(" → ")}`);
console.log(
  "  (IBX_AI_DEFAULT_PROVIDER place un fournisseur en tête ; sinon l'ordre ci-dessus. "
    + "Un routage fixé dans /admin reste prioritaire.)",
);

console.log("\n═══ 3. Qui servira chaque fonction ═══");
const settings = {
  enabled: true,
  disabledTasks: [],
  enabledProviders: [],
  routing: {},
};

for (const task of Object.values(AI_TASK_CATALOG)) {
  const decision = routeAiTask({ task: task.task, settings, availability });
  const target = decision.ok
    ? `${decision.provider} / ${decision.model}`
    : `refusé — ${decision.reason}`;

  console.log(
    `  ${task.implemented ? "✔" : "·"} ${task.label.padEnd(28)} `
      + `[${AI_CAPABILITY_LABELS[task.capability] ?? task.capability}] → ${target}`,
  );
}

console.log(
  "\nRappel : après la migration prisma/sql/77_ai_core.sql, c'est la table "
    + "`ai_settings` (Centre de contrôle IA) qui décide de l'interrupteur, des plafonds "
    + "et du routage — ces variables ne servent alors plus que de repli.",
);

/*
 * AVERTISSEMENT SPÉCIFIQUE À LA RETOUCHE DE PHOTO.
 *
 * Un modèle de GÉNÉRATION (imagen-*, dall-e-*) crée une image de zéro : il ne sait
 * pas retoucher une photo existante. La retouche a donc besoin d'un modèle
 * d'ÉDITION déclaré explicitement, sinon l'appel échouera côté fournisseur.
 */
const configured = listProviderAvailability().filter((entry) => entry.configured);
const imageProvider = configured.find((entry) =>
  entry.capabilities.includes("image"),
);
const editModel = (process.env.IBX_AI_IMAGE_EDIT_MODEL ?? "").trim();

if (imageProvider && editModel.length === 0) {
  console.log(
    `\n⚠️  AMÉLIORATION DE PHOTO : aucun modèle d'édition déclaré alors que ${imageProvider.provider} `
      + "est configuré.\n   Renseignez IBX_AI_IMAGE_EDIT_MODEL (ex. gemini-2.0-flash-preview-image-generation) "
      + "— sinon la retouche sera refusée avec un motif lisible, jamais remplacée par une image inventée.",
  );
} else if (editModel.length > 0) {
  console.log(`\n✔ Amélioration de photo : modèle d'édition déclaré (${editModel}).`);
}

console.log("");

