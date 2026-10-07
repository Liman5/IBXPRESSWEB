/**
 * IBXpress – DIAGNOSTIC BRUT d'un appel Gemini (pour comprendre un échec).
 *
 * UTILISATION :  node --import tsx scripts/debug-gemini.ts [modèle]
 *
 * Affiche la RÉPONSE BRUTE du fournisseur (tronquée) : structure des « parts »,
 * raison d'arrêt, éventuel blocage de sécurité. Aucune clé n'est affichée.
 */

import { existsSync, readFileSync } from "node:fs";

for (const file of [".env.local", ".env"]) {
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

const apiKey = (process.env.GEMINI_API_KEY ?? "").trim();
const model = process.argv[2] || (process.env.IBX_AI_GEMINI_MODEL ?? "").trim() || "gemini-3.8-flash";

if (!apiKey) {
  console.log("Aucune GEMINI_API_KEY.");
  process.exit(1);
}

console.log(`\nModèle testé : ${model}  (clé : •••• ${apiKey.slice(-4)})\n`);

const response = await fetch(
  `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
  {
    method: "POST",
    headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: "Réponds exactement : OK" }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 512 },
    }),
  },
);

const raw = await response.text();
console.log(`HTTP ${response.status}\n`);

try {
  const payload = JSON.parse(raw);
  const candidate = payload?.candidates?.[0];

  console.log("Structure de la réponse :");
  console.log(
    JSON.stringify(
      {
        promptFeedback: payload?.promptFeedback ?? null,
        finishReason: candidate?.finishReason ?? null,
        partsTypes: (candidate?.content?.parts ?? []).map((part) => ({
          hasText: typeof part.text === "string",
          thought: part.thought === true,
          textLength: typeof part.text === "string" ? part.text.length : 0,
          inlineData: part.inlineData ? "oui" : undefined,
        })),
        usageMetadata: payload?.usageMetadata ?? null,
        error: payload?.error ?? null,
      },
      null,
      2,
    ),
  );

  console.log("\nTexte visible (300 caractères max) :");
  const visible = (candidate?.content?.parts ?? [])
    .filter((part) => part.thought !== true && typeof part.text === "string")
    .map((part) => part.text)
    .join("")
    .trim();
  console.log(visible.length > 0 ? visible.slice(0, 300) : "(aucun texte visible)");
} catch {
  console.log("Réponse non JSON :", raw.slice(0, 500));
}

console.log("");
