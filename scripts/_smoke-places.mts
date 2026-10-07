/**
 * Diagnostic LECTURE SEULE des APIs « Places » (§3 de README_MOBILE_MAPS.md).
 *
 * L'autocomplétion d'adresse d'IBXpress utilise DEUX APIs Google distinctes :
 *   - Web    → Places API (legacy)  `place/autocomplete/json`
 *   - Mobile → Places API (New)     `places:autocomplete`
 *
 * Ce script dit, pour chaque clé de `.env.local`, laquelle répond réellement :
 * utile après avoir activé une API ou modifié les restrictions d'une clé.
 * Aucune valeur de clé n'est affichée, aucune donnée n'est écrite.
 *
 * Usage : npx tsx scripts/_smoke-places.mts ["Quartier Bè Lomé"]
 */

import { readFileSync } from "node:fs";

function loadEnv(): void {
  const content = readFileSync(".env.local", "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator);
    if (!process.env[key]) process.env[key] = line.slice(separator + 1);
  }
}

loadEnv();

const input = process.argv[2] ?? "Quartier Bè Lomé";
const KEYS = [
  "GOOGLE_MAPS_API_KEY",
  "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY",
  "GOOGLE_MAPS_API_KEY_FOR_ANDROID",
] as const;

function label(key: string): string {
  const value = process.env[key] ?? "";
  return value.length === 0 ? "absente" : `présente (${value.length} car.)`;
}

/** Places API (New) — l'API du MOBILE. */
async function tryPlacesNew(key: string): Promise<string> {
  const response = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": process.env[key] ?? "",
      "X-Goog-FieldMask":
        "suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat",
    },
    body: JSON.stringify({ input, languageCode: "fr", regionCode: "TG" }),
  });
  const payload = (await response.json().catch(() => null)) as {
    suggestions?: { placePrediction?: { structuredFormat?: { mainText?: { text?: string } } } }[];
    error?: { status?: string; message?: string };
  } | null;
  if (response.status !== 200) {
    return `HTTP ${response.status} — ${payload?.error?.status ?? "?"} : ${(payload?.error?.message ?? "").slice(0, 90)}`;
  }
  const first = payload?.suggestions?.[0]?.placePrediction?.structuredFormat?.mainText?.text ?? "?";
  return `HTTP 200 — ${payload?.suggestions?.length ?? 0} suggestion(s), 1re : « ${first} »`;
}

/** Places API (legacy) — l'API du WEB. */
async function tryPlacesLegacy(key: string, withReferer: boolean): Promise<string> {
  const url = new URL("https://maps.googleapis.com/maps/api/place/autocomplete/json");
  url.searchParams.set("input", input);
  url.searchParams.set("language", "fr");
  url.searchParams.set("components", "country:tg");
  url.searchParams.set("key", process.env[key] ?? "");

  const response = await fetch(url, {
    headers: withReferer ? { Referer: "http://localhost:3000/" } : {},
  });
  const payload = (await response.json().catch(() => null)) as {
    status?: string;
    error_message?: string;
    predictions?: { description?: string }[];
  } | null;
  if (payload?.status !== "OK") {
    return `HTTP ${response.status}, status=${payload?.status ?? "?"} — ${(payload?.error_message ?? "").slice(0, 90)}`;
  }
  return `HTTP 200, status=OK — ${payload.predictions?.length ?? 0} prediction(s), 1re : « ${payload.predictions?.[0]?.description ?? "?"} »`;
}

for (const key of KEYS) {
  console.log(`\n=== ${key} : ${label(key)} ===`);
  if ((process.env[key] ?? "").length === 0) continue;
  console.log(`  Places API (New) → mobile : ${await tryPlacesNew(key)}`);
  console.log(`  Places API (legacy) → web : ${await tryPlacesLegacy(key, false)}`);
  if (key === "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY") {
    console.log(`  legacy + Referer web      : ${await tryPlacesLegacy(key, true)}`);
  }
}
