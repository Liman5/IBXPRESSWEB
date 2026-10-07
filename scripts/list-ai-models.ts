/**
 * IBXpress – Liste des modèles RÉELLEMENT disponibles pour vos clés IA.
 *
 * UTILISATION :  node --import tsx scripts/list-ai-models.ts
 *
 * POURQUOI
 *   Les noms de modèles évoluent (Google a retiré `gemini-2.0-flash` sans préavis
 *   utile). Plutôt que de deviner, on DEMANDE au fournisseur la liste de ce que la
 *   clé peut utiliser — puis on la classe par usage : texte, image, vecteurs.
 *
 * Aucune clé n'est affichée. Aucun appel facturé (ce sont des lectures de liste).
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

/** Classe un identifiant de modèle par usage probable. */
function classify(id: string): "VECTEURS" | "IMAGE" | "LECTURE D'IMAGE" | "TEXTE" | "AUTRE" {
  const name = id.toLowerCase();
  if (/embedding|embed/.test(name)) return "VECTEURS";
  if (/image|imagen|vision|nano-banana/.test(name) && /generat|image|imagen/.test(name) === false) {
    return "LECTURE D'IMAGE";
  }
  if (/imagen|image-generation|image-preview/.test(name)) return "IMAGE";
  if (/gemini|gpt|deepseek|chat|flash|pro/.test(name)) return "TEXTE";
  return "AUTRE";
}

const geminiKey = (process.env.GEMINI_API_KEY ?? "").trim();
const deepseekKey = (process.env.DEEPSEEK_API_KEY ?? "").trim();

if (geminiKey) {
  console.log("\n═══ Google Gemini : modèles disponibles pour VOTRE clé ═══");
  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200",
      { headers: { "x-goog-api-key": geminiKey } },
    );
    const payload = (await response.json()) as {
      models?: { name?: string; supportedGenerationMethods?: string[] }[];
      error?: { message?: string };
    };

    if (!response.ok) {
      console.log(`  ✖ ${payload?.error?.message ?? `refus (${response.status})`}`);
    } else {
      const models = payload.models ?? [];
      const groups = new Map<string, string[]>();

      for (const model of models) {
        const id = String(model.name ?? "").replace(/^models\//, "");
        if (id.length === 0) continue;
        // On ne garde que ce qui sait produire du contenu ou des vecteurs.
        const methods = model.supportedGenerationMethods ?? [];
        if (!methods.some((method) => /generateContent|predict|embedContent/.test(method))) continue;

        const group = classify(id);
        groups.set(group, [...(groups.get(group) ?? []), id]);
      }

      for (const [group, ids] of groups) {
        console.log(`\n  ${group}`);
        for (const id of ids.slice(0, 14)) console.log(`    · ${id}`);
        if (ids.length > 14) console.log(`    … et ${ids.length - 14} autre(s)`);
      }
    }
  } catch (error) {
    console.log(`  ✖ ${error instanceof Error ? error.message : "réseau indisponible"}`);
  }
}

if (deepseekKey) {
  console.log("\n═══ DeepSeek : modèles disponibles pour VOTRE clé ═══");
  try {
    const response = await fetch("https://api.deepseek.com/v1/models", {
      headers: { Authorization: `Bearer ${deepseekKey}` },
    });
    const payload = (await response.json()) as {
      data?: { id?: string }[];
      error?: { message?: string };
    };

    if (!response.ok) {
      console.log(`  ✖ ${payload?.error?.message ?? `refus (${response.status})`}`);
    } else {
      for (const model of payload.data ?? []) console.log(`    · ${model.id}`);
    }
  } catch (error) {
    console.log(`  ✖ ${error instanceof Error ? error.message : "réseau indisponible"}`);
  }
}

console.log(
  "\nReportez ensuite le bon identifiant dans .env.local :\n"
    + "  IBX_AI_GEMINI_MODEL=…        (texte Gemini)\n"
    + "  IBX_AI_VISION_MODEL=…        (lecture d'image : recherche par photo)\n"
    + "  IBX_AI_IMAGE_MODEL=…         (génération d'image : visuel marketing)\n"
    + "  IBX_AI_EMBED_MODEL=…         (vecteurs : index de recherche)\n"
    + "  IBX_AI_IMAGE_EDIT_MODEL=…    (retouche : fond blanc/noir)\n",
);
