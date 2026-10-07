# IBXpress — Google Maps : architecture des clés (Web / Android / iOS / serveur)

> Document de référence pour l'écosystème IBXpress (projet web `c:\IBXPRESSWEB` et
> projet mobile `C:\IBSpressMobile`). Il décrit la séparation des clés, les APIs
> réellement utilisées, les restrictions à appliquer et le comportement de repli.

## 1. Principe : une seule source de vérité côté serveur

```
Mobile / Web  →  API IBXpress (Next.js)  →  Google Routes API (clé SERVEUR)
```

* Le **tracé** (polyligne) est calculé **par le serveur** : `GET /api/delivery/missions/{id}/route`
  (voir `app/lib/delivery/maps/`). Le serveur renvoie le tracé **déjà décodé** (`route.points`).
* **Aucune clé serveur n'est exposée** aux applications : pas de `NEXT_PUBLIC_*` pour
  `GOOGLE_MAPS_API_KEY`, pas de variable `EXPO_PUBLIC_*` de ce type côté mobile.
* Le mobile et le web **appellent le même endpoint** : c'est le backend qui reste la
  source de vérité pour les positions, les statuts et les itinéraires.

## 2. Les 4 clés — ne jamais les interchanger

| # | Clé | Où elle vit | Utilisée par | Restrictions Google Cloud |
|---|-----|-------------|--------------|---------------------------|
| 1 | `GOOGLE_MAPS_API_KEY` | `.env.local` (serveur Next.js) | Routes API (calcul d'itinéraire) | **Aucune restriction d'application** (clé serveur) · APIs : *Routes API* uniquement |
| 2 | `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | `.env.local` (navigateur) | `app/components/delivery/MissionMapPanel.tsx` (Maps JavaScript API) | **Sites web** : `localhost`, domaine de production · APIs : *Maps JavaScript API* |
| 3 | `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY_ANDROID` | `C:\IBSpressMobile\.env` | carte native Android (`react-native-maps`) | **Application Android** : package `com.ibxpress.mobile` + **SHA-1 du certificat EAS** · APIs : *Maps SDK for Android* |
| 4 | `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY_IOS` | `C:\IBSpressMobile\.env` | carte native iOS (`react-native-maps`) | **Application iOS** : bundle `com.ibxpress.mobile` · APIs : *Maps SDK for iOS* |

Rappels :
* la clé **Android ne doit jamais** aller sur le Web ni sur iOS, et inversement ;
* la clé Web **ne doit pas** être utilisée comme clé Android (les restrictions sont
  incompatibles : une clé restreinte par « sites web » ne fonctionne pas sur Android) ;
* aucune clé n'est commitée : `.env` et `.env.local` sont **gitignorés** dans les deux projets.

## 3. APIs Google réellement consommées (et rien de plus)

| Plateforme | APIs | Justification |
|---|---|---|
| Serveur (Next.js) | **Routes API** | calcul distance/durée + tracé de l'itinéraire |
| Serveur (Next.js) | **Geocoding API** | géocodage / géocodage inverse (`/api/maps/reverse-geocode`) |
| Serveur (Next.js) | **Places API (legacy)** | suggestions d'adresse demandées par le **web** |
| Serveur (Next.js) | **Places API (New)** | suggestions d'adresse demandées par le **mobile** |
| Web | **Maps JavaScript API** | affichage de la carte, marqueurs, polyligne |
| Android | **Maps SDK for Android** | carte native |
| iOS | **Maps SDK for iOS** | carte native |

**Volontairement NON utilisées** (aucun code ne les appelle — ne pas les activer) :
Geolocation API, Distance Matrix API (Legacy), Directions API (Legacy), Maps Embed API,
Maps Static API, Elevation API, Roads API, Weather API, Air Quality API, Aerial View API.

### 3.1 Autocomplétion d'adresse — deux APIs, un seul endpoint IBXpress

Les deux APIs Places sont **distinctes** côté Google Cloud et sont appelées
**par le serveur** (la clé n'est jamais exposée) :

```
Web    ──► /api/maps/places?client=web     ──► Places API (legacy)  place/autocomplete/json
Mobile ──► /api/maps/places?client=mobile  ──► Places API (New)     places:autocomplete
```

* Le paramètre `client` **choisit l'API Google** interrogée : `web` → legacy,
  `mobile` → New. Le site n'appelle donc jamais Places API (New), et l'application
  jamais l'API legacy.
* Le choix du lieu (`?placeId=…`) suit la même règle et renvoie la position exacte
  plus l'adresse décomposée (rue, ville, région, pays, code postal).
* **Repli honnête** : si Google refuse (API désactivée, facturation absente, quota)
  ou n'est pas configuré, la route ne casse pas — elle renvoie `google.ok: false`
  avec la raison, et les suggestions internes prennent le relais : villes du
  catalogue (`delivery_cities`) et adresses déjà enregistrées par le compte.
  Aucune adresse n'est inventée, et une panne de base ne prive pas des
  suggestions Google (les deux sources sont indépendantes).

**À activer dans Google Cloud (projet 535975545472)** pour des suggestions
au niveau rue — sans cela, seules les suggestions IBXpress s'affichent :

| API | Pour qui | État constaté le 2026-09-26 | Action |
|---|---|---|---|
| Places API | web | activée mais refus `You must enable Billing` | activer la **facturation** du projet |
| Places API (New) | mobile | `has not been used … or it is disabled` | **activer** l'API, puis l'autoriser sur la clé serveur |

Contrôle en lecture seule : `npx tsx scripts/_smoke-places.mts "Quartier Bè Lomé"`.

## 4. Position GPS du coursier

`expo-location` (déjà installé) fournit la position ; elle est transmise **au backend**
(`POST /api/delivery/driver/locations`), qui la partage avec le vendeur et le client
(position volontairement **arrondie** pour les non-admins, §5). La **Geolocation API**
de Google n'est pas utilisée et ne doit pas être activée.

## 5. Comportement de repli (robustesse, §14)

La carte ne doit **jamais** bloquer le flux de livraison :

| Situation | Comportement |
|---|---|
| Clé Web absente | encart « Carte non configurée » + adresses et coordonnées affichées en texte |
| Clé Android/iOS absente | message explicite dans la carte, aucune exception levée |
| Script Google refusé / quota / erreur réseau | encart d'erreur « Carte temporairement indisponible » + adresses et coordonnées |
| Itinéraire indisponible (`route: null`) | marqueurs affichés + message du serveur — **jamais** de faux tracé |
| Aucun fournisseur serveur configuré | le serveur le dit (`maps.configured: false`) : estimation `straight_line` clairement étiquetée |

Les codes de collecte/livraison, les statuts et les validations continuent de
fonctionner **sans** carte.

## 6. Configuration Expo / EAS (Android + iOS)

`C:\IBSpressMobile\app.config.js` porte la configuration native :

* package Android : `com.ibxpress.mobile` ;
* bundle identifier iOS : `com.ibxpress.mobile` ;
* plugin `react-native-maps` avec `androidGoogleMapsApiKey` (clé #3) et
  `iosGoogleMapsApiKey` (clé #4) lus depuis les variables `EXPO_PUBLIC_*` ;
* permissions de localisation (`ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`,
  `NSLocationWhenInUseUsageDescription`).

⚠️ **Toute modification de cette configuration exige un nouveau build EAS** — un
`npx expo start` ne prouve rien pour une carte native.

### Récupérer le SHA-1 du certificat EAS

```powershell
cd C:\IBSpressMobile
eas credentials        # Android → Keystore → SHA-1
```

Puis dans **Google Cloud Console → APIs & Services → Credentials → clé Android** :
* *Application restriction* : **Android apps** → `com.ibxpress.mobile` + ce **SHA-1** ;
* *API restrictions* : **Maps SDK for Android**.

## 7. Ajout de la clé iOS (plus tard)

1. Créer une clé Google Cloud dédiée iOS, restriction **iOS apps** = `com.ibxpress.mobile`,
   API = **Maps SDK for iOS**.
2. Renseigner `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY_IOS` dans `C:\IBSpressMobile\.env`.
3. Rebuild EAS (`eas build --platform ios`). **Aucune modification de code** n'est
   nécessaire : l'architecture lit déjà cette variable (voir §6).
3. Rebuild EAS (`eas build --platform ios`). **Aucune modification de code** n'est
   nécessaire : l'architecture lit déjà cette variable (voir §6).

## 8. Comment la clé native arrive au build EAS

`app.config.js` lit `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY_ANDROID` / `_IOS` depuis
l'environnement du build. Deux façons de le renseigner, **au choix** :

| Méthode | Commande / action | Quand |
|---|---|---|
| `.env` du projet | renseigner `C:\IBSpressMobile\.env` | simple, suffisant (les clés ne sont pas des secrets) |
| Variable EAS | `eas env:create --name EXPO_PUBLIC_GOOGLE_MAPS_API_KEY_ANDROID --value "AIza…" --environment production` | recommandé si le `.env` ne doit pas quitter le poste |

⚠️ **Point qui casse silencieusement la carte** : `.gitignore` exclut `.env`. Sans
`.easignore`, EAS Build applique `.gitignore` et **n'envoie pas** `.env` → le
plugin `react-native-maps` n'écrit aucune clé dans le binaire (carte vide, sans
erreur). C'est pourquoi `C:\IBSpressMobile\.easignore` existe et **réautorise
explicitement** `.env` (`!.env`).

Contrôle rapide avant un build :

```powershell
cd C:\IBSpressMobile
Select-String -Path .easignore -Pattern '^!?\.env'   # doit montrer « !.env »
eas build --platform android --profile preview       # puis tester la carte sur l'APK
```

`npx expo start` ne valide **jamais** une carte native : seul un build EAS (puis
l'installation de l'APK) prouve que la clé est correctement injectée (§15).
