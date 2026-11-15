# Google Maps — créer un projet et des clés API, pas à pas (débutant)

> Guide volontairement simple : on ne fait **que** ce qui est écrit.
> Durée totale : ~15 minutes. Outil : un navigateur, un compte Google.
> Les libellés sont donnés en **français** avec l'équivalent anglais entre parenthèses.

---

## ÉTAPE 0 — Avant de commencer

- [ ] Un compte Google (celui qui possédera le projet).
- [ ] Une **carte bancaire** (Google demande un moyen de paiement même pour le quota gratuit).
- [ ] Une fenêtre de navigateur sur ordinateur (pas sur téléphone).

Ouvre ce lien, c'est ta base de travail :
**https://console.cloud.google.com**

---

## ÉTAPE 1 — Créer le projet

1. En haut de la page, clique sur le **nom du projet** (à côté du logo Google Cloud).
2. Dans la fenêtre qui s'ouvre, clique en haut à droite : **Nouveau projet** (*New project*).
3. **Nom du projet** : tape `ibxpress-maps`.
4. **Emplacement** : laisse tel quel.
5. Clique **Créer**.
6. Attends ~20 secondes, puis clique sur **Sélectionner le projet** dans la notification (ou re-clique sur le sélecteur de projet et choisis `ibxpress-maps`).

✅ En haut de l'écran, tu dois lire : **ibxpress-maps**.

---

## ÉTAPE 2 — Activer la facturation (obligatoire)

1. Menu ☰ (en haut à gauche) → **Facturation** (*Billing*).
2. Clique **Gérer les comptes de facturation** → **Créer un compte**.
3. Remplis : pays, nom, adresse → **Continuer**.
4. Ajoute la carte bancaire → **Envoyer**.
5. Retourne sur : **https://console.cloud.google.com/billing/projects** et **associez** le projet `ibxpress-maps` au compte de facturation.

✅ La page Facturation doit afficher `ibxpress-maps` comme projet lié.

> Sans cette étape, Google refuse les appels : message `You must enable Billing`.

---

## ÉTAPE 3 — Activer les 6 APIs (une par une)

Pour **chaque** ligne du tableau : ouvre le lien → clique **Activer** (*Enable*) → reviens.

| # | API | Lien direct |
|---|---|---|
| 1 | **Routes API** | https://console.cloud.google.com/apis/library/routes.googleapis.com |
| 2 | **Geocoding API** | https://console.cloud.google.com/apis/library/geocoding-backend.googleapis.com |
| 3 | **Places API** (legacy) | https://console.cloud.google.com/apis/library/places-backend.googleapis.com |
| 4 | **Places API (New)** | https://console.cloud.google.com/apis/library/places.googleapis.com |
| 5 | **Maps JavaScript API** | https://console.cloud.google.com/apis/library/maps-backend.googleapis.com |
| 6 | **Maps SDK for Android** | https://console.cloud.google.com/apis/library/maps-android-backend.googleapis.com |

*(Le lien ouvre directement **ton** projet : s'il affiche un autre nom, remets `ibxpress-maps` en haut.)*

❌ **Ne clique pas sur** : Geolocation, Directions API (legacy), Distance Matrix, Maps Static, Maps Embed, Elevation, Roads. On n'en a pas besoin.

✅ Contrôle : https://console.cloud.google.com/apis/dashboard → tu dois voir les 6 APIs « Activée ».

---

## ÉTAPE 4 — Créer la CLÉ 1 : « Serveur »

Elle sert à calculer les itinéraires. **Personne ne doit la voir.**

1. Va sur : https://console.cloud.google.com/apis/credentials
2. En haut, clique **+ Créer des identifiants** (*Create credentials*) → **Clé API** (*API key*).
3. Une fenêtre affiche la clé (`AIza…`) → clique **Copier** et **colle-la quelque part de sûr** (bloc-notes) → **Fermer**.
4. Sur la ligne de la clé, clique sur le **crayon ✏️** (Modifier).
5. **Nom** : remplace « API key 1 » par `IBXpress Serveur`.
6. Section **Restrictions relatives à l'API** (*API restrictions*) :
   - coche **Restreindre la clé** (*Restrict key*)
   - dans la liste, coche : **Routes API**, **Geocoding API**, **Places API**, **Places API (New)**
7. Section **Restrictions relatives aux applications** : laisse **Aucune** (*None*).
8. Clique **Enregistrer** (*Save*).

> ⚠️ Ne mets **pas** de restriction IP : Vercel change d'adresse.

---

## ÉTAPE 5 — Créer la CLÉ 2 : « Web »

Elle sert à **afficher la carte** sur le site.

1. **+ Créer des identifiants** → **Clé API** → **Copier** → **Fermer**.
2. ✏️ Modifier → **Nom** : `IBXpress Web`.
3. **Restrictions relatives à l'API** → **Restreindre la clé** → coche **Maps JavaScript API** uniquement.
4. **Restrictions relatives aux applications** → **Sites web** (*Websites*), puis **+ Ajouter** deux lignes :
   ```
   https://ibxpressweb.vercel.app/*
   http://localhost:3000/*
   ```
5. **Enregistrer**.

---

## ÉTAPE 6 — Créer la CLÉ 3 : « Android »

Elle sert à afficher la carte **dans l'application du téléphone**.

1. **+ Créer des identifiants** → **Clé API** → **Copier** → **Fermer**.
2. ✏️ Modifier → **Nom** : `IBXpress Android`.
3. **Restrictions relatives à l'API** → **Restreindre la clé** → coche **Maps SDK for Android**.
4. **Restrictions relatives aux applications** → **Applications Android** (*Android apps*) → **+ Ajouter** :
   - **Nom du package** : `com.ibxpress.mobile`
   - **Empreinte digitale SHA-1** : `8B:9D:35:86:8D:FC:0C:2A:9D:E3:08:81:08:9D:09:43:88:B2:5A:2D`
5. **Enregistrer**.

> Pas d'empreinte SHA-1 sous la main ? Elle est aussi affichable avec
> `cd C:\IBXpressMobile` puis `npx eas credentials` → Android → Keystore.

---

## ÉTAPE 7 — (Optionnel) CLÉ 4 : « iOS »

Tu peux **sauter cette étape** : sans clé iOS, l'iPhone utilise la carte Apple,
et l'itinéraire (le tracé) s'affiche quand même.

Si tu la veux :
1. **+ Créer des identifiants** → **Clé API** → **Copier** → **Fermer**.
2. ✏️ → Nom `IBXpress iOS`.
3. API autorisée : **Maps SDK for iOS**.
4. Restriction d'application : **Applications iOS** → identifiant de bundle `com.ibxpress.mobile`.
5. **Enregistrer** (puis active aussi **Maps SDK for iOS** dans la bibliothèque).


---

## ÉTAPE 8 — Où coller chaque clé (ne pas se tromper)

| Clé | Où elle va | Qui la colle |
|---|---|---|
| **Serveur** | 1) `C:\IBXPRESSWEB\.env.local` → `GOOGLE_MAPS_API_KEY=AIza…` et `DELIVERY_MAPS_PROVIDER=google`<br>2) **Vercel** → *Settings → Environment Variables* → `GOOGLE_MAPS_API_KEY` (Production **et** Preview) | local : moi · Vercel : **toi** |
| **Web** | 1) `.env.local` → `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=AIza…`<br>2) **Vercel** → même écran, même variable | local : moi · Vercel : **toi** |
| **Android** | `C:\IBXpressMobile\eas.json` (profils `preview` **et** `production`) + `C:\IBXpressMobile\.env` | **moi** |
| **iOS** | `C:\IBXpressMobile\.env` → `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY_IOS=…` + `eas.json` | **moi** |

**Dans Vercel** : après avoir ajouté/modifié une variable → onglet **Deployments** → les 3 points du dernier déploiement → **Redeploy**. Sans cela, l'ancienne valeur reste.

---

## ÉTAPE 9 — Vérifier que ça marche

1. Attends **5 minutes** (Google doit propager).
2. Dis-moi **« vérifie »** : je teste les 3 APIs côté serveur et je te donne le résultat exact (`200` ou le message d'erreur).
3. Site web : `Ctrl + F5` sur `/deliveries` → le tracé devient **plein** (et non plus pointillé).
4. Téléphone : la nouvelle clé Android exige un **nouveau build** (je le lance) — une simple mise à jour OTA ne suffit pas.

---

## ÉTAPE 10 — Si un message d'erreur apparaît

| Message | Cause | Solution |
|---|---|---|
| `You must enable Billing` | facturation absente | ÉTAPE 2 |
| `has not been used in project … or it is disabled` | API non activée | ÉTAPE 3 (le lien est dans le message) |
| `This API key is not authorized to use this service or API` | clé restreinte à d'autres APIs | ✏️ clé → ajouter l'API manquante |
| `Requests from this Android client application are blocked` | package ou SHA‑1 faux | ✏️ clé Android → vérifier `com.ibxpress.mobile` + SHA‑1 |
| `This IP, site or mobile application is not authorized` | clé web utilisée côté serveur (ou l'inverse) | utiliser la **bonne** clé pour la bonne plateforme |
| `API key not valid` | clé copiée partiellement | recopier en entier (`AIza…`, 39 caractères) |

---

## Règles d'or (à retenir)

1. **Une clé = un usage.** Serveur / Web / Android / iOS ne se mélangent jamais.
2. La **clé serveur** ne va **jamais** dans le site, ni dans l'application, ni dans un message public.
3. Chaque clé doit avoir **ses restrictions d'API** : c'est ce qui limite les dégâts si une clé fuite.
4. Après vérification, **supprime** les anciennes clés inutilisées (Credentials → 🗑️).

