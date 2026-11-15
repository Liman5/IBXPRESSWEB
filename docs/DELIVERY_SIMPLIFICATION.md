# IBXpress — Simplification du système de livraison (document de pilotage)

> ⚠️ Document de travail : il conserve la mission, les décisions et l'avancement
> pour ne rien perdre entre les sessions. **Aucune fonctionnalité n'y est activée.**
> Nom de la plateforme : **IBXpress** (jamais « IBX Express »).

---

## 0. RÈGLES ABSOLUES DE TRAVAIL (données par le propriétaire)

1. Travailler **par étapes**, jamais tout d'un coup.
2. Pour chaque étape :
   1. analyser les fichiers concernés ;
   2. corriger le **Web** ;
   3. vérifier la cohérence du Web ;
   4. corriger le **Mobile** avec la même logique fonctionnelle ;
   5. vérifier les incohérences Web ↔ Mobile ;
   6. produire un rapport clair (fait / reste à faire) ;
   7. **s'arrêter et attendre les instructions**.
3. **Ne rien pousser sur GitHub.**
4. **Ne publier aucune mise à jour OTA.**
5. Ne pas considérer le travail terminé sans demande explicite de finalisation.
6. Pas de réécriture large : conserver ce qui est solide
   (machine à états des missions, codes, GPS, éligibilité livreur, calcul serveur des prix).
7. Corriger proprement les traces anciennes, incohérences et données devenues inutiles.
8. Une migration SQL doit être propre, cohérente, **sans structure orpheline**.
9. **Ne pas deviner** : vérifier le code **et** la base avant chaque correction.

---

## 1. VISION CIBLE (une seule logique, sans ambiguïté)

### Client — 2 choix réels + une échappatoire

| Choix | Ce qui se passe |
|---|---|
| **Livraison** | tarif applicable affiché s'il existe, sinon « Demander un devis au vendeur » |
| **Retrait chez le vendeur** | paiement produit sur IBXpress, code de retrait, **aucune mission** |
| **Demander un devis** | ouvre une conversation dédiée à la livraison — **n'est pas un mode d'expédition** |

### Distinctions à ne plus jamais confondre

| Notion | Nature | Où elle vit |
|---|---|---|
| **Estimation IBXpress** | indicative (distance / poids), **jamais facturée seule** | calculée, affichée à part |
| **Tarif applicable** | montant réel configuré (zone, forfait) | `delivery_rates` |
| **Devis** | prix proposé par le vendeur puis accepté | `order_deliveries.quote_*` |
| **Prix final payé** | total de la commande | `orders.total_amount` |

### Paiement (règle actuelle, à ne pas dépasser)

- Le **produit** se paie **sur IBXpress**.
- Les **frais de livraison** peuvent être payés en ligne (tarif confirmé) ou,
  si le workflow le prévoit, réglés à la réception.
- **Pas de « paiement complet à la livraison »** : ce n'est pas une priorité et
  cela ne doit pas être présenté comme le workflow standard.

### Vendeur — l'exécution lui appartient

| Option | État cible |
|---|---|
| Publier au **réseau de livreurs IBXpress** | ✅ actif |
| Assigner à **son équipe** | ✅ actif |
| **Livrer lui-même** | ✅ à rendre explicite |
| **Transporteur externe** | ⛔ visible mais **inactif** tant que non intégré |

### Livreur

Mission éligible → acceptation → collecte (code) → livraison (code) → gains.

### Administration

Commandes anormales, missions, incidents, **paramètres de notification** globaux.


---

## 2. CONSTATS D'AUDIT À CORRIGER (référence)

| # | Problème | Preuve |
|---|---|---|
| B1 | « Contacter le vendeur » écrit `mode='contact_seller'` interdit par le CHECK de `order_deliveries` | `56_order_deliveries.sql:29` ; aucune migration ne l'élargit |
| B2 | 3 vérités du mode : `order_deliveries.mode` / `delivery_orders.mode` / `orders.delivery_method` | 10 missions sur 12 sans choix client ; 1 cas contradictoire mesuré |
| B3 | Commande possible **sans aucune solution de livraison** (hors zone) | `app/cart/page.jsx:722` (`canOrder`) |
| B4 | `orders.delivery_status` jamais écrit | 17/17 `null`, jamais lu |
| B5 | Aucune automatisation livraison | 2 missions `created` figées ; 7 gains `pending` ; GPS jamais purgé |
| B6 | Preuves jamais collectées | `delivery_proofs` = 0 |
| B7 | Transporteur externe non opérationnel mais sélectionnable | `partners/index.ts` = manuel seul ; 0 expédition |
| B8 | Mobile : pas de **code de livraison** acheteur, pas de signalement d'incident | `src/api/delivery.ts` |

---

## 3. ÉTAPE 1 — ANALYSE DE PRÉPARATION (terminée)

### 3.1 Fichiers Web concernés

| Domaine | Fichiers |
|---|---|
| Choix client | `app/cart/page.jsx` (~1600 l.), `app/lib/orders/orderDeliveryService.ts`, `orderDeliveryValidation.ts`, `app/api/checkout/route.ts`, `app/lib/orders/checkoutService.ts` |
| Moteur d'options | `app/lib/delivery/deliveryOptionService.ts`, `deliveryOptions.ts`, `pricing.ts`, `constants.ts` |
| Missions | `app/lib/delivery/missionService.ts`, `stateMachine.ts`, `driverMissionService.ts`, `missionPermissions.ts` |
| Création d'expédition | `app/components/delivery/SellerShipmentsPanel.tsx`, `SellerTeamAssignment.tsx`, `app/api/delivery/missions/route.ts` |
| Équipe vendeur | `app/lib/delivery/sellerDriverService.ts`, `sellerDriverPolicy.ts`, `app/api/delivery/seller/drivers/route.ts` |
| Retrait | `app/lib/orders/orderPickupService.ts`, `app/api/orders/[orderId]/pickup/route.ts`, `SellerPickupCodePanel.tsx` |
| Facture / montants | `app/orders/[orderId]/page.jsx`, `app/my-orders/page.jsx`, `app/lib/orders/paymentPolicy.ts`, `codService.ts`, `app/lib/chat/invoiceService.ts` |
| Automatisation | `app/api/cron/maintenance/route.ts`, `app/lib/delivery/locationPolicy.ts` (`retentionDays`), `payoutService.ts` |
| Admin | `app/api/admin/orders/route.ts`, `app/lib/admin/adminOrderService.ts`, `app/components/delivery/Admin*Panel.tsx`, `app/admin/page.jsx` |
| Notifications | `app/lib/notifications/catalog.ts`, `integrations.ts`, `app/lib/delivery/notificationPolicy.ts`, `AdminNotificationRulesPanel` |

### 3.2 Fichiers Mobile concernés

| Domaine | Fichiers |
|---|---|
| Choix client | `src/app/(tabs)/cart.tsx`, `src/api/orders.ts` (`fetchDeliveryOptions`, `createCheckout`) |
| Commandes / retrait | `src/app/(tabs)/orders.tsx`, `src/app/orders/[orderId].tsx` |
| Suivi | `src/app/missions.tsx`, `src/app/missions/[missionId].tsx`, `src/api/delivery.ts` |
| Espace livreur | `src/app/driver.tsx`, `src/app/driver/missions/[missionId].tsx`, `src/api/driver.ts` |
| Vendeur | `src/app/seller.tsx`, `src/components/seller/SellerShipmentsPanel.tsx`, `SellerDeliverySettingsPanel.tsx`, `src/api/sellerDelivery.ts` |

### 3.3 Migrations SQL envisagées (aucune créée à ce stade)

| Migration | Contenu | Nécessité |
|---|---|---|
| 105 | Contraintes `order_deliveries` après simplification (mode autorisé, cohérence `price_kind`/`status`) | **seulement si** le modèle de données change |
| 106 | Index / vue d'identification des **commandes incomplètes** (admin) | probable |
| 107 | Suppression de `orders.delivery_status` (colonne morte) | à valider |

---

## 4. PLAN D'EXÉCUTION (une étape = un arrêt + un rapport)

| Étape | Objet | Périmètre | SQL |
|---|---|---|---|
| **E2** | Simplifier le **choix client** : `Livraison` / `Retrait` / `Devis` ; la zone devient un sous-choix de Livraison ; le devis n'est plus un mode d'expédition (corrige **B1**) | Web + Mobile (panier) | non |
| **E3** | **Bloquer** une commande sans solution de livraison (**B3**), côté écran **et** serveur | Web + Mobile | non |
| **E4** | **Une seule vérité du mode** (**B2**) : l'expédition reprend le mode choisi par le client ; tout écart est tracé + notifié | Web + Mobile (vendeur) | peut-être |
| **E5** | **Création d'expédition harmonisée** : Réseau IBXpress / Mon équipe / **Livrer moi-même** / Transporteur externe **désactivé** | Web + Mobile | non |
| **E6** | **Retrait chez le vendeur** : vérifier bout en bout, statut final clair, aucune mission créée | Web + Mobile | non |
| **E7** | **Facture par commande** : produits, remises, livraison payée, reste à payer, total payé IBXpress, mode, vendeur | Web + Mobile | non |
| **E8** | **Commandes incomplètes** : vue admin + suppression manuelle sûre (sans orphelins) | Web | oui (106) |
| **E9** | **Automatisation** via le cron existant : missions `created` anciennes, gains `pending` après délai, purge GPS (90 j), codes expirés | Web | non |
| **E10** | **Notifications livraison** : compléter les moments manquants, éviter les doublons | Web + Mobile | non |
| **E11** | **Admin : réglages de notifications** par catégorie × canal (push / email / in-app) | Web | non |
| **E12** | **Nettoyage** : `orders.delivery_status`, mode `contact_seller` inutilisé, champs tarifaires hors modèle, relais inactif | Web (+ SQL) | oui (107) |

**Ordre imposé** : E2 → E3 → E4 → E5 → E6 (correctifs bloquants d'abord),
puis E7 → E8 → E9 → E10 → E11 → E12.

---

## 5. POINTS À TRANCHER AVEC LE PROPRIÉTAIRE (avant l'étape concernée)

| Étape | Question | Proposition par défaut |
|---|---|---|
| E2 | Le **devis** doit-il créer une commande (prix de livraison en attente) ou seulement une conversation ? | garder la commande, livraison « en attente de prix » |
| E3 | Hors zone : refuser ou autoriser un **devis obligatoire** ? | devis obligatoire, jamais une commande sans livraison |
| E4 | Le vendeur peut-il changer le mode après paiement ? | oui, **avec trace + notification client** |
| E5 | « Livrer moi-même » = mission `seller_driver` sans membre d'équipe ? | oui, opérée par le vendeur avec les mêmes codes |
| E9 | Délai avant expiration d'une mission `created` | 24 h, puis retour au pool |
| E9 | Durée de conservation GPS | 90 jours (`config`), exception si litige/retour ouvert |
| E12 | Supprimer `orders.delivery_status` ? | oui, après vérification qu'aucun écran ne la lit |

---

## 6. JOURNAL D'AVANCEMENT

| Étape | État | Commit | OTA | Notes |
|---|---|---|---|---|
| Audit | ✅ terminé | — | — | rapport complet fourni |
| E1 Analyse | ✅ terminé | — | — | plan ci-dessus |
| E2 Choix client | ✅ terminé (Web + Mobile) — **non commité, non poussé** | | | Devis = conversation, zone = sous-choix de Livraison, blocage si aucun tarif applicable |
| E3 Commande sans solution | ✅ terminé (Web + Mobile) — **non commité, non poussé** | | | Refus serveur avant toute écriture + blocage écran |
| E4 Une vérité du mode | ✅ terminé (Web + Mobile) — **non commité, non poussé** | | | Mode payé = référence ; écart = motif + journal + notification |
| E13 Code de livraison (mobile) | ✅ terminé — **non commité, non poussé** | | | Carte code acheteur + signalement d'incident sur mobile |
| E5 Création d'expédition | ✅ terminé (Web + Mobile) — **non commité, non poussé** | | | 4 options, « moi-même » sans faux membre, transporteur externe refusé |
| E6 Retrait vendeur | ⏸ | | | |
| E7 Facture par commande | ⏸ | | | |
| E8 Commandes incomplètes | ⏸ | | | |
| E9 Automatisation | ⏸ | | | |
| E10 Notifications | ⏸ | | | |
| E11 Admin notifications | ⏸ | | | |
| E12 Nettoyage | ⏸ | | | |

**Rappel** : aucun push GitHub, aucune OTA, tant que le propriétaire ne l'a pas demandé.

---

## 7. JOURNAL DÉTAILLÉ — E2 (choix client simplifié)

### Fichiers modifiés (non commités)

**Web**
| Fichier | Modification |
|---|---|
| `app/lib/delivery/deliveryOptionService.ts` | plus d'option `contact_seller` ni de relais proposés ; nouveau `hasApplicableTariff` (tarif **ferme** uniquement) |
| `app/lib/orders/orderDeliveryValidation.ts` | `contact_seller` refusé (`QUOTE_ONLY_MODES`), message explicite |
| `app/lib/orders/orderDeliveryService.ts` | refus `409` en défense en profondeur + import |
| `app/cart/page.jsx` | 2 méthodes (Livraison / Retrait) + bouton **Devis** ; zone = sous-choix ; blocage si aucune solution ; libellés « tarif applicable » / « estimation indicative » |
| `tests/delivery/clientChoice.test.ts` | **nouveau** — 6 tests (devis refusé, zone/retrait acceptés, doublon vendeur) |

**Mobile**
| Fichier | Modification |
|---|---|
| `src/api/orders.ts` | `hasApplicableTariff`, `zoneId`, `zoneName` dans les types |
| `src/app/(tabs)/cart.tsx` | même logique que le web (2 méthodes + devis, zone en sous-choix, blocage, styles `noTariffBox` / `quoteButton`) |

### Décisions appliquées
1. **Devis = conversation** : aucune ligne `order_deliveries` avec `contact_seller` ; aucune commande créée par une demande de renseignement.
2. **Hors zone / aucun tarif** : « Aucun tarif applicable pour votre adresse » + bouton devis ; **paiement bloqué** (aucune commande sans livraison définie).
3. **Estimation ≠ tarif** : `hasApplicableTariff` exige `priceKind === "fixed"` ; une estimation au kilomètre reste affichée à part et n'autorise pas le paiement.
4. **Zone = sous-choix** : une seule ligne « Livraison » ; sélection de zone obligatoire quand le vendeur en a ; le prix d'une **autre** zone n'est jamais affiché.

### Vérifications réelles (API `listDeliveryOptions`, service role, lecture seule)
```
Seller A (liman ibrahim) → tarif applicable = true | devis requis = false | 2 options
   zone / ibxpress_driver / fixed / 2000 XOF
   pickup / seller_pickup / fixed / 0 XOF
Seller B (William's shop) → tarif applicable = true | 2 options
   delivery / seller_driver / fixed / 2500 XOF
   pickup / seller_pickup / fixed / 0 XOF
Paris (hors zone)  → sert=false | tarif applicable=false | options = aucune | « Ce vendeur ne livre pas vers FR. »
Kara (TG, autre ville) → sert=true | tarif applicable=true | zone 2000 + pickup
```
− Plus aucune option `quote` ni `relay` n'est proposée.
− Hors zone : le chemin mène bien au devis, pas au paiement.

### Tests
`tests/delivery` **319/319** · `typecheck` 0 · `check:refs` 0 · `next build` **compiled successfully** · mobile `tsc` 0 · `expo lint` 0.

### Points signalés (hors périmètre E2, à traiter plus tard)
1. **Zones « nationales » trop larges** : un vendeur dont les zones sont des localités (Lomé - Afagnan…) propose la moins chère pour une autre ville du même pays (Kara). Le client choisit explicitement, mais le prix peut être sous-évalué → **E3/E4** (règle de rattachement ville/zone).
2. **Devis legacy** (`order_deliveries.status = quote_requested`, `orderDeliveryQuoteAction`, panneaux vendeur) : encore lisible/affichable pour les anciennes commandes ; à décider en **E4** (migration douce ou conservation en lecture seule).
3. **Relais (`pickup_point`)** : masqué côté client mais le mode reste activable côté vendeur → **E12**.

---

## 8. JOURNAL DÉTAILLÉ — E3 (aucune commande sans solution de réception)

### Cause corrigée (B3)
Un vendeur **hors zone** (ou sans tarif) n'avait **aucune option**. `applyDeliverySelections` ne traitait que les vendeurs présents dans `selections` : le vendeur sans option était **silencieusement ignoré**, et la commande partait **sans livraison ni frais**. Le client pouvait aussi payer alors que le **calcul des options avait échoué** (aucune méthode affichée).

### Fichiers modifiés (non commités)
**Web**
| Fichier | Modification |
|---|---|
| `app/lib/orders/orderDeliveryValidation.ts` | `findReceptionChoiceGaps()` + `describeReceptionGap()` (fonctions PURES) |
| `app/lib/orders/checkoutService.ts` | **garde avant toute écriture** : vendeur du panier sans choix → `409` (+ `missingSellerIds`) ; choix sans vendeur → `400` |
| `app/lib/orders/orderDeliveryService.ts` | refuse une option **non `fixed`** (`estimated` / `quote`) → `409` : une estimation ne se facture pas |
| `app/cart/page.jsx` | `canOrder` exige un calcul de livraison abouti ; `placeOrder` bloqué avec message explicite (notice / zone / choix) ; notice d'échec reformulée |
| `tests/delivery/receptionChoice.test.ts` | **nouveau** — 5 tests |

**Mobile**
| Fichier | Modification |
|---|---|
| `src/app/(tabs)/cart.tsx` | `checkoutBlocked` = **source unique** (bouton + style) ; `placeOrder` refuse si bloqué ; notice d'échec reformulée |

### Ordre du contrôle (preuve par construction)
Dans `createCheckout` : adresse (lecture) → articles (lecture) → **garde E3 (ligne ~174)** → … → **création du groupe de paiement (ligne ~250)**. Aucun groupe, aucune commande, aucun débit ne peut exister si un vendeur n'a pas de solution.

### Cas couverts
| Cas | Résultat |
|---|---|
| Vendeur hors zone + aucun choix | `409` « Choisissez comment recevoir… demandez un devis » |
| Panier multi-vendeurs, un seul choisi | `409` avec la liste des vendeurs manquants |
| Choix d'un vendeur absent du panier | `400` « rechargez votre panier » |
| Tarif `estimated` ou `quote` forcé par API | `409` « le prix n'est pas un tarif applicable » |
| Calcul des options en échec (réseau) | Paiement bloqué à l'écran + notice ; serveur refuse de toute façon |
| Retrait seul | ✅ accepté (gratuit, aucune mission) |

### Tests
`tests/delivery` **324/324** (5 nouveaux) · `typecheck` 0 · `check:refs` 0 · `next build` **compiled successfully** · mobile `tsc` 0 · `expo lint` 0.
*Test live non exécuté volontairement* : il aurait fallu créer des commandes réelles ; l'ordre du garde (avant écriture) et les tests purs suffisent.

### Reste à faire (plan)
**E8** — vue d'administration des **commandes anciennes incomplètes** (examen + suppression manuelle sûre) : non commencée, comme prévu.

---

## 9. JOURNAL DÉTAILLÉ — E4 (une seule vérité du mode)

### Cause corrigée (B2)
Le mode de la mission était choisi **librement** par le vendeur, indépendamment du mode **payé** au panier (`order_deliveries.mode`). Mesure réelle avant correction : **1 écart avéré** (`d1ae20ac` : client `seller_driver` → mission `ibxpress_driver`, livrée) et **10 missions sur 12 sans aucun choix client**. Côté mobile, le choix du client était purement et simplement ignoré (`defaultMode` du vendeur). Côté web, le commentaire affirmait que `selectOrder` reprenait le mode du client — **ce n'était pas le cas**.

### Fichiers modifiés (non commités)
**Web**
| Fichier | Modification |
|---|---|
| `app/lib/delivery/modeConsistency.ts` | **nouveau module PUR** : `checkModeConsistency`, `describeMissingModeReason`, `modeLabel` |
| `app/lib/delivery/constants.ts` | `DELIVERY_EVENT_TYPES.MODE_OVERRIDDEN` + `MIN_MODE_OVERRIDE_REASON = 10` |
| `app/lib/delivery/validation.ts` | `MissionCreateValue.modeOverrideReason` (300 car. max) |
| `app/lib/delivery/missionService.ts` | lecture de `order_deliveries` ; **refus 409** d'un écart sans motif ; événement `MODE_OVERRIDDEN` ; **annonce au client** (message système + notification) |
| `app/components/delivery/SellerShipmentsPanel.tsx` | formulaire prérempli avec le mode payé ; sélecteur toujours possible ; **motif obligatoire** en cas d'écart ; retrait → **aucune expédition** |
| `tests/delivery/modeConsistency.test.ts` | **nouveau** — 7 tests |

**Mobile**
| Fichier | Modification |
|---|---|
| `src/features/delivery/missionLabels.ts` | `MISSION_MODE_CHOICES`, `MODE_OVERRIDE_MIN_REASON`, `hasModeDivergence`, `isOverrideReasonValid` (miroir serveur) |
| `src/api/sellerDelivery.ts` | `ShippableOrderView` : `deliveryMode/deliveryAmount/deliveryCurrency` ; `CreateMissionInput.modeOverrideReason` |
| `src/components/seller/SellerShipmentsPanel.tsx` | mode **par commande** (choix du client), puces de mode, motif obligatoire, retrait sans expédition, styles dédiés |

### Règle finale
```
mode payé (order_deliveries.mode)  ── référence
   ├─ mission identique ........................ ✅ création normale
   ├─ commande sans choix (legacy) ............. ✅ création (rien à comparer)
   ├─ écart AVEC motif (≥ 10 car.) ............. ✅ création + MODE_OVERRIDDEN + message client + notification
   ├─ écart SANS motif ......................... ⛔ 409 (serveur) + bouton désactivé (écran)
   └─ client a choisi « retrait » ............... ⛔ aucune expédition (note explicite)
```
Convention documentée : `orders.delivery_method` = **engagement commercial** (ce que le client a payé) ; `delivery_orders.mode` = **exécution**, qui peut différer mais uniquement de façon tracée.

### Vérification sur données réelles (lecture seule)
```
ECART d1ae20ac client= seller_driver | mission= ibxpress_driver | statut= delivered
missions totales : 12 | sans choix client : 10 | écarts de mode : 1
missions encore en 'created' : 2
```

### Tests
`tests/delivery` **331/331** (7 nouveaux) · `typecheck` 0 · `check:refs` 0 · `next build` **compiled successfully** · mobile `tsc` 0 · `expo lint` 0.

### Points signalés
1. Les **10 missions legacy sans choix client** restent non contraintes (aucune référence possible) → à traiter en **E8/E12** (audit de données).
2. `delivery_events.event_type` est un `TEXT` sans contrainte → **aucune migration** pour `MODE_OVERRIDDEN`.
3. L'annonce au client dépend de l'existence d'un **fil ouvert** acheteur ↔ vendeur ; sans fil, la trace reste le journal + la fiche mission (comportement assumé, journalisé).

---

## 10. JOURNAL DÉTAILLÉ — E13 (code de livraison acheteur + incidents sur mobile)

### Vérification du Web (aucune correction nécessaire)
| Point | Constat |
|---|---|
| Génération / affichage | `GET /api/delivery/missions/{id}/delivery-code` **crée** le code s'il n'existe pas, le renvoie masqué s'il est consommé |
| Autorisation | **acheteur ou admin uniquement** (`403` pour vendeur/livreur/autre) |
| Fenêtre d'affichage | `isDeliveryCodeAvailableStatus` : `picked_up`, `in_transit`, `driver_arrived_delivery`, `delivery_verification`, `delivered` |
| Panneau web | `BuyerDeliveryCodePanel` (mêmes statuts, réémission possible, code masqué après usage) |
| Incidents web | `MissionIssuePanel` + `GET/POST /api/delivery/missions/{id}/cases` (incidents, litiges, retours) |
| Données réelles | `delivery_codes` : **18 codes** (9 livraison + 9 collecte), **tous consommés** → le flux acheteur a bien servi (côté web) |

⇒ **Le serveur et le Web étaient complets** : le manque était **uniquement l'interface mobile**.

### Fichiers modifiés (non commités)
**Mobile**
| Fichier | Modification |
|---|---|
| `src/api/delivery.ts` | `DELIVERY_CODE_STATUSES`, `isDeliveryCodeAvailable`, `fetchDeliveryCode`, `reissueDeliveryCode` ; types + `fetchMissionCases`, `openMissionCase` (incident / litige) |
| `src/components/delivery/DeliveryCodeCard.tsx` | **nouveau** : carte « Votre code de livraison » (même logique que le web : masquée hors statuts, masquée pour les non-acheteurs sur `403`, code consommé affiché en `••••••`, échéance, tentatives restantes, régénération) |
| `src/components/delivery/MissionIssuePanel.tsx` | **nouveau** : incident (8 types) / litige (7 catégories), description obligatoire, liste des dossiers existants |
| `src/app/missions/[missionId].tsx` | carte code **en haut** (juste après l'état) + panneau incident avant « Annuler » |

**Web**
| Fichier | Modification |
|---|---|
| `tests/delivery/deliveryCodeStatus.test.ts` | **nouveau** — 3 tests : le contrat de statuts que le mobile reproduit |

### Logique finale côté Mobile
```
mission.status ∈ {picked_up, in_transit, driver_arrived_delivery,
                  delivery_verification, delivered}
   └─ GET delivery-code
        ├─ 200 → affiche le code (ou •••••• si déjà utilisé)
        │        + « valable jusqu'à … · n tentative(s) » + « Générer un nouveau code »
        ├─ 403 → l'utilisateur n'est pas l'acheteur : carte MASQUÉE (aucun message)
        └─ 409 → colis pas encore pris en charge : carte masquée
```
Aucune règle serveur n'est dupliquée : statuts, génération, expiration, tentatives et autorisation restent décidés par l'API.

### Logique de signalement d'incident (mobile)
- Deux modes : **Incident** (colis endommagé, perdu, livraison impossible, adresse, client absent, vendeur indisponible, paiement, autre) et **Litige** (non reçu, non conforme, endommagé, retard, montant, comportement livreur, autre).
- Description **≥ 10 caractères** exigée pour un incident, objet **≥ 5 caractères** pour un litige (mêmes seuils que le web).
- Les dossiers existants (incidents, litiges, retours) sont listés avec leur statut et le responsable désigné.
- Aucune responsabilité n'est décidée dans l'application : le support IBXpress tranche.

### Tests
`tests/delivery` **334/334** (3 nouveaux) · `typecheck` 0 · `check:refs` 0 · `next build` **compiled successfully** · mobile `tsc` 0 · `expo lint` 0.

### Incohérences découvertes
1. **Mobile** : avant E13, un acheteur ne pouvait **pas** clôturer une livraison depuis son téléphone (le livreur exige le code du client) → **blocage réel**, désormais levé.
2. Le mobile n'avait **aucun** signalement d'incident alors que le serveur l'autorisait déjà → parité rétablie.
3. Deux règles de statut devaient rester alignées (serveur ↔ mobile) : un **test web** fige désormais le contrat pour éviter toute dérive.

### Migrations SQL
**Aucune.** Toutes les routes et tables nécessaires existaient déjà (`delivery_codes`, `delivery_incidents`, `delivery_disputes`, `delivery_returns`).

---

## 11. JOURNAL DÉTAILLÉ — E5 (création d'expédition simplifiée)

### Les quatre options finales (Web ET Mobile)
| Option | Mode enregistré | Effet |
|---|---|---|
| **Réseau de livreurs IBXpress** | `ibxpress_driver` | mission proposée aux livreurs **éligibles** (règles existantes inchangées) |
| **Mon équipe** | `seller_driver` | le vendeur assigne un membre de son équipe, puis exécute les étapes pour lui |
| **Je livre moi-même** | `seller_driver` + `seller_self_delivery = true` | le vendeur est l'exécutant, **aucun membre d'équipe créé** |
| **Transporteur externe** | — | **visible mais DÉSACTIVÉ** : « Indisponible pour le moment », refus serveur 409 |

### Représentation technique de « Je livre moi-même »
```
delivery_orders
  mode                 = 'seller_driver'
  seller_driver_id     = NULL              ← aucun faux membre
  seller_self_delivery = TRUE              ← marqueur explicite (migration 104)
  CHECK (NOT seller_self_delivery OR (mode = 'seller_driver' AND seller_driver_id IS NULL))
```
- Le trigger existant `trg_delivery_orders_seller_driver` accepte déjà `NULL` : rien à modifier.
- Un **seul** exécutant possible : assigner un membre à une mission « self » est refusé (409).
- Exécution par le vendeur : mêmes étapes, **mêmes codes obligatoires** (collecte + livraison),
  `operatedBy: "seller_self"` dans le journal.
- Événement dédié `SELLER_SELF_ASSIGNED` à la création (audit : « qui a conduit le colis ? »).

### Fichiers modifiés
**Web**
| Fichier | Modification |
|---|---|
| `prisma/sql/104_seller_self_delivery.sql` | **nouveau** : colonne + CHECK + index + vérifications |
| `app/lib/delivery/shipmentOptions.ts` | **nouveau module PUR** : 4 options, libellés, disponibilité, mapping mode/self |
| `app/lib/delivery/constants.ts` | événement `SELLER_SELF_ASSIGNED` |
| `app/lib/delivery/types.ts` · `missionMappers.ts` | `sellerSelfDelivery` (lecture + écriture) |
| `app/lib/delivery/validation.ts` | `selfDelivery` accepté dans la demande |
| `app/lib/delivery/missionService.ts` | refus `external_carrier` (409) ; cohérence self/mode (400) ; insertion du marqueur ; événement ; **503 explicite si migration 104 absente** |
| `app/lib/delivery/sellerDriverService.ts` | exécution permise au vendeur lui-même ; refuse l'assignation d'équipe sur une mission « self » |
| `app/components/delivery/SellerShipmentsPanel.tsx` | sélecteur de mode → **4 cartes** ; « moi-même » ; transporteur externe désactivé |
| `app/components/delivery/SellerTeamAssignment.tsx` | « Vous livrez vous-même » + étapes (sans assignation) |
| `app/components/delivery/SellerDeliverySettings.tsx` | transporteur externe **non activable** |
| `tests/delivery/shipmentOptions.test.ts` | **nouveau** — 8 tests |

**Mobile**
| Fichier | Modification |
|---|---|
| `src/features/delivery/shipmentOptions.ts` | **nouveau** (miroir exact du web) |
| `src/api/delivery.ts` · `src/api/sellerDelivery.ts` | `sellerSelfDelivery`, `selfDelivery`, `assignMissionToTeamDriver`, `operateSellerMission` |
| `src/components/seller/SellerShipmentsPanel.tsx` | **4 options** (externe désactivé) + motif E4 conservé |
| `src/components/seller/SellerExecutionPanel.tsx` | **nouveau** : assigner un membre **ou** exécuter soi-même les étapes |
| `src/components/seller/SellerDeliverySettingsPanel.tsx` | transporteur externe désactivé |

### Vérifications demandées
| Vérification | Résultat |
|---|---|
| Expédition impossible pour un **retrait chez le vendeur** | ✅ écran bloqué + message ; serveur : aucune mission `seller_pickup` possible |
| « Livrer moi-même » **sans faux membre** | ✅ `seller_driver_id = NULL` + marqueur, contrainte en base |
| Réseau IBXpress : **éligibilité existante** | ✅ mode inchangé → `confirmMission` → `waiting_for_driver`, filtres niveau/zone/poids/valeur intacts |
| Transporteur externe **non sélectionnable** | ✅ désactivé à l'écran (2 endroits) + **409** au serveur |
| Compréhensible pour un vendeur non technique | ✅ 4 cartes en français, sous-titres explicites, plus aucun code interne |
| Anciennes options contradictoires | ✅ sélecteur de mode supprimé (web + mobile), mode externe neutralisé |

### Données réelles (lecture seule)
```
missions : 12 | par mode : { ibxpress_driver: 11, seller_driver: 1 }
seller_driver : 1 | avec membre assigné : 0        → récupérable via « Mon équipe »
colonne seller_self_delivery : ABSENTE → exécuter prisma/sql/104_seller_self_delivery.sql
```

### Tests
`tests/delivery` **342/342** (8 nouveaux) · `typecheck` 0 · `check:refs` 0 · `next build` **compiled successfully** · mobile `tsc` 0 · `expo lint` 0.

### Incohérences découvertes
1. Une mission `seller_driver` **sans membre assigné** existait en base : elle ne pouvait être ni opérée ni réassignée depuis le mobile (aucune interface). Corrigé : « Mon équipe » permet l'assignation, « Je livre moi-même » permet l'exécution directe.
2. Le mode `external_carrier` était **activable** côté vendeur alors qu'aucune exécution n'existe → désormais visible et **désactivé** partout (réglages + création).
3. Le transporteur externe restait dans la liste des modes proposés au panier par le vendeur : il ne produit plus aucune option sélectionnable.

### Migration SQL
**1 migration** : `prisma/sql/104_seller_self_delivery.sql` (colonne `seller_self_delivery` + contrainte + index, idempotente).
Tant qu'elle n'est pas exécutée : « Je livre moi-même » est **refusé avec un message explicite (503)**, et le reste du système fonctionne normalement.






| — | Rétention GPS : `config.location.retentionDays = 90` **déjà défini** → traitée par le cron, pas de SQL | non |

---

## E6 — Retrait chez le vendeur : bout en bout (web puis mobile)

**Statut** : ✅ terminé — **aucun commit, aucun push, aucune OTA**.

### Ce qui existait déjà (vérifié, non réécrit)
| Élément | Emplacement | État |
|---|---|---|
| Préparation + code de retrait (vendeur) | `orderPickupService.markReadyForPickup` · `seller-dashboard/page.jsx` · `SellerOrdersPanel.tsx` | ✅ |
| Confirmation par le client (code) | `orderPickupService.confirmOrderPickup` · `my-orders/page.jsx` · `(tabs)/orders.tsx` | ✅ |
| Aucune mission créée | `orderPickupService` (aucun appel à `missionService`) | ✅ par construction |
| Statut final `picked_up` | `orders.status` + libellés des deux plateformes | ✅ |

### Ce qui a été corrigé (5 trous réels)
| # | Trou | Correction |
|---|---|---|
| 1 | **Un vendeur pouvait expédier une commande en retrait** : E4 autorisait un écart de mode *avec motif*, donc une mission pouvait être créée pour un retrait | **Refus 409** dans `createMission` (`isPickupMode` → `describePickupOnlyOrder`) : un motif n'autorise pas à changer la nature de la réception |
| 2 | La file « à expédier » du vendeur incluait les commandes en retrait (`pending`/`confirmed`) | Filtre **serveur** dans `listSellerShippableOrders` (`orders.delivery_method` **et** `order_deliveries.mode`) |
| 3 | **Le client ne savait pas OÙ aller** : « présentez-vous chez le vendeur », sans adresse | `loadPickupInstructions()` + `pickup` exposé dans la liste des commandes (web **et** mobile) : boutique, point de retrait, consignes, téléphone cliquable |
| 4 | Chronologie fausse : une commande en retrait affichait « **Expédiée** » et une barre à **0 %** même « prête à retirer » | Deux chronologies : `DELIVERY_STEPS` / `PICKUP_STEPS` (`pending → confirmed → ready_for_pickup → picked_up`) |
| 5 | Le code de retrait était **irrécupérable** si le vendeur fermait la fenêtre (aucune réémission tant qu'il est valide) | `markReadyForPickup` **déchiffre** le code existant (aucune nouvelle émission, le client garde le même) + bouton « **Revoir le code** » (web + mobile) |
| 6 | Filtres : `ready_for_pickup` / `picked_up` n'apparaissaient dans **aucun** filtre | Web : filtre « **À retirer** », « Livrées » inclut `picked_up` · Mobile : idem |

### Fichiers modifiés
**Web** — `app/lib/delivery/missionService.ts` · `modeConsistency.ts` (nouvelles fonctions pures) · `app/lib/delivery/sellerOrderService.ts` · `app/lib/orders/pickupInstructions.ts` (**nouveau, pur**) · `orderPickupService.ts` · `orderService.ts` · `orderMappers.ts` · `app/my-orders/page.jsx` · `app/seller-dashboard/page.jsx` · `tests/delivery/pickupFlow.test.ts` (**nouveau, 6 tests**)

**Mobile** — `src/api/orders.ts` (type `pickup`) · `src/app/(tabs)/orders.tsx` (filtres + lieu de retrait) · `src/app/orders/[orderId].tsx` (carte retrait + confirmation du code) · `src/components/seller/SellerOrdersPanel.tsx` (« Revoir le code »)

### Logique finale
```
Client : « Retrait chez le vendeur » (aucun frais, aucune mission)
   └─ vendeur : « Prêt pour retrait » → code émis (haché, 2 h, 5 essais)
        └─ le vendeur peut RELIRE le code (jamais réémis tant qu'il est valide)
             └─ client se présente au lieu affiché (boutique + point de retrait + téléphone)
                  └─ saisit le code → commande `picked_up` (preuve de remise)
```
- `createMission` → **409** si le client a choisi le retrait (aucune exception, aucun motif ne le permet) ;
- files d'expédition vendeur : retrait **toujours exclu** (source serveur) ;
- statut final **`picked_up`** distinct de `delivered` : le suivi de livraison ne s'applique pas.

### Tests
`tests/delivery` **348/348** (6 nouveaux E6) · `typecheck` web **0** · `check:refs` **0** · `next build` **compiled successfully** · mobile `tsc` **0** · `expo lint` **0**.

### Migration SQL
**Aucune.** `seller_pickup_points` (migration 15) et `delivery_codes.order_id` (migration 58) existaient déjà ; `pickup` est une **lecture**, jamais une nouvelle colonne.

### Addendum E6 — deux trous supplémentaires trouvés **en vérifiant** les corrections
| # | Trou | Correction |
|---|---|---|
| 7 | **Défense en profondeur manquante** : le refus ne regardait que `order_deliveries.mode`. Une commande **ancienne** (pas de ligne de choix — mesuré : 10 missions sur 12) avec `orders.delivery_method = 'seller_pickup'` restait expédiable | `createMission` lit désormais aussi `orders.delivery_method` (refus 409, `source: orders.delivery_method`) |
| 8 | **La page de détail web `/orders/{id}` affichait une commande FICTIVE** (`MOCK_ORDERS` : prix, date, adresse et suivi codés en dur, quel que soit l'identifiant) | Réécrite sur `GET /api/orders/{id}` : vraie commande, vrais articles (photo/prix), vraie réception choisie, chronologie adaptée, **carte de retrait + confirmation du code**. Le détail web et le détail mobile affichent maintenant la même chose |
| 9 | Le bloc « où se présenter » n'était calculé que dans **la liste** des commandes | Extrait dans `attachPickupInstructions()` et appliqué **aussi** à `loadOrderBundle` (détail) — une seule implémentation |

Vérifications après addendum : `tests/delivery` **348/348** · `typecheck` **0** · `check:refs` **0** · `next build` **compiled successfully** · mobile `tsc` **0** · `expo lint` **0**.

**Restes connus, hors E6** (à traiter en E12) : `app/blog/page.jsx` contient encore des articles/catégories fictifs, et `app/seller-dashboard/page.jsx` garde une constante `MOCK_STATS = []` inutilisée.

---

## E7 — Récapitulatif par commande (facture lisible)

**Statut** : ✅ terminé — web puis mobile. **Aucun commit, aucun push, aucune OTA.**

### Ce qui manquait
Une commande s'affichait avec un **total global** et une ligne « Paiement : cod_pending »
(en anglais technique). Rien ne distinguait : prix des produits, remise, frais de
livraison **réglés en ligne**, frais **restant à payer à la réception**, ni le
montant **réellement payé** sur IBXpress. Sur la fiche web, la page était
accessoirement une commande **fictive** (`MOCK_ORDERS`, corrigée en E6).

### Calcul unique, côté serveur
`app/lib/orders/orderSummary.ts` (**module pur**, 10 tests) produit :

| Ligne | Source |
|---|---|
| Articles | somme des `order_items.total_price` |
| Remise | `orders.discount_amount` (+ code promo) |
| Livraison réglée en ligne | somme des `order_deliveries.amount` **fermes** (un devis accepté `quote_confirmed` compte, un devis non chiffré **jamais**) |
| Total commandé | articles − remise + livraison en ligne |
| Payé sur IBXpress | selon `payment_status` (`paid` → total ; `cod_*` → total − frais à encaisser ; `unpaid`/`written_off`/`refunded` → 0) |
| À régler à la réception | `cod_expected_amount` (repli `cod_amount`), jamais le prix du produit |
| Encaissé à la livraison | `cod_collected` uniquement |
| Mode de réception | libellés des `order_deliveries` |
| **Réconciliation** | `totalStored − totalComputed` ; un écart est **affiché**, jamais lissé |

`loadOrderBundle()` renvoie désormais `summary`, exposé par `GET /api/orders/{id}` :
**le web et le mobile affichent exactement le même calcul**.

### Vérification sur données réelles (lecture seule)
```
cf95fff5 | paid    | articles=90000 livr=3000 total=93000 stocké=93000 écart=0
ddd1cd97 | paid    | articles=5978  livr=2000 total=7978  stocké=7978  écart=0
8d29ca8a | unpaid  | articles=5978  livr=0    total=5978  stocké=7978  écart=2000
b14ce84f | cod_pending | articles=10000 livr=0 total=10000 stocké=10850 écart=850
```
Les deux écarts sont des commandes **antérieures** dont les frais de livraison ont été
ajoutés au total **sans ligne `order_deliveries`** (audit : 10 missions sur 12 sans
choix client). Le récapitulatif les **signale** au lieu de les masquer.

### Fichiers
**Web** — `app/lib/orders/orderSummary.ts` *(nouveau)* · `app/lib/orders/orderService.ts` (bundle + summary) · `app/api/orders/[orderId]/route.ts` · `app/orders/[orderId]/page.jsx` (carte « Récapitulatif » + écart) · `tests/orders/orderSummary.test.ts` *(nouveau, 10 tests)*

**Mobile** — `src/api/orders.ts` (`OrderSummaryView`, `fetchOrder` renvoie `summary`) · `src/app/orders/[orderId].tsx` (carte « Récapitulatif », styles dédiés)

### Tests
`tests/orders` **10/10** · total exécuté **539/539** · `typecheck` web **0** · `check:refs` **0** · `next build` **compiled successfully** · mobile `tsc` **0** · `expo lint` **0**.

### Migration SQL
**Aucune** : tout vient de colonnes existantes (`discount_amount`, `cod_expected_amount`,
`order_deliveries.amount`, `order_items.total_price`).


---

## E8 — Commandes anormales : file « à vérifier » + suppression contrôlée

**Statut** : ✅ terminé (web / administration). **Aucun commit, aucun push, aucune OTA.**

### Objectif
Les garde-fous E2/E3 empêchent désormais toute **nouvelle** commande sans réception
valide. Restaient les commandes **antérieures** déjà incohérentes. Elles ne sont pas
supprimées automatiquement : elles sont **listées**, expliquées, et supprimables
**manuellement** quand — et seulement quand — elles n'ont produit aucun effet.

### Diagnostic (module pur `app/lib/admin/orderHealth.ts`, 13 tests)
| Code | Signification | Gravité |
|---|---|---|
| `no_reception` | aucune ligne `order_deliveries` **et** aucun `delivery_method` | **bloquant** |
| `amount_mismatch` | total enregistré ≠ articles − remise + livraisons fermes | avertissement |
| `quote_never_priced` | frais de livraison sur devis jamais chiffrés | avertissement |
| `mission_missing` | livraison choisie, aucune expédition **après 48 h** | avertissement |
| `mission_stuck` | expédition créée mais jamais confirmée | avertissement |
| `stale_unpaid` | impayée depuis ≥ 7 jours | information |

### Suppression : refusée dès qu'une trace existe
`deleteOrderSafely()` **recalcule** le diagnostic côté serveur (un appel forgé ne passe pas) et refuse (409) si :
paiement encaissé (`paid`, `cod_collected`), frais à encaisser (`cod_pending`, `cod_incident`),
remboursement, débit du portefeuille rattaché, statut avancé (`shipped`, `in_delivery`, `delivered`,
`picked_up`, `ready_for_pickup`), **toute** mission rattachée (la base l'interdit aussi :
`delivery_orders.order_id` = `ON DELETE RESTRICT`).

Les lignes filles partent en **cascade** (`order_items`, `order_deliveries`, `delivery_codes`) ;
un contrôle **après suppression** vérifie qu'il ne reste aucun orphelin, et le journalise sinon.

### Mesure sur les données réelles (lecture seule)
```
analysées : 17 | à vérifier : 17
B14CE84F pending  cod_pending 10850 XOF  supprimable=false  no_reception,amount_mismatch
8D29CA8A pending  unpaid       7978 XOF  supprimable=true   no_reception,amount_mismatch
CF95FFF5 pending  paid        93000 XOF  supprimable=false  mission_missing
DDD1CD97 confirmed paid        7978 XOF  supprimable=false  mission_stuck
7B092035 delivered cod_collected 500 XOF supprimable=false  no_reception
… 12 autres commandes livrées/clôturées : verrouillées (argent ou mission)
```
**Aucune suppression n'a été exécutée** pendant l'audit : la file est en lecture seule.

### Fichiers
`app/lib/admin/orderHealth.ts` *(nouveau)* · `app/lib/admin/orderHealthService.ts` *(nouveau)* ·
`app/api/admin/orders/health/route.ts` *(nouveau)* · `app/api/admin/orders/[orderId]/route.ts` *(nouveau, DELETE)* ·
`app/components/admin/AdminOrderHealthPanel.jsx` *(nouveau)* · `app/admin/page.jsx` (section « Commandes à vérifier ») ·
`tests/admin/orderHealth.test.ts` *(nouveau, 13 tests)*

### Tests
`tests/admin` **13/13** · total exécuté **560/560** · `typecheck` **0** · `check:refs` **0** · `next build` **compiled successfully**.

### Migration SQL
**Aucune** : la base contient déjà les contraintes nécessaires (CASCADE / RESTRICT).


---

## E9 — Automatisation de l'exploitation (cron quotidien existant)

**Statut** : ✅ terminé. **Aucun commit, aucun push, aucune OTA.** Aucune écriture en base
n'a été exécutée : tout a été vérifié en **simulation**.

### Pourquoi ces nettoyages ? (réponse à la question posée)

| Tâche | Problème réel | Bénéfice |
|---|---|---|
| **Missions `created` > 72 h** | 2 missions mesurées, jamais confirmées : la commande ne bouge plus et bloque tout nouveau flux | la commande redevient expédiable, la mission est tracée (`MISSION_EXPIRED`) |
| **Rémunérations `pending` échues** | 7 gains restaient `pending` indéfiniment : le livreur ne voyait jamais son argent disponible | le livreur est payé à temps (après 24 h de sécurité, sans litige), sans intervention manuelle |
| **Positions GPS > 90 j** | 63 positions aujourd'hui (toutes récentes) ; le volume croît sans limite avec chaque mission | **vie privée** (minimisation), **coût** (stockage/quota Supabase), **performance** des lectures de suivi, et conservation des preuves **le temps utile** (90 j) |
| **Codes expirés non utilisés** | 18 codes en base, dont certains expirés depuis longtemps et inutilisables | table légère, aucune confusion possible ; un code **consommé** est conservé (preuve de remise) |

Principe commun : **on ne supprime que ce qui n'a plus d'usage**, et **jamais** une preuve
liée à un dossier ouvert (litige, incident, retour).

### Règles (module PUR `app/lib/ops/retentionPolicy.ts`, 6 tests)
| Élément | Décision |
|---|---|
| Mission `created` | annulée si ≥ **72 h** (le vendeur ne confirmera plus) |
| Gain `pending` | libéré si mission `delivered` **et** ≥ **24 h** après livraison **et** **0** dossier ouvert |
| Position GPS | supprimée si mission **terminale** **et** ≥ **90 j** **et** **0** dossier ouvert |
| Code | supprimé si **non consommé** **et** expiré depuis ≥ **7 j** ; un code consommé est **toujours** gardé |

### Intégration : un seul cron, tâches indépendantes
`/api/cron/maintenance` exécute désormais **stockage** (existant) **+ livraison** (nouveau).
Chaque tâche capture sa propre erreur : une table absente n'annule pas les autres nettoyages.

**DÉCISION DE SÉCURITÉ IMPORTANTE** : l'exploitation livraison reste en **simulation**
tant que `DELIVERY_AUTOMATION_MODE` ≠ `apply`. Elle annule des missions et libère de
l'argent : ce démarrage doit être un choix explicite du propriétaire.

### Vérification en simulation sur les données réelles
```
dryRun=true
missions_expirees | candidats=2 | traitable=2 | ok | ex=65c74144,f98e8201
gains_livres      | candidats=6 | traitable=6 | ok | ex=bc12962b,78ac2dae,33c45fcc
positions_gps     | candidats=0 | traitable=0 | ok
codes_expires     | candidats=0 | traitable=0 | ok
```
Rien n'a été modifié (`apply:false`), le rapport montre exactement ce que le cron ferait.

### Fichiers
`app/lib/ops/retentionPolicy.ts` *(nouveau, pur)* · `app/lib/ops/deliveryMaintenance.ts` *(nouveau, serveur)* ·
`app/api/cron/maintenance/route.ts` (2ᵉ famille de tâches + garde `DELIVERY_AUTOMATION_MODE`) ·
`tests/ops/retentionPolicy.test.ts` *(nouveau, 6 tests)*

### Tests
`tests/ops` **6/6** · total exécuté **566/566** · `typecheck` **0** · `check:refs` **0** · `next build` **compiled successfully**.

### Migration SQL
**Aucune** : `delivery_locations`, `delivery_payouts`, `delivery_codes`, `delivery_events`
et la fonction `delivery_release_driver_earning` existent déjà.

### Pour activer (une variable, quand tu le décides)
`DELIVERY_AUTOMATION_MODE=apply` dans Vercel → le cron quotidien (03:00) appliquera les
4 tâches. Sans cette variable : rapport de simulation chaque nuit, aucune modification.


---

## E10 — Notifications de livraison manquantes

**Statut** : ✅ terminé (serveur + moteur de notifications). **Aucun commit, aucun push, aucune OTA.**

### Le vrai problème trouvé
`notifyOrderStatus()` **existait mais n'était appelé nulle part** : l'acheteur n'était
donc jamais prévenu qu'une commande était acceptée, expédiée, livrée — il le découvrait
en ouvrant la cloche. Et le **retrait chez le vendeur** n'avait **aucun** événement
(`order.ready` parle d'expédition : faux pour un retrait), donc aucune notification
au moment où le client doit venir chercher son colis.

### Événements ajoutés
| Événement | Public | Déclencheur réel |
|---|---|---|
| `order.ready_for_pickup` | acheteur | vendeur marque la commande prête au retrait |
| `order.picked_up` | acheteur **+ vendeur** | code de retrait validé (remise prouvée) |
| `delivery.mission_accepted` | vendeur | un livreur accepte la mission |

`ORDER_STATUS_EVENTS` couvre désormais `ready_for_pickup` et `picked_up`, et
`notifyOrderProgress()` résout **l'acheteur (commande)** et **le vendeur (lignes de
commande)** : aucun identifiant ne vient du client.

### Garde-fous conservés
* l'auteur d'une action n'est jamais notifié ;
* ce sont les **publics déclarés au catalogue** qui décident qui reçoit (pas de
  diffusion à tous) ;
* tout échec d'envoi est journalisé et **ne bloque pas** l'action métier (retrait,
  acceptation de mission) ;
* niveau `transactional` : ces alertes ne peuvent pas être désactivées comme du marketing.

### Fichiers
`app/lib/notifications/catalog.ts` (3 événements) · `app/lib/notifications/render.ts` (3 textes) ·
`app/lib/notifications/integrations.ts` (`notifyOrderProgress`, `notifyMissionAccepted`, mapping statuts) ·
`app/lib/orders/orderPickupService.ts` (2 appels) · `app/lib/delivery/driverMissionService.ts` (1 appel) ·
`tests/notifications/deliveryEvents.test.ts` *(nouveau, 7 tests)*

### Tests
`tests/notifications` **7 nouveaux** · total exécuté **573/573** · `typecheck` **0** · `check:refs` **0** · `next build` **compiled successfully**.

### Migration SQL
**Aucune** : `notification_rules` reçoit ses lignes par défaut via le catalogue applicatif.


---

## E11 — Réglages de notifications par catégorie × canal (administration)

**Statut** : ✅ terminé. **Aucun commit, aucun push, aucune OTA.**
**1 migration à exécuter** : `prisma/sql/106_notification_category_settings.sql`.

### Ce qui manquait
Les préférences **personnelles** existaient (`notification_preferences`) et les règles
**par événement** aussi, mais l'administration ne pouvait pas décider, pour **tout le
monde**, qu'une catégorie n'envoie plus d'e-mail ou plus de push. Il fallait désactiver
les événements un par un — et rien n'empêchait de couper une alerte de **paiement**.

### Réglage GLOBAL, distinct des préférences personnelles
| Élément | Comportement |
|---|---|
| Table | `notification_category_settings` (1 ligne par catégorie, 3 canaux) |
| Écriture | **service role uniquement** après `requireAdmin` (aucune policy RLS) |
| Application | `applyCategoryGate()` dans `planNotifications` — **avant** les préférences utilisateur |
| Sens unique | l'administration **restreint** ; elle ne réactive jamais un canal coupé par un utilisateur |

### Garde-fous (testés, pas seulement affichés)
| Règle | Effet |
|---|---|
| `payment` et `security` **protégées** | cloche + push **toujours** actives, même si la base prétend le contraire |
| Tout couper interdit hors marketing | une catégorie non marketing doit garder ≥ 1 canal (400 explicite) |
| `category_disabled` | si tout est coupé, l'envoi est **tracé** (`skipped`), jamais silencieux |
| Migration absente | valeurs par défaut du code, `available:false`, encart dans l'interface |

### Écran
Section **Notifications** de `/admin` → premier panneau **« Notifications par catégorie »** :
12 lignes × 3 interrupteurs (Cloche / Push / E-mail), lignes `Paiements` et `Sécurité`
verrouillées (« obligatoire »), message de confirmation après chaque changement.

### Fichiers
`app/lib/notifications/categorySettings.ts` *(nouveau, pur)* ·
`app/lib/notifications/categoryService.ts` *(nouveau, serveur)* ·
`app/lib/notifications/dispatchPlan.ts` (filtre global) ·
`app/lib/notifications/service.ts` (chargement unique par événement) ·
`app/api/admin/notifications/categories/route.ts` *(nouveau : GET/PATCH)* ·
`app/components/admin/AdminNotificationCategoryPanel.jsx` *(nouveau)* ·
`app/admin/page.jsx` (panneau ajouté) ·
`prisma/sql/106_notification_category_settings.sql` *(nouveau)* ·
`tests/notifications/categorySettings.test.ts` *(nouveau, 8 tests)*

### Tests
`tests/notifications` **8 nouveaux** · total exécuté **581/581** · `typecheck` **0** ·
`check:refs` **0** · `next build` **compiled successfully**.

Cas couverts : protection paiement/sécurité (refus + application même forcée en base),
e-mail restant réglable, « tout couper » interdit hors marketing, filtre réel d'un canal,
catégorie inconnue, 12 catégories exposées, **et surtout : le moteur applique bien le
réglage (sinon le panneau serait décoratif)**.


---

## E12 — Nettoyage final

**Statut** : ✅ terminé. **Aucun commit, aucun push, aucune OTA.**
**1 migration à exécuter** : `prisma/sql/107_drop_orders_delivery_status.sql`.

### 1. Colonne morte `orders.delivery_status`
| Vérification | Résultat |
|---|---|
| Existe en base | oui (migration 58) |
| Remplie | **0 / 17 commandes** |
| Lue par le code | **aucune occurrence** (recherche sensible à la casse : seuls le nom d'enum et un commentaire ressortent) |
| Vérité réelle | `delivery_orders.status` (+ trigger `refresh_order_status`) |

→ **Migration 107** : suppression **conditionnelle** — la colonne n'est supprimée que si elle est **entièrement vide** ; sinon la migration affiche un avis et **ne touche à rien** (aucune donnée détruite sans compréhension). Idempotente.

### 2. `delivery_mode_enum.contact_seller` — conservée, expliquée
PostgreSQL ne sait pas retirer une valeur d'enum sans **recréer le type** (ce qui toucherait la contrainte de `order_deliveries`). Le code **ne l'écrit plus** (E2 : un devis n'est pas un mode d'expédition) ; elle sert seulement à relire d'anciennes lignes. **Aucune action, aucun risque** — c'est documenté dans la migration.

### 3. Données de démonstration : plus rien en dur dans le code
| Emplacement | État |
|---|---|
| `app/blog/page.jsx` / `app/blog/[slug]/page.jsx` | lus depuis `blog_posts` (6 articles en base) |
| `app/seller-dashboard/page.jsx` | `MOCK_STATS`, `MONTHLY_REVENUE`, `INITIAL_PRODUCTS`, `INITIAL_ORDERS` **supprimés** (étaient inutilisés) |
| `app/orders/[orderId]/page.jsx` | commande réelle (plus de `MOCK_ORDERS`) |
| Administration (utilisateurs, tableau de bord) | données réelles (fait en amont) |
| Recherche globale `MOCK_* =` | **0 résultat** sur web **et** mobile |

### 4. Vérifications
`typecheck` **0** · `check:refs` **0** · `next build` **compiled successfully** · tests **581/581**.

### Migration SQL
`prisma/sql/107_drop_orders_delivery_status.sql` (voir §1).


---

## E-ROUTE — Tracé d'itinéraire sur la carte

**Statut** : ✅ terminé (web + mobile). **Aucun commit, aucun push, aucune OTA** au moment de la rédaction.

### Cause réelle trouvée (mesurée, pas supposée)
Appel direct à Google avec la clé serveur :

```
POST https://routes.googleapis.com/directions/v2:computeRoutes  →  HTTP 403
{ "status": "PERMISSION_DENIED",
  "reason": "ACCESS_DENIED",
  "metadata": { "service": "routes.googleapis.com" } }
```

→ **Routes API non autorisée pour cette clé** : le serveur ne renvoyait **aucun**
itinéraire. Et côté **mobile**, le tracé de repli était **complètement ignoré**
(`MissionRouteView` n'exposait même pas `fallback`) : la carte affichait deux
points, sans aucun trait.

### Ce qui a été corrigé
| Point | Correction |
|---|---|
| Repli dépendant de `plan.legs` (souvent vide) | **`buildStraightLineRoute(origin, destination, leg)`** (module PUR, 5 tests) : le repli ne dépend plus que des deux coordonnées |
| Mobile sans tracé | `fallback` exposé dans `MissionRouteView` et **dessiné** (`Polyline`) |
| Repli indistinguable d'un vrai itinéraire | **pointillés** (mobile `lineDashPattern`, web `icons` + `strokeOpacity: 0`), libellé « **Tracé direct vers le client (itinéraire routier indisponible)** · estimation à vol d'oiseau » |
| Durée inventée pour un vol d'oiseau | `durationMinutes: null` — jamais de « X min » sur une estimation |
| Distance | haversine, arrondie (`distanceKm`) |

### Ce qui ne peut PAS être corrigé côté code
Un **vrai** itinéraire routier (rues, sens uniques, temps de trajet) exige que
Google autorise l'appel. Action côté Google Cloud (2 min) :
1. **APIs & Services → Library → « Routes API » → Enable** ;
2. **APIs & Services → Credentials →** la clé `GOOGLE_MAPS_API_KEY` → *API restrictions* →
   ajouter **Routes API** (et **Geocoding API** si les adresses sont géocodées) ;
3. vérifier que la facturation est active sur le projet (Routes API est payante, avec
   un quota gratuit mensuel).

Tant que ce n'est pas fait : la carte affiche le **tracé direct en pointillés**, ce
qui donne au livreur une direction exploitable au lieu de rien.

### Fichiers
`app/lib/delivery/maps/fallbackRoute.ts` *(nouveau, pur)* ·
`app/api/delivery/missions/[missionId]/route/route.ts` (repli robuste) ·
`app/components/delivery/MissionMapPanel.tsx` (tracé pointillé + libellé) ·
`src/api/delivery.ts` (type `MissionRouteFallback`) ·
`src/features/delivery/useMissionMap.ts` (repli utilisé) ·
`src/components/delivery/MissionMap.tsx` (pointillés) ·
`tests/delivery/fallbackRoute.test.ts` *(nouveau, 5 tests)*

### Tests
`tests/delivery` **+5** · `typecheck` web **0** · `check:refs` **0** · `next build` **compiled successfully** ·
mobile `tsc` **0** · `expo lint` **0**.

