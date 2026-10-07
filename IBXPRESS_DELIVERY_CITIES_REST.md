# IBXpress – Delivery cities : état des lieux et RESTE À FAIRE

> Fichier de suivi du chantier « villes & localités de livraison ».
> Il décrit **ce qui est fait** et **ce qui reste**, pour reprendre le travail à tout moment.
> Dernière mise à jour : **29/09/2026** (villes d'Afrique livrées + sélecteur avec recherche).

---

## 1. Objectif du chantier

Le vendeur doit pouvoir, depuis **Param. livraison** (« Zones de couverture et tarifs ») :

1. **définir SA zone** (le pays et la ville où il se trouve) ;
2. **cocher les zones qu'il dessert** avec **son tarif** :

| Niveau | Ce que le vendeur voit | Nom enregistré | Pays de la ligne |
|---|---|---|---|
| **Local** | les zones du catalogue IBXpress de **son pays** | `<zone du vendeur> - <ville>` | son pays |
| **National** | les **régions** de son pays | `<zone du vendeur> - <région>` | son pays |
| **International** | les **pays** qu'il dessert (presque tous) | `<zone du vendeur> - <pays>` | le pays **desservi** |

Le **nom** vit dans `public.delivery_zones`, le **prix** dans `public.delivery_rates`
(`zone` = forfait par zone, `distance` = base + prix/km + /kg). Aucun montant n'est codé
dans l'application : le vendeur est la seule source du prix.

Un pays **sans ville au catalogue** ne peut recevoir **aucune** zone locale ou nationale :
c'est pourquoi le catalogue de villes est le prérequis de tout le reste.

---

## 2. Ce qui est FAIT

### 2.1 Catalogue pays — `prisma/sql/60_seller_coverage_zones.sql`

* **186 pays** insérés dans `delivery_countries` (`is_active = TRUE`,
  `supports_national/international = TRUE`) avec devise et ordre d'affichage.
* **Zone de base du vendeur** : `seller_delivery_settings.base_city_id` (FK `delivery_cities`)
  + `base_zone_code`.
* **Colonnes ORPHELINES supprimées** (l'interface ne les propose plus) :
  `default_rate_model` (« Modèle de tarification par défaut »),
  `requires_quote` (« Livraison sur devis par défaut »),
  `notes` (« Note interne »).
* **22 villes** amorcées (Bénin, Ghana, Côte d'Ivoire, Sénégal) — complétées en coordonnées par la 61.

### 2.2 Villes d'Afrique — `prisma/sql/61_delivery_cities_africa.sql`

* **499 villes**, **54 pays d'Afrique**, avec la méthode posée pour le Togo dans
  `13_delivery_catalog.sql` : `(country_code, name, region, zone_code, lat, lng)`.
* `region` = **1er niveau administratif réel** (wilaya, région, État, province, comté…).
* `zone_code` = convention IBXpress `<ISO2>-<REGION>` : `TG-MARITIME`, `NG-LAGOS`,
  `CD-HAUT-KATANGA`, `MA-CASABLANCA-SETTAT` (ASCII uniquement, sans accent).
* `lat`/`lng` = **position arrondie au centième de degré** (ordre du km) : elle sert au
  zonage, pas à la navigation.
* Les **22 villes de la 60** sont complétées en coordonnées (`UPDATE … FROM (VALUES …)`).
* `ON CONFLICT (country_code, name) DO UPDATE … COALESCE` : **aucune valeur déjà saisie
  n'est écrasée**, on ne complète que les champs vides.

### 2.3 Refonte de l'interface « Param. livraison »

* Nouvelle carte unique **« Zones de couverture et tarifs »**
  (`app/components/delivery/SellerCoverageEditor.tsx`) :
  1. **Ma zone** (pays + ville de référence + zone détectée) ;
  2. **Délais et conditions** (délais min/max, livraison offerte, devise) ;
  3. **Zones desservies et tarifs** (onglets Local / National / International,
     prix par zone, mode d'exécution, liste des zones enregistrées avec
     modification de tarif et suppression).
* Suppression des anciens blocs « Zones de couverture » (cases à cocher + pays) et
  « Délais et conditions » (modèle de tarif par défaut, devis par défaut, note interne).
* Les composants remplacés `DeliveryZonesEditor.tsx` et `DeliveryRatesEditor.tsx`
  sont **supprimés**.
* La couverture `supports_local/national/international` n'est plus cochée à la main :
  elle est **déduite** des zones réellement enregistrées.

### 2.4 Corrections serveur (nécessaires pour que tout cela fonctionne)

* `deliveryOptionService.ts` : les zones sont **filtrées par pays de destination**
  (une zone internationale porte le pays **desservi**) ; `servesDestination` tient compte
  des zones internationales ; correspondance ville ↔ nom de zone « Vendeur - Zone ».
* `app/api/sellers/[sellerId]/delivery/route.ts` : plus de `notes` ni `requiresQuote`
  publics → **la note interne ne fuit plus** sur la fiche produit.
* `app/api/delivery/settings/route.ts` : message explicite « exécutez la migration 60 »
  si les colonnes de zone de base manquent.
* `app/api/delivery/zones/route.ts` : **409** explicite sur une zone déjà enregistrée.

### 2.5 Paiement à la livraison : par le CHAT et la FACTURE (§7, §21)

Décision produit (après essai de la fusion « zone + remise » dans le panier, abandonnée
car trop lourde à expliquer au client) :

* le **panier ne propose plus** le paiement à la livraison : l'API
  `POST /api/checkout` le **refuse** (409) avec un message qui indique la marche à
  suivre. Le panier garde les prix de zone du vendeur (affichés seulement s'ils sont
  définis) et le récapitulatif « à payer maintenant » ;
* le **client demande** le paiement à la livraison **dans la messagerie**
  (suggestions : « Facture & paiement livraison », ou « Payer à la livraison » quand une
  facture existe déjà) ;
* le **vendeur l'accorde dans la facture** : la case « **Frais de livraison payés à la
  remise** » du composeur écrit `chat_invoices.payment_method = 'cash_on_delivery'`.
  Le montant encaissé à la remise est **exactement le champ « Livraison »** de la
  facture (`delivery_fee`) : le **produit** reste réglé sur IBXpress. Sans frais de
  livraison, la case est désactivée (et le serveur refuse : « rien à encaisser ») ;
* à la **confirmation** du vendeur, la commande réelle est créée (RPC `create_invoice_order`,
  inchangée) puis passée en **`cod_pending`** avec `orders.cod_expected_amount` = **frais
  de livraison** (migration 62) : le parcours d'encaissement déjà en place s'applique ;
* l'affichage suit partout : carte de facture (« Frais de livraison payés à la remise :
  X — les produits sont réglés sur IBXpress »), « Mes commandes » (« frais de livraison à
  régler au livreur : X »), livraisons (« Frais de livraison à encaisser — X », remise
  refusée sans déclaration), puis `cod_collected`.

Fichiers touchés : `app/cart/page.jsx` (retrait du COD), `app/lib/orders/checkoutService.ts`
(refus explicite), `app/lib/orders/codService.ts` (montant attendu = frais),
`app/lib/orders/orderMappers.ts` (`codExpectedAmount`), `app/lib/chat/suggestions.ts`,
`app/components/chat/InvoiceComposer.jsx` (case + responsive),
`app/components/chat/InvoiceCard.jsx`, `app/lib/chat/invoiceService.ts`,
`app/lib/chat/client.ts`, la route `…/invoices`, `app/my-orders/page.jsx`,
`app/components/delivery/DriverDeliveryControls.tsx`, `prisma/sql/62_delivery_fee_cod.sql`,
`README_CHAT.md`, `README_DELIVERY.md`.

### 2.6 Parité WEB → MOBILE (`C:\IBSpressMobile`)

Les mêmes règles ont été portées dans l'application Expo (mêmes API, aucun montant
calculé côté application) :

| Sujet | Fichiers mobiles touchés |
|---|---|
| Facture : case **« Frais de livraison payés à la remise »** (désactivée sans frais, `paymentMethod: cash_on_delivery`) | `src/components/chat/InvoiceComposer.tsx`, `src/api/chat.ts` |
| Carte de facture : bandeau « Frais de livraison payés à la remise : X — les produits sont réglés sur IBXpress », bouton vendeur **« Confirmer (produits payés, frais à la remise) »**, moyen pré-sélectionné depuis la facture | `src/components/chat/InvoiceCard.tsx` |
| Libellé du moyen de paiement | `src/api/chat.ts` (`Espèces à la livraison (frais de livraison)`) |
| **Panier** : plus de « paiement à la livraison » (note « frais de livraison » à la place), `paymentMethod` jamais `cash_on_delivery` | `src/app/(tabs)/cart.tsx` |
| **Mes commandes** : « Frais de livraison à régler au livreur : X — les produits sont déjà payés » / « encaissés » | `src/app/(tabs)/orders.tsx`, `src/api/orders.ts` (`paymentStatus`, `codExpectedAmount`) |
| **Livreur** : carte « Frais de livraison à encaisser », « J'ai encaissé les frais », « Le client n'a pas payé les frais » | `src/app/driver/missions/[missionId].tsx`, `src/api/driver.ts` |
| **Suggestions de chat** : « Facture & frais à la livraison », « Frais à la livraison », « OK frais à la livraison » | `src/features/chat/suggestions.ts` |
| **Vendeur** : carte **« Ma zone (ville de référence) »** (recherche + choix de la ville du catalogue → `baseCityId`/`baseZoneCode`), et type de réglages aligné (retrait de `defaultRateModel`, `requiresQuote`, `notes` qui n'existent plus côté serveur) | `src/components/seller/SellerDeliverySettingsPanel.tsx`, `src/api/sellerDelivery.ts` |

⚠️ **Correction importante** : `SellerDeliverySettingsView` ne typait pas
`baseCityId`/`baseZoneCode`. Comme `PUT /api/delivery/settings` remplace la ligne,
un enregistrement depuis le mobile **effaçait la zone de base** saisie sur le web.
Les deux champs sont désormais typés (donc renvoyés tels quels) et éditables.

Écarts assumés, à traiter plus tard côté mobile :
1. les cases de couverture (locale / nationale / internationale) restent affichées
   sur mobile, alors que le web les **déduit** des zones réellement enregistrées ;
2. le sélecteur **avec recherche** du web n'a pas d'équivalent mobile : le panier
   mobile utilise déjà des puces pays scrollables (adaptées au tactile) et le
   composeur de facture garde son `ScrollView` de produits ;
3. la refonte complète « zones + tarifs par niveau » (local / national /
   international du web) reste à porter : le mobile conserve ses onglets
   Zones / Tarifs existants.
### 2.7 Choix des pays / zones : sélecteur AVEC RECHERCHE

Symptôme corrigé : « pour sélectionner un pays ou autre, l'affichage n'est pas bien fait
et il n'y a pas de bouton de recherche » (liste de 186 pays dans un `<select>` natif).

* Nouveau composant `app/components/delivery/SearchSelect.tsx` :
  bouton → panneau avec **champ de recherche** (accents ignorés), **clavier**
  (↑ ↓ Entrée Échap), fermeture au clic extérieur, « Aucun résultat » honnête,
  et compteur « N sur M ».
* Utilisé pour **Pays de base**, **Ma ville** et le **pays de la candidature livreur**.
* Liste des **destinations à cocher** : **recherche + filtrage** (« N / M ») et boutons
  **« tout cocher / tout décocher »** sur les résultats affichés.
* Les listes **courtes** restent des `<select>` natifs, volontairement : modèle de tarif
  (2 choix), mode d'exécution (≤ 5), type de véhicule (8) — la recherche n'y apporte rien.
---

## 3. Chiffres du catalogue (contrôlés automatiquement)

| Indicateur | Valeur |
|---|---|
| Pays au catalogue (`delivery_countries`) | **186** |
| Villes d'Afrique (`delivery_cities`) | **499** |
| Pays africains couverts | **54 / 54** |
| Doublons internes `61_*.sql` | **0** |
| Collisions avec les villes déjà en base (13 + 60) | **0** |
| Villes de la 60 complétées en coordonnées | **22 / 22** |
| Villes du Togo (13 + 61) | **30** (9 + 21) |
| Contrôles code | `npm run typecheck` = 0 erreur, `npm test` = **414 / 414** |

Couverture par pays africain (nombre de villes — `code=nb`) :

```
DZ=12 AO=10 BJ=9  BW=8  BF=13 BI=8  CM=12 CV=6  CF=8  TD=10 KM=5  CG=8  CD=14 CI=9
DJ=6  EG=12 GQ=5  ER=6  SZ=6  ET=12 GA=9  GM=6  GH=8  GN=10 GW=6  KE=12 LS=8  LR=7
LY=7  MG=10 MW=8  ML=10 MR=8  MU=8  MA=15 MZ=12 NA=8  NE=9  NG=14 RW=9  ST=4  SN=9
SC=4  SL=7  SO=8  ZA=13 SS=8  SD=8  TZ=12 TG=21 TN=12 UG=11 ZM=10 ZW=9
```

---

## 4. À exécuter (dans cet ordre)

```sql
-- 1) catalogue pays + zone de base du vendeur + colonnes orphelines supprimées
prisma/sql/60_seller_coverage_zones.sql
-- 2) villes de référence des 54 pays d'Afrique
prisma/sql/61_delivery_cities_africa.sql
-- 3) paiement à la livraison : les FRAIS de livraison seulement
prisma/sql/62_delivery_fee_cod.sql
```

Contrôle après exécution (lecture seule — bloc déjà présent, commenté, dans la 61) :

```sql
SELECT c.country_code, c.name, count(v.id) AS villes
  FROM public.delivery_countries c
  LEFT JOIN public.delivery_cities v ON v.country_code = c.country_code
 WHERE c.country_code IN ('DZ','AO','BJ','BW','BF','BI','CM','CV','CF','TD','KM','CG',
   'CD','CI','DJ','EG','GQ','ER','SZ','ET','GA','GM','GH','GN','GW','KE','LS','LR','LY',
   'MG','MW','ML','MR','MU','MA','MZ','NA','NE','NG','RW','ST','SN','SC','SL','SO','ZA',
   'SS','SD','TZ','TG','TN','UG','ZM','ZW')
 GROUP BY c.country_code, c.name
 ORDER BY villes ASC, c.name ASC;
```

---

## 5. RESTE À FAIRE

### R1 — Villes des autres continents (migration 62)
Amériques, Asie, Europe, Océanie : environ **133 pays** → ~**1 200 villes**, mêmes règles
que la 61 (région de 1er niveau, `zone_code` `<ISO2>-<REGION>`, position au centième).

### R2 — Localités / quartiers, ville par ville
Exemple Togo : quartiers de Lomé (Agoè, Bè, Tokoin, Adidogomé, Kodjoviakopé,
Nyékonakoè, Amoutivé, Cassablanca, Kégué, Baguida, Avépozo, Zanguera, Légbassito,
Togblékopé, Kpogan, Djidjolé, Ablogamé, Katanga…), puis des autres villes.
**Volume** : plusieurs milliers d'entrées par pays → à faire **pays par pays**, jamais en
un bloc « inventé de mémoire ». `region` / `zone_code` permettent de les rattacher.

### R3 — Script d'import des localités (source ouverte)
`scripts/_import-delivery-cities.mts` : OSM/Overpass (`place=city|town|village|suburb|
neighbourhood`) ou GeoNames, avec `--country=TG --places=… --dry-run --limit=…` et
insertion `ON CONFLICT (country_code, name) DO NOTHING`.
*Constat de test* : Overpass répond depuis ce poste mais renvoie des **timeouts** selon sa
charge → importer **un pays à la fois**, hors heures de pointe.

### R4 — Affiner les positions
Aujourd'hui arrondies au centième de degré. À affiner ville par ville avant de facturer un
**tarif au kilomètre** depuis une ville du catalogue.

### R5 — Généraliser le sélecteur avec recherche
`SearchSelect` est appliqué au panneau vendeur (pays, ville, destinations) et à la
candidature livreur. Reste à l'utiliser partout où le même `<select>` natif apparaît :
choix du **pays de livraison au panier**, filtres boutique / administrations, etc.

### R7 — Paiement à la livraison : reste à faire
- **Vendeur** : afficher « à encaisser à la livraison » dans le tableau des commandes du
  tableau de bord. Les commandes y passent par `fetchSellerOrders`
  (`app/lib/orders/sellerStatsClient.js` + son endpoint) : propager `paymentStatus` avant
  d'afficher le badge (aucun statut simulé).
- **Suivi client** (`/deliveries`) : le montant à préparer est visible dans « Mes
  commandes » ; on peut l'ajouter aussi dans le panneau de code de livraison.
- **Facture** : nommer autrement l'état « payée » quand `payment_method = cash_on_delivery`
  (« Validée — à encaisser à la livraison ») dans la liste des factures du fil
  (`invoiceDisplayStatus`).
- **Tests** : couvrir la création d'une facture COD (champ écrit / refusé), la garde du
  checkout (409 COD) et le passage de la commande en `cod_pending` à la confirmation.

### R6 — Tests unitaires à compléter
`zoneMatchesCity()` (exportée, pure) et le filtrage par pays de destination de
`deliveryOptionService` méritent un test dédié (`tests/delivery/*.test.ts`).

---

## 6. Points de vigilance

1. **`zone_code` = ASCII, préfixé par le pays** (`CM-EXTREME-NORD`, jamais `CM-EXTRÊME-NORD`).
2. **Ne jamais écraser une valeur déjà saisie** : `COALESCE` dans chaque `DO UPDATE`
   (les positions de la 60 sont complétées, pas remplacées).
3. **Un pays sans ville** ne peut recevoir aucune zone locale ou nationale : c'est le
   prérequis R1/R2 avant d'ouvrir un nouveau pays.
4. Le Togo garde la convention **posée en 13** : 5 régions `TG-MARITIME`, `TG-PLATEAUX`,
   `TG-CENTRALE`, `TG-KARA`, `TG-SAVANES` (pas de code au niveau préfecture pour ce pays
   sans migration dédiée).
5. **Nom de zone unique par vendeur** (`UNIQUE (seller_id, name)`) → l'API répond **409**,
   l'interface l'affiche.
6. La **note interne** du vendeur a été supprimée : ne jamais la réintroduire dans une
   réponse publique.
7. `delivery_cities` est **lisible par tous**, écriture réservée aux administrateurs
   (RLS de la migration 13) : les ajouts passent par migration SQL ou par l'admin.

---

## 7. Journal

| Date | Étape |
|---|---|
| 29/09/2026 | Migration 60 : 186 pays, zone de base du vendeur, colonnes orphelines supprimées. |
| 29/09/2026 | Refonte « Zones de couverture et tarifs » (Ma zone → Délais → Zones/tarifs) + corrections serveur (filtrage par pays de destination, 409, note interne retirée du public). |
| 29/09/2026 | Migration 61 : **499 villes d'Afrique** (54 pays) + positions des 22 villes de la 60. |
| 29/09/2026 | Sélecteur avec recherche (`SearchSelect`) : pays/ville, pays de la candidature livreur, recherche + « tout cocher » sur les destinations. Création de ce fichier de suivi. |
| 29/09/2026 | **Paiement à la livraison fusionné avec la livraison par zone** : montant à préparer par vendeur et en total, prix affichés seulement si le vendeur les a définis, garde serveur (409) au checkout, `paymentStatus` exposé dans « Mes commandes », recherche dans le pays et la liste des zones du panier. |
| 29/09/2026 | **Paiement à la livraison simplifié** : retiré du panier (refus 409 côté checkout) et porté par la **facture du chat** (case « Payer à la livraison », montant = total de la facture) → commande en `cod_pending`, encaissement par le livreur à la remise. Suggestions de chat, carte de facture et `README_CHAT.md` mis à jour. |
| à venir | R1 (autres continents) · R2/R3 (localités) · R4 (positions) · R5/R7 (généralisation, badge vendeur) · R6 (tests). |

