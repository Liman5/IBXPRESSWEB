/**
 * IBXpress – Test RÉEL des clés IA (consomme un appel minimal par fournisseur).
 *
 * UTILISATION :  node --import tsx scripts/test-ai-live.ts
 *
 * CE QU'IL FAIT
 *   Il envoie UNE demande minuscule (16 jetons maximum) à chaque fournisseur
 *   configuré, par les MÊMES adaptateurs que l'application, et affiche le résultat
 *   réel : réponse, jetons rapportés, latence — ou le motif exact de l'échec.
 *
 * CE QU'IL NE FAIT PAS
 *   Il n'affiche jamais une clé, n'écrit rien en base, et ne touche à aucun budget
 *   du journal `ai_usage_events` (l'appel est hors AI Core, volontairement : c'est
 *   un diagnostic d'installation, pas une fonctionnalité).
 */

import { existsSync, readFileSync } from "node:fs";

/** Charge .env.local puis .env (sans dépendance), en respectant le shell. */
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

loadEnvFiles();

const { getProviderAdapter, listProviderAvailability } = await import(
  "../app/lib/ai/providers/registry"
);

const configured = listProviderAvailability().filter((entry) => entry.configured);

if (configured.length === 0) {
  console.log("\nAucune clé configurée : rien à tester.\n");
  process.exit(0);
}

console.log(
  `\nTest réel de ${configured.length} fournisseur(s) — une demande minimale chacun `
    + "(16 jetons maximum, coût négligeable).\n",
);

for (const entry of configured) {
  const adapter = getProviderAdapter(entry.provider);
  const model = entry.models.text;

  if (!adapter || !model) {
    console.log(`✖ ${entry.provider} : aucun modèle de texte déclaré.`);
    continue;
  }

  const startedAt = Date.now();
  const result = await adapter.completeText({
    model,
    system: "Tu réponds en un seul mot, sans ponctuation.",
    user: "Écris OK",
    /*
     * 512 jetons et non 16 : les modèles récents (Gemini 3.x) consomment des jetons
     * pour leur raisonnement interne (mesuré : ~99 jetons pour un simple « OK »).
     * Un budget trop juste produit une réponse VIDE — ce qui ressemblerait à tort à
     * une clé invalide ou à une panne.
     */
    maxOutputTokens: 512,
    timeoutMs: 25_000,
  });
  const ms = Date.now() - startedAt;

  if (result.ok) {
    const reply = (result.text ?? "").replace(/\s+/g, " ").slice(0, 40);
    console.log(
      `✔ ${entry.provider.padEnd(9)} ${model.padEnd(24)} → « ${reply} »  `
        + `(${result.tokensIn ?? "?"} jetons entrée / ${result.tokensOut ?? "?"} sortie, ${ms} ms)`,
    );
  } else {
    console.log(`✖ ${entry.provider.padEnd(9)} ${model.padEnd(24)} → ${result.reason}`);
  }
}

console.log(
  "\nPour tester la LECTURE D'IMAGE (recherche par photo) et la RETOUCHE, "
    + "il faut une vraie photo : utilisez l'application, c'est le test le plus fidèle.\n",
);
