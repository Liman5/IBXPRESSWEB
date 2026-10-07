/**
 * Vérification en LECTURE SEULE de la brique cartographique serveur (§4, §6).
 *
 * Ce script emprunte EXACTEMENT le chemin du backend (`getMapsProvider()`) avec
 * la clé de `.env.local` : il indique si la clé fonctionne côté serveur, quelles
 * API répondent réellement, et renvoie un vrai itinéraire (distance + polyligne).
 *
 * Aucune écriture : aucune mission, aucune ligne de base n'est modifiée.
 *
 * Usage : npx tsx scripts/_smoke-maps.mts [lat1] [lng1] [lat2] [lng2]
 *   défaut : Lomé (vendeur) → Adétikopé (client), coordonnées des tests IBXpress.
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

async function main(): Promise<void> {
  loadEnv();

  const from = {
    lat: Number(process.argv[2] ?? 6.1725),
    lng: Number(process.argv[3] ?? 1.2314),
  };
  const to = {
    lat: Number(process.argv[4] ?? 6.2089),
    lng: Number(process.argv[5] ?? 1.1836),
  };

  const providerRequested = (process.env.DELIVERY_MAPS_PROVIDER ?? "").trim() || "(absent)";
  const key = (process.env.GOOGLE_MAPS_API_KEY ?? "").trim();

  console.log("--- configuration ---");
  console.log("DELIVERY_MAPS_PROVIDER :", providerRequested);
  console.log("GOOGLE_MAPS_API_KEY    :", key.length > 0 ? `présente (${key.length} caractères)` : "ABSENTE");
  console.log("clé Android (web)      :", (process.env.GOOGLE_MAPS_API_KEY_FOR_ANDROID ?? "").trim().length > 0);

  const { getMapsProvider } = await import("../app/lib/delivery/maps/index.js");
  const provider = getMapsProvider();
  console.log("fournisseur actif      :", provider.name, provider.configured ? "(configuré)" : "(NON configuré)");
  console.log("");

  console.log("--- geocodage inverse (Geocoding API) ---");
  const reverse = await provider.reverseGeocode(from);
  console.log(reverse ? JSON.stringify(reverse) : "aucune réponse (clé absente, API non activée ou restriction)");
  console.log("");

  console.log("--- itineraire (Routes API) ---");
  const started = Date.now();
  const path = provider.routePath ? await provider.routePath(from, to) : null;
  const elapsed = Date.now() - started;
  if (!path) {
    console.log("aucun itinéraire renvoyé (voir les erreurs [delivery-maps] ci-dessus)");
  } else {
    console.log("distance   :", path.distanceKm, "km");
    console.log("durée      :", path.durationMinutes, "min");
    console.log("polyligne  :", path.encodedPolyline.length, "caractères");
    console.log("ms         :", elapsed);
  }
  console.log("");
  console.log("--- verdict ---");
  console.log(
    provider.configured
      ? path
        ? "OK : la clé serveur fonctionne (Geocoding + Routes)."
        : "Clé présente mais itinéraire indisponible : vérifier l'activation de Routes API / les restrictions."
      : "Fournisseur désactivé : DELIVERY_MAPS_PROVIDER doit valoir « google » et la clé doit être présente.",
  );
}

void main();
