/**
 * IBXpress – Sonde RÉELLE des modèles IA (texte, image, retouche).
 *
 * UTILISATION :  node --import tsx scripts/probe-ai-models.ts
 *
 * À QUOI ÇA SERT
 *   Google retire des modèles sans préavis (« gemini-2.0-flash is no longer
 *   available »). Deviner un identifiant de modèle est donc une perte de temps :
 *   cette sonde les ESSAIE, dans l'ordre, avec les MÊMES adaptateurs que
 *   l'application, et retient le premier qui répond VRAIMENT.
 *
 * COÛT : quelques appels minuscules (16 jetons en texte) et au plus 2 générations
 * d'image. Aucune écriture en base, aucune clé affichée.
 */

import { existsSync, readFileSync } from "node:fs";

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

const { getProviderAdapter } = await import("../app/lib/ai/providers/registry");

const adapter = getProviderAdapter("gemini");
if (!adapter?.apiKey()) {
  console.log("\nAucune clé Gemini : rien à sonder.\n");
  process.exit(0);
}

/** Candidats : la valeur configurée d'abord, puis les noms les plus récents. */
function candidates(configured: string, fallbacks: readonly string[]): string[] {
  return [...new Set([configured, ...fallbacks].filter((value) => value.length > 0))];
}

async function probeText(models: readonly string[]): Promise<string | null> {
  for (const model of models) {
    const result = await adapter.completeText({
      model,
      system: "Réponds en un seul mot.",
      user: "Écris OK",
      // 512 jetons : les modèles récents réservent une partie du budget à leur
      // raisonnement interne (~99 jetons mesurés pour un simple « OK ») ; un
      // budget plus juste donnerait une réponse vide (faux négatif).
      maxOutputTokens: 512,
      timeoutMs: 40_000,
    });

    if (result.ok) {
      console.log(`  ✔ TEXTE    ${model} → « ${(result.text ?? "").trim().slice(0, 20)} »`);
      return model;
    }
    console.log(`  ✖ TEXTE    ${model} → ${result.reason.slice(0, 140)}`);
  }
  return null;
}

async function probeImage(models: readonly string[]) {
  for (const model of models) {
    const result = await adapter.completeImage?.({
      model,
      prompt: "Photo de catalogue : une pomme rouge sur fond blanc uni, sans texte.",
      timeoutMs: 60_000,
    });

    if (result?.ok && result.image?.dataBase64) {
      console.log(`  ✔ IMAGE    ${model} → image produite (${result.image.mimeType})`);
      return { model, image: result.image };
    }
    console.log(`  ✖ IMAGE    ${model} → ${result?.reason.slice(0, 140) ?? "aucune réponse"}`);
  }
  return null;
}

async function probeEdit(models: readonly string[], source: { mimeType: string; dataBase64: string }) {
  for (const model of models) {
    const result = await adapter.completeImageEdit?.({
      model,
      prompt:
        "Retouche photo de catalogue : garde EXACTEMENT le produit, remplace le fond par du blanc uni. "
        + "N'ajoute aucun texte ni accessoire.",
      mimeType: source.mimeType,
      dataBase64: source.dataBase64,
      timeoutMs: 60_000,
    });

    if (result?.ok && result.image?.dataBase64) {
      console.log(`  ✔ RETOUCHE ${model} → image retouchée produite`);
      return model;
    }
    console.log(`  ✖ RETOUCHE ${model} → ${result?.reason.slice(0, 140) ?? "aucune réponse"}`);
  }
  return null;
}

console.log("\n═══ Sondage des modèles Gemini réellement utilisables ═══\n");

const textModel = await probeText(
  candidates(process.env.IBX_AI_GEMINI_MODEL ?? "", [
    "gemini-3.8-flash",
    "gemini-flash-latest",
    "gemini-2.5-flash",
    "gemini-3-flash-preview",
  ]),
);

const imageCandidates = candidates(process.env.IBX_AI_IMAGE_MODEL ?? "", [
  "gemini-3.1-flash-image-preview",
  "gemini-3-pro-image-preview",
  "gemini-2.5-flash-image",
]);

const generated = await probeImage(imageCandidates);

let editModel: string | null = null;
if (generated) {
  editModel = await probeEdit(
    candidates(process.env.IBX_AI_IMAGE_EDIT_MODEL ?? "", [
      generated.model,
      ...imageCandidates,
    ]),
    generated.image,
  );
}

console.log("\n═══ À reporter dans .env.local ═══\n");
console.log(`  IBX_AI_GEMINI_MODEL=${textModel ?? "« aucun modèle de texte ne répond »"}`);
console.log(`  IBX_AI_VISION_MODEL=${textModel ?? "« idem : la vision utilise le même modèle »"}`);
console.log(`  IBX_AI_IMAGE_MODEL=${generated?.model ?? "« aucun modèle d'image ne répond »"}`);
console.log(`  IBX_AI_IMAGE_EDIT_MODEL=${editModel ?? "« aucun modèle de retouche ne répond »"}`);
console.log("");
