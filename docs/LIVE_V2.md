# IBXpress – Live v2 : architecture et livraison

> Note de la Phase 0. Elle fixe ce qui est vrai techniquement avant de toucher aux
> phases 1 à 5. Aucune décision de sécurité n'est modifiée par ce document.

## 1. Deux clients, un seul serveur

| Client | Technologie | Déploiement | Mise à jour |
|---|---|---|---|
| Web | Next.js (`C:\IBXPRESSWEB`) | Vercel, sur `main` | immédiate au push |
| Mobile | **React Native / Expo** (`C:\IBXpressMobile`) | APK EAS (profils `preview` / `production`) | **OTA** pour le JS ; **nouveau build** si natif |

L'APK **ne charge pas le site en ligne** : ce n'est pas un WebView. Chaque écran
existe donc en deux exemplaires (web et mobile), et chaque phase d'interface est
faite **deux fois**.

## 2. Ce qui exige un build, une OTA ou une migration

| Phase | Web | Mobile | Base de données |
|---|---|---|---|
| 1. Mise en page | push | OTA | — |
| 2. Spectateurs (avatars, arrivées, confidentialité) | push | OTA | migration 94 |
| 3. Produit (tailles, étiquettes, image, clip) | push | OTA | migration 95 |
| 4. Coupons live | push | OTA | migration 96 |
| 5. Commandes en direct | push | OTA | migration 97 |
| 6. Qualité 2K/4K | push | OTA | — (variable d'environnement) |
| 7. Fond virtuel | push + dépendance JS | **build natif** | — |
| 8. Mini-fenêtre | push | **build natif** si PiP/arrière-plan | — |
| 9. APK / permissions | — | **build** | — |

Règle de `runtimeVersion` (déjà documentée) : **JS → OTA**, **natif → build +
`runtimeVersion` incrémenté**. `LIVE_ENABLED` reste désactivé par défaut.

## 3. Ce qui existe déjà (à réutiliser, jamais dupliquer)

- Jetons LiveKit décidés côté serveur (`lib/live/access.ts`), métadonnées
  `{ liveId, role }` — on y ajoutera le nom, l'avatar et la visibilité, jamais
  d'e-mail.
- Produit en vedette, épinglage, blocage, signalement, overlay déplaçable
  (migration 93), chat en mémoire, rate-limit, RLS et confidentialité (migration 91).
- Images et vidéos produits : `product_media`, `products.video_url`,
  `validateProductVideo`, upload R2 signé (`/api/storage/uploads`) → le **clip**
  du live réutilise ce pipeline.
- Codes promo vendeur : `seller_promos` + `orders.promo_code`,
  `orders.discount_amount`, validation **dans la fonction SQL de commande**
  (migration 47) → les coupons live s'appuient dessus, sans second moteur.
- Qualité : 360p / 720p / 1080p, simulcast et flux adaptatif déjà actifs.
- Plein écran mobile, clavier mesuré, maintien de l'écran allumé.

## 4. Décisions prises (validées par le « go »)

1. **Commentaires sans fond** (demande la plus récente). Fond réservé aux messages
   système (arrivées, achats) et à l'annonce.
2. **Produits du live** : le sac liste les produits présentés ; v1 = produit
   présenté + compteur, extensible à `live_products`.
3. **Coupons** : réutiliser `seller_promos` + un lien `live_coupons` ; expiration
   à la fin du live par défaut ; compteur **atomique** en base obligatoire.
4. **Clip** : 10–15 s, 3 Mo, réutilise la vidéo produit existante (pas de nouvel
   upload pendant le live en v1).
5. **Qualité** : plafond par défaut **1080p** ; 2K en option ; 4K seulement après
   test appareil + réseau. `LIVE_MAX_VIDEO_HEIGHT` côté serveur.
6. **Fond virtuel** : web d'abord ; mobile dans un build ultérieur validé.
7. **Mini-fenêtre** : dans l'application d'abord (sans build) ; PiP/arrière-plan
   seulement avec accord explicite.
8. **Avatars** : photo de profil + option « ne pas apparaître » ; jamais d'e-mail.
9. **Périmètre** : mobile d'abord, web dans la même phase.
10. **Livraison** : OTA `preview` + déploiement web après chaque phase.

## 5. Ce qui est interdit

- Exécuter du SQL sur la base : les migrations sont **écrites**, jamais jouées.
- Paiement groupé.
- Affaiblir `LIVE_ENABLED`, les jetons, la RLS, le rate-limit, la relecture des
  prix/stocks, ou exposer une donnée personnelle.
- 4K par défaut, fond virtuel imposé, caméra en arrière-plan sans accord.
- Nouvelle version d'APK ou publication Play Store sans validation.

## 6. Séquence de livraison

Phase 0 (ce document + baseline) → 1 (mise en page) → 2 (spectateurs) →
3 (produit) → 4 (coupons) → 5 (commandes) → validation téléphone → 6 (qualité) →
7 (fond virtuel) → 8 (mini-fenêtre) → 9 (APK) → 10 (audit).

Chaque phase se termine par : fichiers modifiés, migrations à exécuter, variables
ajoutées, tests, ce qui doit être vérifié sur téléphone, limites connues.

---

## 7. État réel des phases (mis à jour)

| Phase | État | Détail |
|---|---|---|
| 0 — Préparation | ✅ | ce document + baseline de tests |
| 1 — Mise en page | ✅ | vidéo plein écran, fondu du chat, carte produit repliable, alerte micro/caméra |
| 2 — Spectateurs | ✅ | migration **94**, avatars, arrivées groupées, tiroir vendeur, confidentialité |
| 3 — Produit | ✅ | migration **95**, tailles, étiquettes, photo du direct, clip (validation serveur) |
| 4 — Coupons | ✅ | migration **96**, plafonds atomiques dans `create_order`, `live_coupon_redemptions` |
| 5 — Commandes | ✅ | `orders.live_id/source`, panneau Ventes (récap + liste, 15 s) |
| 6 — Qualité | ✅ | `LIVE_MAX_VIDEO_HEIGHT`, `/api/live/config`, choix spectateur (web), avis 2K/4K |
| 8 — Mini-fenêtre | ◑ | vidéo réduite dans un coin (spectateur mobile) ; persistance entre écrans = build |
| 7 — Fond virtuel | ⏳ | module natif LiveKit → **build** |
| 9 — APK / permissions | ⏳ | **à faire en dernier** (build unique) |
| 10 — Audit | ✅ | tests, `tsc`, `eslint`, `next build`, revue sécurité, coûts |

### Ce que le build final doit regrouper (7 + 9)

1. `npx expo install @livekit/react-native-track-processors` (+ web
   `npm i @livekit/track-processors`) pour le flou / fond virtuel.
2. Permissions et services : caméra en arrière-plan, PiP Android (décision à
   valider — politique Play Store).
3. Mini-fenêtre persistante entre écrans : déplacer la connexion LiveKit dans un
   provider racine (mobile) — refonte, pas une retouche.
4. `runtimeVersion` incrémenté (ex. `1.2.0`) puis `eas build --profile preview`.

### Checklist manuelle avant production

- [ ] migrations 93, 94, 95, 96 exécutées (sauvegarde faite) ;
- [ ] `LIVE_ENABLED=1` uniquement après validation finale ;
- [ ] `LIVE_MAX_VIDEO_HEIGHT` choisi (1080 par défaut) ;
- [ ] deux téléphones : chat, coupon, achat, notifications, blocage, signalement ;
- [ ] clavier : commentaire, titre, recherche produit, annonce, fiche, coupons ;
- [ ] écran qui reste allumé (spectateur + vendeur) ;
- [ ] coûts LiveKit / R2 / Vercel vérifiés pour 10 / 50 / 100 spectateurs.

### Coûts (ordre de grandeur, à confirmer)

- **LiveKit** : facturation à la minute de participant. 50 spectateurs × 30 min
  ≈ 1 500 minutes par live → c'est le premier poste à surveiller.
- **R2** : clips et images (sortie gratuite), surtout du stockage ;
- **Vercel** : fonctions `/api/live/*` (jetons, chat, coupons) — négligeable ;
- **Data mobile** : 720p ≈ 1,2 Go/h, 1080p ≈ 2,5 Go/h → d'où le plafond 1080 et
  le mode « économiser ma data ».

