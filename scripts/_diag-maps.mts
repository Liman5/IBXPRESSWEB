/** Diagnostic TEMPORAIRE (à supprimer) : raisons exactes des refus Google. */
import { readFileSync } from "node:fs";

for (const rawLine of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const line = rawLine.trim();
  if (line.length === 0 || line.startsWith("#")) continue;
  const separator = line.indexOf("=");
  if (separator <= 0) continue;
  const key = line.slice(0, separator);
  if (!process.env[key]) process.env[key] = line.slice(separator + 1);
}

const key = process.env.GOOGLE_MAPS_API_KEY ?? "";
const clean = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 220);

// Routes API (itinéraire)
const routes = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Goog-Api-Key": key,
    "X-Goog-FieldMask": "routes.distanceMeters",
  },
  body: JSON.stringify({
    origin: { location: { latLng: { latitude: 6.1319, longitude: 1.2228 } } },
    destination: { location: { latLng: { latitude: 6.2, longitude: 1.25 } } },
    travelMode: "DRIVE",
  }),
});
console.log(`Routes API        : HTTP ${routes.status} — ${clean(await routes.text())}`);

// Geocoding API (géocodage inverse)
const geocode = await fetch(
  `https://maps.googleapis.com/maps/api/geocode/json?latlng=6.1319,1.2228&language=fr&key=${key}`,
);
console.log(`Geocoding API     : HTTP ${geocode.status} — ${clean(await geocode.text())}`);
