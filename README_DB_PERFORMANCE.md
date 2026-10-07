# Consommation des requêtes — base de données & API

> Objectif : **ne jamais épuiser le plan gratuit Supabase**.
> Ce document explique ce qui consommait, ce qui a été corrigé, et comment vérifier.
>
> **Le quota réellement en cause n'est pas la base de données** (0,035/0,5 Go, 7 %)
> **mais l'« ingestion de journaux » : 1 Go par mois.** Ce quota compte les
> **lignes de journal**, donc le **nombre de requêtes** — pas les octets utiles.
> Mesure du 6 octobre 2026 : **0,859 Go consommés (86 %)** en 26 jours, soit
> ≈ **30 000 requêtes/jour** — exactement le volume produit par les sondages
> décrits ci-dessous.

---

## 1. Le diagnostic : d'où venaient les 30 000 requêtes/jour

Le code a été audité : **chaque** minuteur réseau de la plateforme a été recensé.

Le coupable principal n'était pas un pic, mais une **absence de borne** :

> Un seul onglet de conversation laissé ouvert (Realtime non connecté → repli
> toutes les **5 s**, liste + messages) produit
> `2 × 720 requêtes/heure × 24 h = ` **34 560 requêtes par jour**.

Un onglet oublié la nuit suffit donc à expliquer 30 000 requêtes — il n'y a pas
besoin de « plusieurs comptes ». Les autres sources s'y ajoutaient :

| Source | Cadence AVANT | Par heure, onglet ouvert |
| --- | --- | --- |
| Chat — fil de conversation | **5 s** | 720 |
| Chat — liste des conversations | **5 s** | 720 |
| Cloche de notifications (présente sur **toutes** les pages) | 60 s | 60 |
| Pastille « Messages » | 60 s | 60 |
| Radar des missions (livreur) | 20 s | 180 |
| Position GPS du livreur (écriture en base) | 60 s | 60 **écritures** |
| Écran vendeur, médias produits | **1 requête PAR produit** | 50 produits = 50 requêtes **par chargement** |

Aucun de ces minuteurs ne **s'arrêtait** quand l'onglet passait en arrière-plan :
le navigateur continuait donc à interroger la base pour un écran que personne ne
regardait.

---

## 2. Ce qui a été corrigé

### a) Un sondage sobre, partagé : `app/lib/client/polling.ts`

Tous les minuteurs réseau passent par `startPolling()` :

| Règle | Effet |
| --- | --- |
| **Pause quand l'onglet est masqué** | 0 requête pour un écran en arrière-plan |
| **Rattrapage immédiat au retour** | une seule requête, l'information reste juste |
| **Jamais deux appels simultanés** | pas d'empilement si la base est lente |
| **Ralentissement après échec** (×2 → ×4 max) | ne martèle pas une route en panne |
| **`stop()` réellement efficace** | plus rien après démontage du composant |

### b) Cadences revues

| Source | AVANT | APRÈS |
| --- | --- | --- |
| Chat (repli sans Realtime) | 5 s | **15 s** (Realtime reste instantané) |
| Cloche de notifications | 60 s | **120 s** + pause |
| Radar des missions | 20 s | 20 s **+ pause** |
| Position GPS | 60 s | 60 s **+ pause** |
| Chat — fil, liste, pastille | — | **+ pause** et rattrapage |

**Pire cas réel** : un onglet de conversation au premier plan toute une journée
(8 h) = 2 × 240 × 8 ≈ **3 840 requêtes** au lieu de 11 520, et **0** si l'onglet
est en arrière-plan (au lieu de 11 520).

### c) Fin du N+1 sur l'écran vendeur

`listMediaByProduct()` (nouveau, dans `productMediaService.ts`) charge les médias
de **tous** les produits en **une** requête (`.in("product_id", ids)`).
L'ancien code appelait `listProductMedia()` dans une boucle :
`51 requêtes` pour une boutique de 50 produits **par chargement** → **2 désormais**.

### d) Ce qui était déjà sain (vérifié, non modifié)

* **Catalogue marketplace** (`useMarketplaceCatalog`) : cache mémoire **partagé**
  entre les pages + dédoublonnage des appels en vol → **un seul chargement** par
  session (les 8 requêtes initiales ne se répètent pas). `invalidateCatalog()`
  n'est appelé nulle part : la session ne rejoue pas le catalogue.
* `DynamicBadges`, `ProductHighlight`, `AiCapabilityCarousel` : leurs minuteurs
  sont **purement locaux** (rotation d'affichage) — **aucune** requête.
* Les recherches de l'écran vendeur, du panier et du chat utilisent des appels
  ciblés (`after`, `limit`) et non des relectures complètes.

---

## 3. Comment vérifier (5 minutes)

1. **Supabase → Reports / API** : comparer le nombre de requêtes des dernières
   24 h avant/après déploiement. C'est **le** bon indicateur : ce sont les journaux
   de requêtes qui remplissent le quota d'ingestion.
2. **Supabase → Billing → Usage (« Ingestion de journaux »)** : le compteur doit
   croître **beaucoup plus lentement** qu'avant (avant : ≈ 33 Mo/jour).
3. **Supabase → Logs → Logs Explorer**, type **API Gateway** : les chemins qui
   dominent doivent être les pages réellement consultées — plus de rafale
   régulière toutes les 5 s sur `/api/chat/*`.
4. **Onglet en arrière-plan** : ouvrir une conversation, changer d'onglet,
   attendre 5 minutes → **aucune** nouvelle requête ne doit apparaître.
5. **Retour sur l'onglet** : une seule requête de rattrapage par composant.
6. **Écran vendeur** (boutique de N produits) : `3 requêtes` au total
   (produits + variantes + médias), quelle que soit la taille de la boutique.
7. **Mobile** : ouvrir une conversation, mettre l'app en arrière-plan 5 minutes →
   **aucune** requête ; au retour, un seul rattrapage.

---

## 4. Règles pour la suite (à ne pas réintroduire)

1. **Aucun `setInterval` réseau** : utiliser `startPolling` (pause + rattrapage).
2. **Jamais de requête dans une boucle** (`for … await supabase`), mais
   `.in(...)` : une requête par collection, pas par élément.
3. **Cadence minimale justifiée** : le temps réel d'abord ; le sondage n'est
   qu'un filet, jamais un moyen de rafraîchissement principal.
4. **Une collection chargée une fois** est mise en cache mémoire partagé
   (comme le catalogue) plutôt que relue à chaque montage.
5. **Toute nouvelle pastille/cloche** (bandeau, compteur, badge) doit réutiliser
   `startPolling` avec une cadence ≥ 60 s.
6. **Mobile** : tout minuteur réseau passe par `useAppActive()` et s'arrête dès
   que l'application est en arrière-plan — un écran React Native reste « focus »
   même masqué, et chaque requête alimente l'ingestion de journaux.

---

## 5. Application mobile : le même robinet, fermé aussi

L'application mobile présente **le même défaut**, avec une difficulté propre à React
Native : un écran reste « focus » **même quand l'app passe en arrière-plan**. Les
minuteurs continuaient donc d'interroger le serveur pour un écran que personne ne
regardait.

Nouveau garde-fou partagé : `src/features/system/useAppActive.ts`.

| Écran | AVANT | APRÈS |
| --- | --- | --- |
| Liste des messages | 6 s, même en arrière-plan | **0** en arrière-plan · **15 s** au premier plan |
| Une conversation | 6 s (30 s si Realtime actif), même en arrière-plan | **0** en arrière-plan · **15 s** (30 s si Realtime) + rattrapage au retour |
| Radar des missions (livreur) | 20 s, même en arrière-plan | **0** en arrière-plan |
| Carte de mission (positions) | sondage continu, même en arrière-plan | **0** en arrière-plan |

Impact : une conversation ouverte 1 h = **240 requêtes** au lieu de 600 — et **0** si
l'app est en veille. Un téléphone laissé en veille 8 h avec l'app ouverte produisait
≈ **9 600 requêtes** ; c'est maintenant **0**.

Vérifié : les images produits **ne passent pas** par le stockage Supabase (elles
viennent de R2/Cloudflare) → aucun journal de ce côté.

---

## 6. Quota Supabase : ce qui a été vérifié côté serveur

L'ingestion de journaux additionne **tous** les services : API REST, Authentification,
Realtime, Stockage, Edge Functions **et** PostgreSQL. Le côté PostgreSQL a donc été
audité — il est **déjà au minimum**, il n'y a rien à y gagner :

| Réglage | Valeur constatée | Verdict |
| --- | --- | --- |
| `log_statement` | `ddl` | seules les modifications de structure → le plus bas utile |
| `log_min_duration_statement` | `-1` | désactivé |
| `log_duration` | `off` | ✓ |
| `log_connections` / `log_disconnections` | `off` | ✓ |
| `log_min_messages` | `warning` | valeur normale |

Les fonctions PL/pgSQL ont aussi été relues : **3 `RAISE`** seulement, dans des
scripts de migration ponctuels ou un chemin dégradé → négligeable.

**Conclusion** : les 0,859 Go proviennent des **journaux de requêtes**, c'est-à-dire
de la fréquence d'appel — précisément ce que les sections 2 et 5 suppriment.

### Ce que dit la documentation Supabase (vérifié)

* Forfait gratuit : **1 Go d'ingestion par mois** ; au-delà, **aucune facturation**
  (« Not billed ») — vous recevez une **notification** et êtes placé **sous période
  de grâce**. Ni coupure, ni frais.
* « Requête de journal » **n'est pas facturé** : c'est une allocation ; la dépasser
  place le projet en état dégradé (requêtes limitées, rétention plus courte).
* La facturation de l'ingestion elle-même est **« Not yet billed »**, avec une
  période de grâce **jusqu'au début 2027**.

### Budget à viser

| Volume | Ingestion estimée (~1 Ko par ligne) |
| --- | --- |
| 30 000 requêtes/jour | ≈ 0,9 Go/mois → **plafond atteint** |
| **10 000 requêtes/jour** | ≈ 0,3 Go/mois → **triple marge** |

---

## 7. Fichiers concernés

| Fichier | Rôle |
| --- | --- |
| `app/lib/client/polling.ts` | sondage sobre partagé (nouveau) |
| `app/lib/chat/useChat.ts` | chat : 5 s → 15 s, pause, rattrapage |
| `app/components/delivery/NotificationsBell.tsx` | 60 s → 120 s, pause |
| `app/components/delivery/MissionTrackingIndicator.tsx` | pause + rattrapage |
| `app/components/delivery/DriverMissionsPanel.tsx` | pause + rattrapage |
| `app/components/delivery/DriverLocationTracker.tsx` | pause : plus d'écriture GPS en arrière-plan |
| `app/lib/products/productMediaService.ts` | `listMediaByProduct` (fin du N+1) |
| `app/api/seller/products/route.ts` | utilise la requête groupée |
| `tests/client/polling.test.ts` | garde-fous de consommation (8 tests) |

### Application mobile (`C:\IBSpressMobile`)

| Fichier | Rôle |
| --- | --- |
| `src/features/system/useAppActive.ts` | l'app est-elle au premier plan ? (nouveau) |
| `src/app/messages.tsx` | liste : 6 s → 15 s + pause en arrière-plan |
| `src/app/messages/[conversationId].tsx` | fil : 6 s → 15 s + pause + rattrapage au retour |
| `src/app/driver.tsx` | radar des missions : plus de sondage en arrière-plan |
| `src/features/delivery/useMissionMap.ts` | positions : plus de sondage en arrière-plan |
| `scripts/check-ai-logic.mjs` | 19 vérifications exécutables sans appareil |
