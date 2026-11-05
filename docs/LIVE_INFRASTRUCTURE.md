# IBXpress — Infrastructure Live multi-clusters (document de référence)

> **Nature** : document de référence / mémoire technique.
> **Aucun code exécutable ici** : il décrit l'architecture en place et les
> décisions prises, pour les implémentations futures.
> **Dernière mise à jour** : fondation multi-clusters livrée (migration 98).
> **À consulter avant** : ajouter un cluster, toucher à la sélection, brancher
> un second fournisseur, ou passer HLS/LL-HLS.

---

## 1. Objectif

IBXpress Live doit pouvoir changer d'infrastructure média **sans réécrire
l'application**, et sans jamais dépendre d'un seul fournisseur.

Aujourd'hui : un seul cluster réellement actif, **LiveKit Cloud**. Demain :
un ou plusieurs serveurs propres (OVH) et/ou un autre fournisseur.

Règle fondatrice : **l'application ne connaît aucune URL LiveKit**. Le serveur
choisit l'infrastructure et renvoie au client l'URL + un jeton de courte durée.

---

## 2. Vue d'ensemble

```
Vendeur / Spectateur
        │  (aucune URL média connue à l'avance)
        ▼
   API IBXpress
        ▼
 LiveInfrastructureManager          app/lib/live/infrastructure.ts
        │
        ├── Cluster 1 : LiveKit Cloud   (ACTIVE, par défaut)
        ├── Cluster 2 : réservé         (DISABLED)
        └── Cluster 3 : réservé         (DISABLED)
                    │
                    ▼
            Configuration du cluster
            (URL publique + clés côté serveur)
                    │
                    ▼
             Jeton JWT + URL → client
```

Deux propriétés non négociables :

1. **Un live garde son cluster** jusqu'à sa fin (aucun déplacement à chaud).
2. **Aucun secret en base, aucun secret côté client.**

---

## 3. Modèle de données (migration `98_live_clusters.sql`)

### `live_clusters`

| Colonne | Type | Sens |
|---|---|---|
| `id` | uuid | identifiant |
| `name` | text | nom lisible (admin) |
| `slug` | text **UNIQUE** | identifiant stable, sert aussi aux variables d'environnement |
| `provider` | text | `livekit-cloud`, `self-hosted`, `provider`… |
| `region` | text? | région logique |
| `status` | text | `ACTIVE` · `DRAINING` · `MAINTENANCE` · `UNAVAILABLE` · `DISABLED` |
| `selection_mode` | text | `AUTO` · `MANUAL` |
| `livekit_url` | text? | URL **publique** `wss://` ou `https://` — `NULL` = utiliser `LIVEKIT_URL` |
| `is_enabled` | bool | interrupteur administratif |
| `is_default` | bool | repli ; **un seul** par défaut (index unique partiel) |
| `priority` | int (0..10000) | 1ᵉʳ critère de classement |
| `capacity_weight` | int (0..10000) | 2ᵉ critère |
| `created_at` / `updated_at` | timestamptz | audit minimal |

Statuts et signification :

| Statut | Reçoit de nouveaux lives ? | Lives en cours |
|---|---|---|
| `ACTIVE` + `is_enabled = true` | **Oui** | continuent |
| `DRAINING` | Non | continuent |
| `MAINTENANCE` | Non | continuent (à couper manuellement si besoin) |
| `UNAVAILABLE` | Non | continuent |
| `DISABLED` | Non | continuent |

### `live_cluster_nodes` (préparé, vide aujourd'hui)

`id`, `cluster_id`, `name`, `hostname`, `status`, `is_enabled`,
`max_participants`, `max_bandwidth_mbps`, `capacity_weight`,
`last_health_check_at`, timestamps.

> **Non utilisé pour LiveKit Cloud** : les nœuds internes ne sont ni exposés ni
> administrables. Aucune ligne n'est créée.

### Colonnes ajoutées à `live_sessions`

| Colonne | Sens |
|---|---|
| `assigned_cluster_id` | cluster attribué au live (écrit **à la création**) |
| `assigned_node_id` | réservé aux futurs clusters auto-hébergés — **toujours `NULL` aujourd'hui** |
| `broadcast_mode` | `REALTIME_WEBRTC` (défaut) · `BROADCAST_HLS` · `BROADCAST_LL_HLS` (préparation, non utilisé) |

RLS : **activée sans aucune politique** sur les deux tables → lisibles

---

## 4. Code : fichiers et responsabilités

| Fichier | Rôle | Règle |
|---|---|---|
| `app/lib/live/clusterSelection.ts` | **Logique PURE** : éligibilité, classement, sélection, fusion de configuration | Aucun accès base/réseau → testable |
| `app/lib/live/clusters.ts` | Lecture base + **résolution des credentials** | Seul endroit qui touche `live_clusters` |
| `app/lib/live/infrastructure.ts` | **LiveInfrastructureManager** + cache 60 s | Seul endroit qui décide « quel cluster » |
| `app/lib/live/clusterAdmin.ts` | Validation **pure** des entrées admin | Rejette statut inconnu, URL `http://`, etc. |
| `app/api/admin/live/clusters/route.ts` | `GET` / `POST` clusters | `requireAdmin` obligatoire |
| `app/api/admin/live/clusters/[clusterId]/route.ts` | `PATCH` statut / activation / défaut / priorité / poids | Invalide le cache |
| `app/components/admin/AdminLiveClustersPanel.jsx` | Panneau admin (section « Clusters live ») | N'affiche **jamais** de secret |
| `app/lib/live/livekit.ts` | Pont LiveKit ; chaque fonction accepte une `LiveKitConfig` **optionnelle** | Sans paramètre = comportement historique |
| `app/lib/live/service.ts` | Métier live ; `startLive` **attribue le cluster** ; opérations de salle avec la config du cluster | Un live ne change jamais de cluster |
| `app/lib/live/access.ts` | Signature des jetons avec la config **du cluster du live** | Décision vendeur/spectateur inchangée |
| `tests/live/liveInfrastructure.test.ts` | 13 tests de la logique pure | Aucun mock de base |

---

## 5. Flux

### 5.1 Démarrage d'un live (vendeur)

```
POST /api/live  (titre)
  → assertLiveEnabled()
  → vendeur vérifié requis
  → live déjà en cours ?  ── oui → reprise (même cluster, rien ne change)
  → selectInfrastructureForNewLive()
        · migration absente  → config d'environnement (compatibilité)
        · liste vide         → création du cluster LiveKit Cloud puis re-sélection
        · sélection          → éligibilité → forcée → priorité → poids → charge → défaut
        · aucun candidat     → 503 « Aucune infrastructure live disponible »
  → INSERT live_sessions (… assigned_cluster_id dans la MÊME requête)
        · colonne absente (migration non jouée) → ré-INSERT sans la colonne
  → retour { live, resumed }
```

### 5.2 Obtention d'un jeton (vendeur ou spectateur)

```
POST /api/live/{id}/token
  → getLiveDetail()                       (inclut clusterId)
  → getInfrastructureForLive(clusterId)   (repli : cluster par défaut → environnement)
  → config absente → 503 message clair
  → ensureLiveRoom(roomName, max, config) (plafond posé par le serveur)
  → contrôles : bannis, seuil d'invités, salle pleine
  → createLiveToken({...}, config)        (canPublish = rôle décidé en base)
  → retour { url, token, role, expiresIn }
```

### 5.3 Fin de live

```
POST /api/live/{id}/end
  → mesure du pic de spectateurs (config du cluster)
  → status = ended (ou blocked si admin) + ended_at
  → broadcast { type: "ended" }  (config du cluster)
  → deleteRoom (config du cluster)
  → vendeur redirigé vers /live/performance/{id}
```

### 5.4 Événements temps réel (chat, produit, j'aime, annonce, épinglage)

Diffusés sur le cluster du live via `liveKitConfigForRow()` :
- la configuration est **mémoïsée 60 s par cluster** ;
- un message de chat ne provoque donc **pas** de lecture de base supplémentaire.

---

## 6. Règle de sélection (algorithme exact)

```ts
// 1. Attribution forcée (admin) : respectée SEULEMENT si éligible
if (forcedId) return eligible(forcedId) ? forced : null;

// 2. Éligibilité : status === "ACTIVE" && isEnabled === true
const eligible = clusters.filter(isClusterEligibleForNewLive);
if (eligible.length === 0) return null;
if (eligible.length === 1) return eligible[0];

// 3. Classement
priority DESC → capacityWeight DESC → activeLives ASC → isDefault → name
```

**Invariants testés**
- `DRAINING`, `MAINTENANCE`, `UNAVAILABLE`, `DISABLED` ne sont **jamais** choisis ;
- une attribution forcée sur un cluster non éligible **échoue** (jamais de contournement) ;
- identifiant inconnu → `null` (aucune sélection « au hasard »).


---

## 7. Clarifications (questions récurrentes)

### 7.1 Que signifie « charge » ?

`activeLives` = **nombre de lives en cours** (`live_sessions.status = 'live'`)
rattachés à ce cluster, calculé par `countActiveLivesByCluster()`.

- **Ce n'est pas** : spectateurs, CPU, RAM, bande passante. Aucune métrique inventée.
- **Coût** : 1 requête de comptage lors de la lecture des clusters (démarrage de live, admin).
- **Échec de la requête** → toutes les charges à `0` (aucune erreur visible).
- **Position** : 3ᵉ critère, **simple comparateur de comptage**.
- **Limite assumée** : pas de ratio `charge / capacité`. Un cluster de poids 1000
  et 5 lives passe après un cluster de poids 200 et 4 lives.
  → À faire évoluer **quand 2 clusters seront réellement actifs** (backlog P4).

### 7.2 Clusters 2 et 3 : placeholders ? Combien de clusters ?

**Vraies lignes en base**, inertes :

| slug | status | is_enabled | is_default | livekit_url |
|---|---|---|---|---|
| `livekit-cloud` | ACTIVE | true | **true** | `NULL` (= `LIVEKIT_URL`) |
| `cluster-2` | DISABLED | false | false | `NULL` |
| `cluster-3` | DISABLED | false | false | `NULL` |

**Aucun plafond** : `slug` UNIQUE, un seul `is_default` (index partiel),
`POST /api/admin/live/clusters` crée N clusters, l'algorithme travaille sur une
liste de N. Le « 3 » du cahier des charges est un **point de départ**, pas une limite.

⚠️ **Piège identifié** (backlog P1) : un cluster avec `livekit_url` mais **sans**
`LIVEKIT_<SLUG>_API_KEY/SECRET` signerait ses jetons avec les **clés globales**
(LiveKit Cloud) → connexions invalides, sans message clair.

### 7.3 Cache 60 s → backend distribué

État : `Map` **par processus**, TTL 60 s, `clearInfrastructureCache()` appelé
par l'admin **sur l'instance qui traite la requête**.

Impact : en multi-instances, une modification de cluster peut rester invisible
**jusqu'à 60 s** sur les autres instances — **uniquement pour les nouveaux
jetons**. Un live **connecté** n'est jamais impacté (l'attribution est en base).

Évolution (par ordre de coût) :

1. **TTL par variable d'environnement** (`LIVE_CLUSTER_CACHE_TTL_MS`, 30–300 s) — zéro infra.
2. **Redis partagé** (naturel : LiveKit auto-hébergé utilise déjà Redis) :
   - clé `live:cluster:<id>` → **ligne cluster** (id, slug, url, status, priority) ;
   - invalidation par **pub/sub** `live:clusters:invalidate` ;
   - 🔒 **règle absolue** : **jamais** `apiKey`/`apiSecret` dans un cache partagé.
     On cache la **ligne** (non secrète), chaque instance résout les **secrets
     localement** — c'est déjà la séparation `resolveClusterConfig` +
     `readClusterCredentials`.
3. **Data Cache Next.js** (`unstable_cache` + `revalidateTag("live-clusters")`)
   si l'on reste sur Vercel (partage régional, moins de contrôle qu'un Redis).

**Invariant** : le cache ne décide **jamais** de l'attribution d'un live en cours.

### 7.4 `assigned_node_id` et nœuds internes

- **Vérifié** : aucun `insert`/`update` n'écrit `assigned_node_id` dans `app/`.
  La colonne est donc **toujours `NULL`**, pour tous les clusters.
- `live_cluster_nodes` est **vide** pour LiveKit Cloud.
- **LiveKit Cloud** : placement dans le cluster = **responsabilité de LiveKit**
  (ni exposé, ni administrable). On ne le simule pas.
- **Cluster auto-hébergé (futur)** : `assigned_node_id` deviendra utile si
  IBXpress doit imposer un nœud (maintenance ciblée, répartition fine).
  Le modèle existe, **aucune logique de sélection de nœud n'est implémentée** :
  la sélection reste **au niveau cluster**.


---

## 8. Ajouter un cluster (procédure)

1. **Serveur** : renseigner les secrets du cluster
   `LIVEKIT_<SLUG>_API_KEY` et `LIVEKIT_<SLUG>_API_SECRET`
   (ex. slug `ovh-eu-1` → `LIVEKIT_OVH_EU_1_API_KEY`).
2. **Admin → Clusters live** : créer ou modifier
   `status = ACTIVE`, `is_enabled = true`, `livekit_url = wss://…`.
3. **Priorité / poids** si plusieurs clusters actifs.
4. **Vérifier** : `GET /api/admin/live/clusters` → `activeLives` cohérent.
5. **Aucun changement mobile** : les lives suivants partent automatiquement.

> Tant que P1 (garde-fou credentials) n'est pas fait, **ne pas activer** un
> cluster avec URL sans avoir créé ses variables d'environnement.

---

## 9. Backlog priorisé (corrections futures)

| # | Sujet | Priorité | Effort | Détail |
|---|---|---|---|---|
| P1 | **Garde-fou credentials** | **Haute** | S | Si `livekit_url` renseignée et aucune clé `LIVEKIT_<SLUG>_*` → cluster **non éligible** (ou activation refusée en admin) + message explicite. |
| P2 | TTL du cache par env | Moyenne | XS | `LIVE_CLUSTER_CACHE_TTL_MS`. |
| P3 | Journaliser le cluster choisi | Moyenne | XS | `console.info("[live/infra] cluster=<slug> live=<id>")` pour diagnostiquer. |
| P4 | Ratio charge / capacité | Basse | S | Classement par `activeLives / capacityWeight` quand ≥ 2 clusters actifs. |
| P5 | Cache partagé Redis + pub/sub | Basse | M | Voir §7.3 (jamais de secrets). |
| P6 | Health-check des nœuds | Basse | M | Uniquement quand un cluster auto-hébergé existera (pas de faux monitoring). |
| P7 | HLS / LL-HLS | Basse | L | `broadcast_mode` existe ; implémentation volontairement absente (§10). |

---

## 10. Volontairement NON implémenté (et pourquoi)

| Sujet | Raison |
|---|---|
| Métriques CPU / RAM / bande passante | Aucune infrastructure auto-hébergée : on n'invente pas de chiffres. |
| Déplacement d'une session WebRTC active | Impossible proprement ; un live garde son cluster. |
| HLS / LL-HLS / MediaMTX / OME | Aucun besoin aujourd'hui (WebRTC = 100–300 ms) ; décision documentée dans `LIVE_V2.md`. |
| Sélection de nœud (`assigned_node_id`) | LiveKit Cloud gère le placement interne. |
| Monitoring multi-fournisseurs | Inutile avec un seul cluster réel. |

---

## 11. Tests

`tests/live/liveInfrastructure.test.ts` — **13 tests**, logique pure :

- éligibilité : `ACTIVE` + activé uniquement ;
- cluster unique retenu (cas actuel) ;
- aucun cluster → `null` (message clair côté API) ;
- `DRAINING` exclu des nouveaux lives ;
- priorité, poids, charge, défaut, nom (ordre déterministe) ;
- attribution forcée : acceptée si éligible, **refusée** sinon, inconnue → `null` ;
- fusion de configuration : URL cluster > URL env, URL invalide ignorée, base absente → `null` ;
- validation admin : statut inconnu refusé, `http://` refusé, slug généré, défauts sûrs (`DISABLED`) ;
- mise à jour partielle : clés inconnues ignorées, corps vide refusé.

Commandes de vérification :

```bash
npx tsc --noEmit
node --import tsx --test "tests/live/*.test.ts" "tests/orders/*.test.ts"
npm run build
```

---

## 12. Compatibilité et rollback

- **Sans la migration 98** : `listLiveClusters` renvoie `available: false` →
  configuration d'environnement ; `startLive` ré-essaie l'INSERT **sans** la
  colonne `assigned_cluster_id`. Comportement identique à avant.
- **Cluster LiveKit Cloud** : `livekit_url = NULL` → l'URL vient de `LIVEKIT_URL`.
  Aucune duplication de configuration, aucun secret en base.
- **Rollback SQL** : bloc commenté en fin de `98_live_clusters.sql`
  (drop index → contraintes → colonnes → tables).

---

## 13. Glossaire

| Terme | Sens |
|---|---|
| **Cluster** | Infrastructure média indépendante (serveur LiveKit ou fournisseur). |
| **Attribution** | Lien `live_sessions.assigned_cluster_id`, figé pour la durée du live. |
| **Éligible** | `status = ACTIVE` **et** `is_enabled = true`. |
| **DRAINING** | « Vidage » : plus de nouveaux lives, les existants continuent. |
| **Charge** | Nombre de lives en cours sur le cluster (`activeLives`). |
| **broadcast_mode** | Stratégie de diffusion prévue (`REALTIME_WEBRTC` aujourd'hui). |

uniquement par la clé de service (serveur). Jamais par le client.
