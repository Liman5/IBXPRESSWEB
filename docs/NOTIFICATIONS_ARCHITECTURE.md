# IBXpress — Notifications : règles métier & architecture cible

> **Nature** : document de SPÉCIFICATION (business rules + architecture). **Aucun code
> exécutable ici** : il sert de base de décision, puis de cahier des charges pour
> l'implémentation.
> **Périmètre** : cloche in-app, push Expo, e-mail (si nécessaire), chat, administration.
> **Cible** : marketplace multi-vendeurs, économique dès le départ, capable de passer de
> quelques centaines à plusieurs centaines de milliers d'utilisateurs.

---

## 0. Principe fondateur

```
ÉVÉNEMENT MÉTIER  →  CATALOGUE (id stable)  →  MOTEUR DE RÈGLES  →  CANAUX (cloche / push / email)
                                                        │
                                                        ├── préférences utilisateur
                                                        ├── anti-spam & regroupement
                                                        └── conservation & nettoyage
```

Deux règles non négociables :

1. **Le code métier ne notifie jamais directement.** Il **émet un événement** identifié
   (`order.shipped`, `chat.message_received`, …). C'est le moteur de règles qui décide
   *qui*, *par quel canal*, *avec quelle priorité*, *pendant combien de temps*.
2. **Aucun canal non configuré ne produit un faux « envoyé ».** Statut `skipped` explicite
   (règle déjà appliquée dans le module de livraison).

---

## 0.1 Ce qui EXISTE déjà (à réutiliser, pas à réécrire)

| Élément | Fichier / table | État |
|---|---|---|
| Table notifications (multi-canal, idempotente) | `prisma/sql/25_notifications.sql` → `public.notifications` | ✅ |
| Préférences par canal | `public.notification_preferences (user_id, channel, enabled)` | ✅ |
| Jetons push Expo | `prisma/sql/31_push_tokens.sql` → `public.push_tokens` | ✅ |
| Politique d'événements livraison → jobs | `app/lib/delivery/notificationPolicy.ts` (module **pur**) | ✅ |
| Persistance / envoi / statuts | `app/lib/delivery/notificationService.ts` | ✅ |
| Canaux (push Expo) | `app/lib/delivery/channels/index.ts` | ✅ |
| Page cloche + API liste | `app/notifications/page.tsx`, `app/api/notifications/route.ts` | ✅ |
| Enregistrement du jeton | `app/api/notifications/push-tokens/route.ts` | ✅ |
| Purge par ancienneté | `public.delivery_purge_notifications(p_days)` | ✅ (grossière) |
| Chat | `app/lib/chat/*`, mobile `messages` | ✅ |
| Mobile : API notifications + jeton | `src/api/notifications*` | ✅ |

**Conclusion** : la fondation existe pour la **livraison**. Le travail consiste à
**généraliser** à toute la marketplace, sans casser l'existant.

---

## 1. Catalogue des événements (identifiants stables)

Convention : `domaine.action`, **immuable** (on ajoute, on ne renomme jamais).
Un identifiant inconnu ne notifie **rien** (retour vide, journalisé).

### 1.1 Commandes

| ID | Déclencheur | Audiences |
|---|---|---|
| `order.created` | commande validée | acheteur, vendeur |
| `order.accepted` / `order.rejected` | décision vendeur | acheteur |
| `order.cancelled` | annulation | acheteur, vendeur |
| `order.ready` | prête à expédier | acheteur |
| `order.shipped` | expédiée | acheteur, vendeur |
| `order.in_transit` | en transit | acheteur |
| `order.delivered` | livrée | acheteur, vendeur |
| `order.dispute_opened` / `order.dispute_updated` | litige | acheteur, vendeur, support |

### 1.2 Paiements & remboursements

| ID | Déclencheur | Audiences |
|---|---|---|
| `payment.pending` | en attente | acheteur |
| `payment.completed` | confirmé | acheteur, vendeur |
| `payment.failed` | refusé | acheteur |
| `payment.refunded` | remboursé | acheteur |
| `payout.sent` | rémunération envoyée | vendeur |
| `wallet.credited` / `wallet.debited` | mouvement de solde | utilisateur concerné |

### 1.3 Livraison (existant — IDs internes conservés)

`driver_found`, `package_picked_up`, `driver_nearby`, `delivered`, `return_notice`,
`incident_notice`, `new_mission`, `location_required`, `earning_available`.

> Une **table de correspondance** projette ces identifiants internes vers le catalogue
> général (`delivery.driver_found`, …). Aucune donnée existante n'est réécrite.

### 1.4 Vendeurs & produits

| ID | Déclencheur | Audiences |
|---|---|---|
| `product.new_from_followed_seller` | nouveau produit d'un vendeur suivi | abonné |
| `product.back_in_stock` | retour en stock d'un produit suivi | intéressé |
| `product.price_dropped` | baisse de prix | intéressé |
| `seller.new_follower` | nouveau follower | vendeur |
| `seller.verified` / `seller.suspended` | décision boutique | vendeur |

### 1.5 Communication

| ID | Déclencheur | Audiences |
|---|---|---|
| `chat.message_received` | message privé | destinataire |
| `chat.order_message` | message lié à une commande | acheteur, vendeur |
| `support.reply` | réponse du support | demandeur |

### 1.6 Compte, sécurité, KYC

| ID | Déclencheur | Audiences |
|---|---|---|
| `security.new_login` | connexion inhabituelle | utilisateur |
| `security.password_changed` | mot de passe modifié | utilisateur |
| `kyc.approved` / `kyc.rejected` | vérification | utilisateur |
| `account.suspended` / `account.reactivated` | suspension | utilisateur |

### 1.7 Marketing & découverte

| ID | Déclencheur | Audiences |
|---|---|---|
| `promo.started` | promotion active | opt-in |
| `campaign.offer` | campagne ciblée | opt-in |
| `recommendation.digest` | suggestions groupées | opt-in |
| `live.started` | vendeur suivi en direct | abonné |

### 1.8 Système & support

| ID | Déclencheur | Audiences |
|---|---|---|
| `system.maintenance` | maintenance planifiée | tous |
| `system.announcement` | annonce produit | tous |

---

## 2. Catégories de notifications

Chaque événement appartient à **une seule** catégorie. La catégorie porte les règles
par défaut (canaux, priorité, conservation, quota).

| Catégorie | Contenu | Nature |
|---|---|---|
| `commerce` | commandes | transactionnel |
| `delivery` | livraison & suivi | transactionnel |
| `payment` | paiements, remboursements, portefeuille | **critique** |
| `communication` | messages, support | conversationnel |
| `followed_sellers` | nouveaux produits, directs des vendeurs suivis | marketing ciblé |
| `product_alerts` | retour en stock, baisse de prix | marketing ciblé |
| `recommendations` | suggestions personnalisées | marketing |
| `promotions` | promos, campagnes | marketing |
| `security` | connexion, mot de passe, suspension | **critique** |
| `account_kyc` | vérification, statut compte | transactionnel |
| `system` | maintenance, annonces | informatif |
| `support` | tickets | conversationnel |

---

## 3. Matrice Push / Cloche / E-mail (règles par défaut)

« Cloche » = notification in-app persistée. « Push » = notification système (Expo).
« E-mail » = uniquement si un vrai besoin (et si le fournisseur est configuré).

| Événement (famille) | Priorité | Cloche | Push | E-mail | Conservation |
|---|---|---|---|---|---|
| `payment.completed` / `payment.failed` | **critique** | ✅ | ✅ | ✅ (reçu) | 365 j |
| `payment.refunded` | **critique** | ✅ | ✅ | ✅ | 365 j |
| `security.*`, `account.suspended` | **critique** | ✅ | ✅ | ✅ | **protégé 365 j** |
| `order.created` | haute | ✅ | ✅ | ❌ | 180 j |
| `order.shipped` / `delivered` | haute | ✅ | ✅ | ❌ | 180 j |
| `order.dispute_*` | haute | ✅ | ✅ (+support) | ❌ | 365 j |
| `delivery.*` (existant) | haute/normale | ✅ | ✅ | ❌ | 90 j |
| `chat.message_received` | haute | ✅ **résumé seulement** | ✅ si conversation fermée | ❌ | 30 j |
| `support.reply` / `ticket.*` | haute | ✅ | ✅ | ❌ | 180 j |
| `kyc.approved` / `kyc.rejected` | haute | ✅ | ✅ | ✅ | 365 j |
| `product.new_from_followed_seller` | normale | ✅ | ✅ (groupé) | ❌ | 7 j |
| `live.started` | normale | ✅ | ✅ (1 par vendeur / 6 h) | ❌ | 2 j |
| `product.back_in_stock` / `price_dropped` | normale | ✅ | ✅ (groupé) | ❌ | 7 j |
| `promo.started` / `campaign.offer` | basse | ✅ | ✅ **≤ 2 / jour** | ❌ | 7 j |
| `recommendation.digest` | basse | ✅ | ✅ **1 / jour (digest)** | ❌ | 7 j |
| `seller.new_follower` | basse | ✅ | ❌ | ❌ | 30 j |
| `system.maintenance` | normale | ✅ | ✅ | ❌ | 30 j |
| `system.announcement` | basse | ✅ | ✅ (opt-in) | ❌ | 7 j |

**Trois invariants** :

1. `payment.*`, `security.*` : **jamais désactivables** (ni par l'utilisateur, ni par l'admin).
2. `chat.*` : le **contenu du message n'est jamais dans la notification** (uniquement
   « Nouveau message de X ») — le message reste dans le chat.
3. Tout événement **sans ligne** dans la matrice → **cloche uniquement**, priorité normale,
   conservation 30 j (comportement sûr par défaut).

---

## 4. Trois niveaux de règles (et leurs garde-fous)

| Niveau | Événements | Ce que l'admin PEUT changer | Ce qu'il NE PEUT PAS |
|---|---|---|---|
| 🔴 **Critique** | `payment.*`, `security.*`, `account.suspended` | rien (affichage seulement) | désactiver, réduire la conservation sous 365 j, changer le contenu |
| 🟠 **Transactionnel** | `order.*`, `delivery.*`, `kyc.*`, `support.*` | conservation (≥ 30 j), activation cloche, modèle de contenu | supprimer le canal cloche, empêcher l'événement |
| 🟢 **Marketing / découverte** | `promo.*`, `campaign.*`, `recommendation.*`, `product.*`, `seller.new_follower`, `live.started` | tout : on/off, push ou cloche, conservation, quotas | dépasser les quotas **système** (§6) |

**Garde-fous techniques (dans le code, pas seulement dans l'UI)** :

- la matrice critique est **codée en dur** (constante), pas en base → même une erreur
  d'administration ne peut pas la casser ;
- l'API admin **refuse** (409) toute tentative de modifier un événement critique ;
- la conservation minimale est **vérifiée côté serveur** (`CHECK` + validation API) ;
- toute modification admin est **journalisée** (qui, quoi, avant/après).

---

## 5. Préférences utilisateur

La table `notification_preferences` existe **par canal**. On l'étend à deux niveaux :

```
Préférence (canal)      → push ON/OFF, cloche ON/OFF (email ON/OFF si activé)
Préférence (catégorie)  → ex. « Nouveaux produits » OFF, « Commandes » forcément ON
```

Règles :

- **critique** : non modifiable (« Sécurité et paiements : toujours activés ») ;
- **transactionnel** : push modifiable, **cloche toujours active** ;
- **marketing** : tout modifiable, plus un interrupteur global « Ne pas déranger ».

« Ne pas déranger » est **implémenté** (P8, `app/lib/notifications/quietHours.ts`) : plage horaire
par utilisateur (21 h – 8 h par défaut, heure locale de l'appareil). Pendant la plage, la **push
attend**, la **cloche conserve tout**, et les événements **critiques** passent toujours.

Valeurs par défaut proposées : push **ON** pour `commerce`, `delivery`, `payment`,
`security`, `communication` ; push **OFF** pour `recommendations` ; le reste **ON** avec
quotas.


---

## 6. Anti-spam et regroupement intelligent

Sans cela, 100 vendeurs suivis × 3 publications = **300 push** → désinstallation.

### 6.1 Quotas (par utilisateur)

| Type de notification | Limite |
|---|---|
| Critique (`payment.*`, `security.*`) | **aucune limite** (priorité absolue) |
| Transactionnel (`order.*`, `delivery.*`) | 20 / heure |
| Conversationnel (`chat.*`) | 10 / heure (résumé au-delà) |
| Marketing (`promo.*`, `campaign.*`, `recommendation.*`) | **2 / jour**, 1 / 6 h |
| Découverte (`product.*`, `live.started`) | 3 / jour, **regroupés** |

Fenêtres glissantes calculées côté serveur à partir de `notifications`
(index `(user_id, created_at)` déjà présent). Aucune table supplémentaire nécessaire.

### 6.2 Regroupement (batching)

| Situation | Comportement |
|---|---|
| ≥ 3 mêmes événements en 30 min | **1 notification** : « 12 nouveaux produits chez les vendeurs que vous suivez » |
| ≥ 5 messages d'une même conversation | « 5 nouveaux messages de Awa » (une seule push) |
| Plusieurs promos le même jour | digest : « 3 promotions aujourd'hui » |
| Suggestions | **un seul digest par jour** (jamais en temps réel) |

Le regroupement se fait **avant** l'envoi push. La **cloche**, elle, conserve les lignes
individuelles (l'utilisateur peut tout consulter).

### 6.3 Priorité en cas de rafale

Ordre d'envoi strict : **critique → transactionnel haute → conversationnel → découverte →
marketing**. En cas de dépassement de quota, les plus basses sont **différées** (pas
supprimées) : elles partiront dans le prochain digest.

---

## 7. Images dans les notifications

Objectif Alibaba-like : visuel produit, **sans** télécharger une image lourde.

```
notification.params = {
  imageType: "product",
  imageRef:  "<product_id>",
  imageUrl:  "https://…/thumb-320.webp",   // miniature, jamais l'original
  fallback:  "https://…/ibx-logo.png"      // si le produit n'existe plus
}
```

Règles :

1. **Toujours une miniature** (≤ 320 px, WebP) : on réutilise les miniatures déjà générées
   par `product_media.thumbnail_url`.
2. **Jamais d'URL presignée** (elle expire) : seulement des URL publiques R2.
3. **Fallback obligatoire** : produit supprimé → logo IBXpress, jamais de carte cassée.
4. **Android / iOS** : Android affiche l'image en « big picture » ; iOS en pièce jointe.
   On envoie donc `imageUrl` **et** un texte auto-suffisant (la notification doit rester
   compréhensible sans l'image).
5. **Pas d'image** pour `security.*`, `payment.*`, `chat.*` (risque de confusion, poids).

---

## 8. Cycle de vie et conservation

Trois états, **une seule colonne** suffit : `expire_at`.

```
created_at ────► visible dans la cloche ────► expire_at ────► purge
                    (statut "active")          (statut "expired")   (DELETE)
```

| Catégorie | `expire_at` par défaut |
|---|---|
| critique (paiement, sécurité) | +365 j (**plancher imposé**) |
| transactionnel (commandes, livraison) | +90 j (configurable 30–365) |
| conversationnel (chat, support) | +30 j |
| marketing / découverte | +7 j |
| système | +30 j |

**Nettoyage** (remplace la purge grossière actuelle) :

```sql
-- à exécuter par tâche planifiée (quotidienne)
SELECT public.notifications_purge_expired(5000);  -- par lots, jamais un DELETE massif
```

- purge **par lots** (5 000 lignes) pour ne pas bloquer la base ;
- index partiel `WHERE expire_at IS NOT NULL` pour que la purge reste instantanée ;
- les notifications **critiques** ne sont jamais purgées avant 365 j ;
- l'utilisateur peut masquer (suppression logique) mais la purge système reste maîtresse.

**Économie réelle** : une cloche n'a besoin que de ~30 jours d'historique utile. Sans
`expire_at`, la table grossit de plusieurs centaines de milliers de lignes/an.

---

## 9. Actions utilisateur

| Action | Effet | Réversible |
|---|---|---|
| Marquer comme lu | `read_at = now()` | — |
| Tout marquer comme lu | idem en masse | — |
| Supprimer **une** notification | `deleted_at = now()` (logique) | oui (support) |
| Supprimer une sélection | idem en masse | oui |
| Tout supprimer | idem en masse | oui |
| Notifications **critiques** | suppression **interdite** (masquage seulement) | — |

La suppression **physique** reste réservée à la purge système : l'utilisateur ne peut pas
détruire une preuve de paiement ou de sécurité.

---

## 10. Chat : architecture séparée

Le chat **n'est pas** la cloche. Notifications et messages sont deux systèmes distincts.

### 10.1 Listes et pagination

| Élément | Stratégie |
|---|---|
| Conversations | **20** par page, pagination au défilement |
| Messages d'une conversation | **50** derniers, puis **50** de plus en remontant (`before=`) |
| Recherche | par conversation, jamais sur 10 000 messages d'un coup |
| Compteur non-lus | agrégé par conversation (pas un comptage ligne à ligne) |

### 10.2 Conversations liées à une commande

- `conversation.order_id` renseigné → **conservation longue (365 j)**, consultable en cas
  de litige ;
- ces conversations **ne sont jamais purgées** automatiquement tant que le litige est ouvert ;
- elles apparaissent dans le dossier litige côté admin (lecture seule).

### 10.3 Archivage plutôt que suppression

- `archived_at` : la conversation disparaît de la liste active, **les messages restent** ;
- purge des **pièces jointes** (images, vidéos, fichiers) avant celle du texte : ce sont
  elles qui coûtent, pas le texte ;
- le texte est conservé plus longtemps que les médias.

### 10.4 Notifications de messages

- déclenchées **hors** de l'insertion du message (événement `chat.message_received`) ;
- **jamais** le contenu du message dans la push ;
- **groupées** (5 messages = 1 push), **jamais** plus de 10/heure ;
- pas de push si l'utilisateur **lit déjà** la conversation (présence).


---

## 11. Modèle de données cible (extension de l'existant)

### 11.1 `notifications` — colonnes à AJOUTER (sans rien supprimer)

| Colonne | Type | Rôle |
|---|---|---|
| `category` | text NOT NULL DEFAULT `'system'` | catégorie (§2) |
| `event_key` | text NOT NULL DEFAULT `'system.announcement'` | ID stable du catalogue (§1) |
| `priority` | text NOT NULL DEFAULT `'normal'` | `critical` / `high` / `normal` / `low` |
| `expire_at` | timestamptz | fin de visibilité normale (§8) |
| `deleted_at` | timestamptz | suppression logique par l'utilisateur (§9) |
| `group_key` | text | regroupement (« follow:products », « chat:<id> ») |
| `group_count` | integer NOT NULL DEFAULT 1 | nombre d'événements regroupés |
| `image_url` | text | miniature (https publique) |
| `deep_link` | text | route interne (`/orders/<id>`, `/messages/<id>`) |

Index à ajouter :

```sql
CREATE INDEX IF NOT EXISTS idx_notifications_expire
  ON public.notifications (expire_at) WHERE expire_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_category
  ON public.notifications (user_id, category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_group
  ON public.notifications (user_id, group_key, created_at DESC) WHERE group_key IS NOT NULL;
```

`notification_type` et `channel` **restent** : compatibilité totale avec l'existant.

### 11.2 `notification_preferences` — extension

| Colonne | Rôle |
|---|---|
| `category` | préférence par catégorie (nullable = préférence globale du canal) |
| `muted_until` | « Ne pas déranger » (les critiques passent toujours) |

Contrainte : `UNIQUE (user_id, channel, category)`.

### 11.3 Nouvelles tables

| Table | Rôle |
|---|---|
| `notification_rules` | règles **modifiables** par l'admin (événements non critiques) : canaux, conservation, quota, actif |
| `notification_outbox` | file d'envoi (retry, backoff, verrou) — évite de bloquer la requête métier |
| `notification_admin_log` | journal des modifications admin (qui, quoi, avant/après) |
| `notification_digests` | état des digests (quotidiens) pour ne pas renvoyer deux fois |

> Les événements **critiques** ne sont **pas** dans `notification_rules` : ils sont
> codés en dur. Aucune ligne en base ne peut les désactiver.

### 11.4 Chat (existant) — colonnes à ajouter

| Table | Colonne | Rôle |
|---|---|---|
| `conversations` | `order_id` | lier à une commande (litige) |
| `conversations` | `archived_at` | archivage sans suppression |
| `conversations` | `last_message_at` | tri et compteur non-lus |
| `messages` | `attachment_count` | purge des médias avant le texte |

---

## 12. Architecture logicielle (fichiers)

```
app/lib/notifications/
  catalog.ts        → catalogue des événements (IDs stables) + catégories + matrice PAR DÉFAUT
  rules.ts          → fusion règles par défaut + règles admin (notification_rules)
  guards.ts         → protections critiques (refus de modification), planchers de conservation
  quotas.ts         → fenêtres glissantes (heure/jour), décision « envoyer / différer »
  grouping.ts       → regroupement (group_key, group_count, digest)
  render.ts         → titre/corps/image/deep_link par événement (textes FR)
  dispatch.ts       → orchestrateur : événement → jobs → quotas → outbox
  outbox.ts         → écriture/envoi avec retry (push Expo, cloche, email)
  expiry.ts         → calcul de `expire_at` + purge par lots
```

| Règle d'architecture | Détail |
|---|---|
| **Pur / testable** | `catalog`, `rules`, `guards`, `quotas`, `grouping`, `render` n'importent ni Next ni Supabase |
| **Une seule porte** | rien n'écrit dans `notifications` en dehors de `dispatch`/`outbox` |
| **Non bloquant** | l'événement métier ne doit **jamais** échouer parce qu'une notification échoue |
| **Réutilisation** | `app/lib/delivery/notificationPolicy.ts` reste la source pour la livraison, projetée dans le catalogue |

### Flux d'un événement

```
action métier (API)
   └─ emit("order.shipped", { orderId, userId, … })
        └─ dispatch()
             ├─ rules.resolve(event)        → canaux + priorité + conservation
             ├─ guards.check(event)         → critique ? non modifiable
             ├─ prefs.filter(user, category)→ préférences utilisateur
             ├─ quotas.check(user, category)→ envoyer / différer
             ├─ grouping.merge(...)         → group_key / digest
             ├─ render.build(...)           → titre, corps, image, deep_link
             └─ outbox.enqueue(jobs)        → ligne notifications + envoi push
```

---

## 13. Expo / plates-formes

| Sujet | Décision |
|---|---|
| Jeton | `ExponentPushToken[…]` enregistré dans `push_tokens` (déjà en place) |
| Permissions | demandées **après** une action utile (jamais au premier écran) |
| Canal Android | 3 canaux : `default` (transactionnel), `messages`, `marketing` (silencieux) |
| Deep link | `notification.deep_link` → navigation directe (`/orders/<id>`, `/messages/<id>`) |
| Idempotence | clé `(user_id, channel, notification_type, event_id)` **déjà** en base |
| Jeton mort | réponse Expo `DeviceNotRegistered` → `push_tokens.is_active = false` |
| Expo Go | **aucun push distant** : message clair, canal `skipped` (déjà codé) |
| Web push | hors périmètre v1 (cloche uniquement) |

---

## 14. Sécurité et permissions

| Règle | Application |
|---|---|
| Lecture | RLS existante : chacun lit **ses** notifications, l'admin voit tout |
| Écriture | serveur uniquement (clé de service) ; client = `read_at` / `deleted_at` seulement |
| Admin | `requireAdmin` sur **toutes** les routes de gestion |
| Journal | `notification_admin_log` : aucune modification silencieuse |
| Données sensibles | jamais de montant complet, jamais de numéro de carte, jamais de mot de passe dans le corps |
| Chat | le contenu n'est **jamais** dupliqué dans `notifications` |


---

## 15. Plan d'implémentation progressif

Aucune phase ne casse les notifications de livraison existantes.

| Phase | Contenu | Livraison | Risque |
|---|---|---|---|
| **P0 — Fondation** | catalogue `catalog.ts`, matrice par défaut, `guards.ts`, tests purs | Web (aucune migration) | très bas |
| **P1 — Schéma** | migration 99 : colonnes `category`, `event_key`, `priority`, `expire_at`, `deleted_at`, `group_key`, `group_count`, `image_url`, `deep_link` + index | Web (à exécuter par toi) | bas |
| **P2 — Moteur** | `dispatch`, `outbox`, `expiry`, quotas, regroupement ; branchement des **événements commandes** | Web | moyen |
| **P3 — Cloche** | filtre par catégorie, « tout lu », suppression logique, pagination, deep links | Web + mobile | bas |
| **P4 — Chat** | pagination 20/50, `order_id`, `archived_at`, notifications groupées hors contenu | Web + mobile | moyen |
| **P5 — Admin** | section « Notifications » : matrice, quotas, conservation, journal ; **critiques en lecture seule** | Web | moyen |
| **P6 — Mobile** | canaux Android (3), deep links, préférences par catégorie | **OTA** (runtime 1.3.0) | bas |
| **P7 — Nettoyage** | tâche planifiée `notifications_purge_expired(5000)`, métriques | Serveur (cron) | bas |
| **P8 — Ne pas déranger** | plage de silence par utilisateur (21 h → 8 h par défaut), migration 101, réglage dans le profil ; le critique n'y échappe pas et la cloche garde tout | Web + mobile | bas |

Dépendances externes :

- **push réel** : nécessite un **build** (Expo Go ne reçoit rien) — déjà vrai aujourd'hui ;
- **e-mail** : seulement si un fournisseur est configuré (sinon `skipped`) ;
- **cron** : Vercel Cron ou tâche Supabase (`pg_cron`).

---

## 16. Décisions à valider avant toute implémentation

| # | Question | Recommandation |
|---|---|---|
| 1 | Les quotas marketing (2/jour) sont-ils acceptables commercialement ? | Oui ; ajustables par catégorie |
| 2 | L'utilisateur peut-il couper **toutes** les push transactionnelles ? | **Non** pour `payment`/`security` ; oui pour le reste |
| 3 | Conservation des commandes | 180 j (relevés comptables) |
| 4 | Conservation des messages liés à une commande | 365 j, purge bloquée si litige ouvert |
| 5 | Digest quotidien des recommandations à quelle heure ? | 18 h locale |
| 6 | Faut-il un canal **SMS** ? | **Non** en v1 (coût, pas de fournisseur) |
| 7 | « Ne pas déranger » : plage horaire ? | 21 h – 8 h (sauf critique) |
| 8 | Les admins reçoivent-ils les alertes d'incident en push ? | Oui, catégorie `support`, priorité haute |
| 9 | Images dans les push : produits uniquement ? | Oui (jamais pour paiement/sécurité/chat) |
| 10 | Suppression utilisateur : logique partout ? | Oui ; physique réservée à la purge |

### Critères d'acceptation de la fondation

1. Un événement inconnu **ne notifie rien** et ne lève pas d'erreur.
2. `payment.completed` est **impossible à désactiver** (API admin → 409).
3. 30 nouveaux produits de vendeurs suivis → **1 seule push** groupée.
4. Une notification expirée n'apparaît plus dans la cloche, sans être supprimée avant purge.
5. La purge supprime **par lots** et laisse intactes les notifications critiques < 365 j.
6. Le chat reste fluide : 20 conversations, 50 messages par page.
7. Aucune notification de chat ne contient le texte du message.
8. La livraison (module existant) continue d'émettre exactement les mêmes notifications.
9. Aucun secret, aucune donnée bancaire, aucun mot de passe dans un corps de notification.
10. Toute modification admin est journalisée avec avant/après.

---

## 17. Ce qu'il ne faut PAS faire

- ❌ envoyer une push par événement sans quota (spam → désinstallation) ;
- ❌ supprimer `notification_type` / `channel` existants (casserait la livraison) ;
- ❌ rendre les événements critiques modifiables en base ;
- ❌ mettre le texte d'un message de chat dans une notification ;
- ❌ faire un `DELETE` massif de la table (blocage base) ;
- ❌ bloquer une commande parce qu'une notification a échoué ;
- ❌ utiliser l'image originale d'un produit dans une push.

| `ticket.created` / `ticket.updated` | suivi de demande | demandeur, support |

---

## 18. Etat d''implementation

### P0 - FONDATION PURE (fait)

| Fichier | Role |
|---|---|
| `app/lib/notifications/catalog.ts` | Catalogue des evenements (cles stables), niveau, priorite, canaux, conservation, audiences |
| `app/lib/notifications/rules.ts` | Fusion catalogue + surcharges admin (`resolveNotificationRule`, `buildEffectiveRules`) |
| `app/lib/notifications/guards.ts` | Garde-fous : critique non modifiable, cloche incompressible, canaux supportes |
| `app/lib/notifications/quotas.ts` | Quotas par categorie (heure/jour/espacement) ; critique jamais limite |
| `app/lib/notifications/grouping.ts` | Regroupement + textes groupes (chat : jamais le contenu) |
| `app/lib/notifications/render.ts` | Table de modeles, liens profonds filtres, images https seulement |
| `app/lib/notifications/expiry.ts` | `expire_at`, expiration, purge autorisee (plancher critique 365 j) |
| `tests/notifications/notifications.test.ts` | 21 tests (catalogue, garde-fous, quotas, regroupement, rendu, cycle de vie) |

### P1 - MIGRATION (fichier pret, a executer par le proprietaire)

`prisma/sql/99_notifications_engine.sql` :
- 10 colonnes ajoutees a `notifications` (aucune suppression) ;
- 4 index de lecture (cloche, categorie, expiration, non-lus) ;
- 5 tables : `notification_rules`, `notification_category_preferences`,
  `notification_outbox`, `notification_admin_log`, `notification_digests` ;
- `notifications_purge_expired(p_batch)` : purge par lots, plancher critique 365 j ;
- 8 surcharges de reference (aucun evenement critique) ;
- bloc de verification `RAISE NOTICE`.

### Reste a faire

- **P2** : `dispatch.ts` (porte d''ecriture unique) + branchement commandes/paiements.
- **P3** : cloche (API `GET /api/notifications` paginee + filtres categorie).
- **P4** : chat (pagination 20/50, conversations liees aux commandes, archivage).
- **P5** : administration (liste des regles, modification avec journal, protection critique).
- **P6** : mobile (3 canaux Android, deep links, desinscription des jetons morts).
- **P7** : tache de purge planifiee (cron) + digests quotidiens.

> Les modules P0 ne sont pas encore appeles par les routes existantes :
> aucun comportement actuel n''a ete modifie.

---

## 19. Etat d''implementation P2 -> P7 (livre)

### P2 - Moteur d''envoi

| Fichier | Role |
|---|---|
| `app/lib/notifications/dispatchPlan.ts` | CERVEAU PUR : regle -> activation -> preferences -> quotas -> regroupement -> rendu -> expiration |
| `app/lib/notifications/service.ts` | Execution : surcharges, preferences, compteurs, ecriture, push Expo, repli si migration absente |
| `app/lib/notifications/integrations.ts` | Branchements metier (commande, chat, live) ; ne notifie jamais l''auteur de l''action |
| Branche reellement | `POST /api/orders` (accuse acheteur) et `POST /api/chat/.../messages` (destinataire, sans contenu) |

### P3 - Cloche

`app/api/notifications/cloche/route.ts` (GET page + POST actions) et `app/lib/notifications/cloche.ts` :
page de 20 (max 50), curseur `created_at|id`, filtre par categorie, `mark_all_read`,
suppression LOGIQUE (critique seulement masquee), preferences par categorie (paiement/securite refusees).

### P4 - Chat

`app/lib/chat/pagination.ts` : 20 conversations / 50 messages, curseurs surs, fusion sans doublon,
archivage (jamais de suppression). `listMessages` accepte `before` ; `listConversations` accepte
`limit`/`cursor`/`includeArchived` ; `PATCH /api/chat/conversations/{id} { archived }`.
Migration `100_chat_archive.sql` (`archived_at` + `chat_archive_inactive`).

### P5 - Administration

`app/lib/notifications/admin.ts` (validation pure + journal), `GET/PATCH /api/admin/notifications/rules`
(409 pour un evenement critique), `app/lib/notifications/client.ts`, panneau
`AdminNotificationRulesPanel.jsx` et section **Notifications** du menu admin.

### P6 - Mobile

`src/features/notifications/channels.ts` (3 canaux Android, chargement OPTIONNEL),
`src/features/notifications/deepLink.ts` (liens internes uniquement),
`src/api/notifications.ts` (cloche paginee, tout lire, suppression, preferences).
**Activation du push = installer `expo-notifications` + build** (module natif absent du binaire 1.3.0).

### P7 - Maintenance

`app/lib/notifications/digest.ts` (un digest par jour et par categorie)
et `app/api/cron/notifications-purge/route.ts` : purge par lots, archivage des conversations,
purge de l''outbox. Protege par `CRON_SECRET` (503 si absent).

### P8 - Ne pas deranger (plage de silence)

| Fichier | Role |
|---|---|
| `app/lib/notifications/quietHours.ts` | CERVEAU PUR : plage horaire locale (21 h -> 8 h par defaut), traversee de minuit, reprise de la push, validation du reglage |
| `app/lib/notifications/preferences.ts` | lecture/ecriture de `notification_quiet_hours` (repli sur la plage par defaut si la migration 101 manque) |
| `app/lib/notifications/dispatchPlan.ts` | applique la plage AVANT les quotas : la push attend, la cloche reste, `quietDeferred` journalise la reprise |
| `app/lib/notifications/service.ts` | charge les plages des destinataires en une requete et expose `quietDeferred` |
| `POST /api/notifications/preferences` | `{ quietHours: { enabled, startHour, endHour, offsetMinutes } }` (400 si heures invalides) |
| `NotificationPreferencesPanel.jsx` | bloc « Ne pas deranger » dans le profil (interrupteur + heures, heure de l'appareil) |

Invariants verifies par les tests : le CRITIQUE (`payment.*`, `security.*`) **n'est jamais**
mis en silence ; la cloche n'est **jamais** retiree ; une notification sans canal restant est
**reportee** (jamais jetee).

### P9 - Temps reel SANS Firebase (mobile)

IBXpress **n'utilise pas Firebase** : aucune push systeme Android n'est possible sans
FCM (contrainte Google). La voie retenue est donc :

```
notifyEvent (serveur) -> INSERT public.notifications -> Supabase Realtime (WebSocket)
      -> telephone : notification LOCALE (expo-notifications) + cloche rafraichie
```

| Fichier | Role |
|---|---|
| `src/features/notifications/inboxRealtime.ts` | abonnement `postgres_changes` sur `public.notifications` filtre `user_id=eq.<moi>`, une seule alerte par evenement (canal `in_app`), **premier plan uniquement** : ferme des que l'app passe en arriere-plan |
| `src/features/notifications/localAlerts.ts` | permission + notification locale immediate (`trigger: null`), deep link transporte dans `data` |
| `src/features/notifications/registerPush.ts` | la permission et les canaux Android sont assures MEME sans jeton push ; statut explicite `local_only` |
| `prisma/sql/102_realtime_notifications.sql` | publie `notifications` sur `supabase_realtime` (INSERT seulement) ; aucune table, colonne ni policy modifiee |

**Limite assumee** : sans FCM, une application **fermee** par Android ne peut pas etre
reveillee. Les alertes arrivent application ouverte ou recemment en arriere-plan ;
tout le reste apparait dans la cloche au lancement suivant. Aucun faux « envoye » :
le statut est `local_only`, jamais `sent`.

### Cloche : performance (web + mobile)

| Changement | Effet |
|---|---|
| `GET /api/notifications/cloche` au lieu de `GET /api/notifications` | la page n'appelle plus `materializeForUser` (scan des commandes de livraison) a chaque ouverture — **web ET mobile** |
| page de 20 par curseur STABLE `created_at + id` | aucune lecture de tout l'historique, et **aucune notification sautee ni dupliquee** quand plusieurs partagent le meme horodatage |
| cache local par compte (60 s) : `localStorage` (web), `AsyncStorage` (mobile) | affichage immediat, puis verification silencieuse ; aucun rendu si rien n'a change |
| canaux (`notification_preferences`) charges APRES le premier affichage | ils ne sont plus dans le chemin critique |
| `channelId` + `priority` dans les messages Expo | le canal Android (messages / marketing / default) et la priorite sont enfin respectes |

Le cache est lie au compte, expire et n'est jamais une source de verite : aucune
action n'est faite hors ligne, Supabase reste la reference.


### Migrations a executer

1. `prisma/sql/99_notifications_engine.sql`
2. `prisma/sql/100_chat_archive.sql`
3. `prisma/sql/101_notification_quiet_hours.sql`
4. `prisma/sql/102_realtime_notifications.sql`

Les trois sont idempotentes. Sans elles, le systeme fonctionne avec les colonnes historiques
(repli explicite dans `service.ts` et `cloche.ts`).

### Tests

`tests/notifications/notifications.test.ts` (21) + `tests/notifications/notificationsEngine.test.ts` (11)
= **46 tests** des modules purs au total (dont 11 pour la plage de silence « Ne pas déranger »).
