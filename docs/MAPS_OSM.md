# Cartes & itinéraires — stack libre (OSM)

Remplace Google Maps par une pile **gratuite et open source**, sans supprimer
l'ancien code (isolé derrière `MAP_PROVIDER`).

## 1. Ce qui tourne où

| Rôle | Fournisseur | Coût | Clé ? |
|---|---|---|---|
| Fond de carte (tuiles vectorielles) | **OpenFreeMap** (`styles/liberty`) | gratuit, usage commercial autorisé | **aucune** |
| Rendu carte web | **maplibre-gl** `6.18.0` | libre | non |
| Rendu carte mobile | **@maplibre/maplibre-react-native** `11.5.1` | libre | non |
| Itinéraire + géocodage | **OpenRouteService** (HeiGIT, `api.heigit.org`) | plan gratuit | **oui, serveur uniquement** |
| Liens « Ouvrir dans Google Maps » | simple URL `google.com/maps/dir` | gratuit | non |

Attribution **obligatoire** : `OpenFreeMap © OpenMapTiles · Données © OpenStreetMap`
(affichée par les deux cartes).

## 2. Bascule

```
MAP_PROVIDER=osm      # défaut : AUCUN appel Google (itinéraire, carte, géocodage)
MAP_PROVIDER=google   # ancien code réactivé (conservé, non supprimé)
MAP_PROVIDER=none     # ni l'un ni l'autre
```

Garanti par un test (`tests/maps/providerIsolation.test.ts`) : l'import du
fournisseur Google est **dynamique** et confiné à la branche `google`.

## 3. Contrat d'API (web + mobile identiques)

```
POST /api/maps/route        { origin:{lat,lng}, destination:{lat,lng}, profile?, leg? }
  → { provider, profile, distanceKm, durationMin, points:[{lat,lng}], cached, leg }
GET  /api/maps/geocode?q=…       → { results:[{label,lat,lng,confidence}] }
GET  /api/maps/autocomplete?q=…  → { suggestions:[…] }   (jamais d'erreur bloquante)
```

Session **obligatoire** sur les 3 routes ; aucune clé n'est renvoyée au client.

## 4. Économie de requêtes (quotas)

| Mécanisme | Détail |
|---|---|
| Cache d'itinéraire | table `map_route_cache`, clé = coordonnées **arrondies** (5 déc.) + profil, TTL 24 h |
| Cache de géocodage | table `map_geocode_cache`, clé = adresse **normalisée**, TTL 30 j |
| Autocomplétion | débounce **400 ms**, **≥ 3 caractères**, `AbortController`, résultats mis en cache |
| Recalcul | seulement si écart au tracé > **150 m** **et** délai ≥ **60 s** (`decideRecompute`) |
| Quota | compteur **en base** (RPC atomique `map_usage_take`) : minute + jour, partagé entre instances Vercel |
| Journal | `[maps] directions status=200 X-Ratelimit-Limit=… X-Ratelimit-Remaining=…` |

## 5. Activer (côté serveur)

`C:\IBXPRESSWEB\.env.local` **et** Vercel (Production + Preview) :

```
MAP_PROVIDER=osm
ORS_API_KEY=<ta clé HeiGIT>
```

Sans clé : le service renvoie `not_configured`, l'interface affiche le **repli
pointillé étiqueté** (trait droit + distance). Aucune erreur bloquante.

### Lire les quotas réels

Les quotas sont lus dans les en-têtes `X-Ratelimit-*` de chaque réponse et
journalisés. Vérification directe :

```powershell
node --import tsx -e "
import { fetchRoute } from './app/lib/maps/orsClient';
import { logMapUsage } from './app/lib/maps/orsClient';
const r = await fetchRoute({lat:6.1319,lng:1.2228},{lat:6.1725,lng:1.2314});
console.log('distance', r.distanceKm, 'km · durée', r.durationMin, 'min · points', r.points.length);
"
```
Les en-têtes apparaissent dans la sortie (`[maps] directions status=200 …`).

## 6. Base de données (migration 108)

`prisma/sql/108_map_cache.sql` crée :

* `map_route_cache`, `map_geocode_cache`, `map_api_usage` ;
* fonction atomique `map_usage_take(scope, limit)` ;
* **RLS activée sans aucune policy** → seul le service role accède (les caches
  contiennent des adresses de clients) ;
* purge des entrées expirées via le cron de maintenance existant (`purgeMapCaches`).

## 7. Mobile : build obligatoire

`@maplibre/maplibre-react-native` est un **module natif** :

```powershell
cd C:\IBXpressMobile
npx eas build -p android --profile preview     # ou : npx expo run:android
```

* ⚠️ **Ne fonctionne pas dans Expo Go.**
* Aucune OTA ne peut ajouter le module : un **nouvel APK** est requis.
* Si le module est absent du binaire, la carte affiche un repli textuel
  (adresses + coordonnées) — l'écran de livraison ne casse jamais.
* La clé Google Android n'est plus nécessaire pour la carte en mode `osm`.

## 8. Liens Google Maps (sans clé, sans API)

Une seule fonction, `resolveMapLink(audience)`, décide *vers où* pointer :

| Qui | Lien |
|---|---|
| livreur, étape « aller chercher » | itinéraire → **boutique** |
| livreur, étape « livrer » | itinéraire → **client** |
| toute personne allant chez le marchand | itinéraire → **boutique** |
| client voulant situer son livreur | **recherche** de la dernière position, **statique** (mention explicite : le suivi direct est dans l'app) |

Formats :
`https://www.google.com/maps/dir/?api=1&destination=LAT,LNG&travelmode=driving`
`https://www.google.com/maps/search/?api=1&query=LAT,LNG`
