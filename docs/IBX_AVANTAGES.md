# IBXpress · IBX Coins, affiliation et centre de coupons

Bilan local du 25 décembre 2026 · Web et Expo · [Travaux précédents sur Campaign Studio et l’affiliation](IBX_CAMPAIGN_STUDIO.md)

Les interfaces sont reliées aux routes du projet. Les parcours graphiques ci-dessous utilisent une session et des données fictives. Les essais de concurrence ont été exécutés dans PostgreSQL isolé. Aucune nouvelle règle financière n’a été activée sur la plateforme. Aucun envoi de notification commerciale, changement de production, commit, push, déploiement, publication OTA ou build payant.

## Parcours illustrés

![Trois cartes sous les services du profil avec données de démonstration](benefits/cartes.webp)

| Parcours | Captures locales avec données de démonstration |
|---|---|
| Client | [IBX Coins](benefits/coins.webp) · [Coupons](benefits/coupons.webp) · [Petit écran sombre](benefits/compact.webp) |
| Composants Expo dans React Native Web | [Rangée](benefits/mobile-profil.webp) · [Page des pièces](benefits/mobile-coins.webp) |
| Vendeur | [Créer un coupon](benefits/vendeur.webp) · [Préparer une participation](benefits/participation.webp) |
| Administration | [Mini-cartes du Studio](benefits/studio.webp) · [Simulation et contrôles](benefits/administration.webp) |
| Affiliation | [Espace affilié](campaigns/affiliation.webp) · [Administration](campaigns/affiliation-admin.webp) |

## 1. Existant et parcours client

**Promotions retrouvées.** Sur mobile, la création d’un code passait par le profil de boutique et son panneau Promotions, dans `SellerShopPanel` et `SellerPromosPanel`. Sur le web, il fallait ouvrir `/my-shop`, puis choisir le type coupon parmi les promotions. Le gestionnaire de boutique synchronisait aussi une liste locale via `app/lib/seller/shopClient.js`. Le nom générique de la rubrique et le choix du type à l’intérieur du formulaire rendaient la création peu visible. Le vendeur est identifié côté serveur à partir du compte. La création et la gestion passent toujours par `/api/seller/promos` et `seller_promos`. Les promotions flash et les lots gardent leur parcours. La liste locale ne réécrit plus les coupons gérés par le nouveau formulaire.

**Profil.** La grille des services conserve ses entrées. Les trois cartes de 94 × 88 se placent entre les services et les favoris, avec défilement horizontal. Le profil attend la configuration serveur pour respecter les désactivations. Il demande un décompte SQL des tickets disponibles, le statut d’adhésion et la possibilité de récolter. Il ne charge pas l’historique des pièces. La rangée ne génère aucun compteur de démonstration.

**Mouvement.** Pièce IBX en rotation, reflets et éclats, personnage au smartphone en lévitation avec une pièce, tickets inclinés et révélation par changement d’échelle. Après confirmation de la récolte, les pièces volent vers le solde. Le mobile emploie Reanimated, SVG et Expo Image. Le web emploie CSS et IntersectionObserver. La visibilité, le premier plan et la préférence de mouvement réduit contrôlent les boucles. Le rendu fixe reste disponible. Les cartes utilisent des visuels 3D précalculés légers, sans vidéo continue. La signature du Centre utilise IBX en orange `#F97316` et press en noir sur blanc.

**IBX Coins** dans `/coins` affiche le solde calculé sur les lots non expirés, le calendrier de sept jours UTC, la récolte, les conditions et les 100 derniers mouvements avec leur échéance. Les produits affichent prix, plafond, pièces nécessaires, estimation avec le solde réellement disponible et accès à la fiche. Les filtres couvrent les catégories, les remises et les petits prix. Le classement personnel privilégie les catégories retrouvées parmi les achats récents. En l’absence de financement approuvé, la récolte reste indisponible et aucun prix fictif n’est affiché. Seule la récolte quotidienne possède une mécanique de gain. Les missions supplémentaires restent des propositions administratives.

**Centre** dans `/coupons` propose les disponibilités, les coupons récoltés, les boutiques, IBXpress, les événements, les bénéficiaires ciblés, les utilisations et les expirations. Un ticket indique son émetteur, son code, sa valeur, le minimum, le périmètre, la fin, la limite et la compatibilité. Une récolte ajoute le ticket à la bibliothèque, sans garantir un quota au paiement. Utiliser transmet le code au panier. Les fiches et boutiques peuvent ouvrir une sélection filtrée. Les anciens codes restent privés par défaut. Un code privé peut être saisi directement, un code ciblé exige le bon compte. Les codes de live restent dans le parcours live. Le système actuel ne possède pas de coupon dédié aux frais de livraison.

**Affiliation** conserve `/affiliation`, `/api/affiliation`, les adhésions, conditions, liens, reçus, contrôles d’attribution, commissions et portefeuille en place. Présentation verte et dorée, catalogue de produits éligibles, tri, recherche, bibliothèque, historique, statistiques, copie et partage système. WhatsApp dépend de sa disponibilité dans le menu de partage. Jusqu’à 30 opportunités sont proposées à partir de 100 candidats classés par ventes, après contrôle du stock, des règles et de la boutique. La quote-part dépend du programme existant. Pour une commission totale de 10 % partagée à parts égales, la part affiliée représente 5 % et la plateforme conserve 5 %. Aucune surcharge vendeur ni modification des droits de retrait.

## 2. Vente, administration et création

- **Espace vendeur → Coupons et promotions** ou `/my-shop#promotions`. Accès depuis le tableau vendeur et depuis le produit enregistré. Un produit doit posséder un identifiant avant toute participation. Le vendeur sélectionne des articles, une catégorie ou la boutique. Les sélections de catégories sont figées en identifiants à la sauvegarde.
- Le formulaire permet le code automatique ou personnalisé, le libellé, la description, le pourcentage, le montant fixe, le plafond, le minimum, les limites par compte et globales, les dates, la visibilité, les bénéficiaires et le cumul. L’aperçu montre le budget lorsqu’il est calculable. Seuls les pourcentages vendeurs déjà pris en charge peuvent être publiés. Les montants fixes, plafonds monétaires de coupon, coupons plateforme et événementiels restent en brouillon.
- Les listes indiquent état, récoltes, utilisations, remises et ventes payées. Modification des offres libres, duplication, programmation et suspension. Après engagement, la règle d’un coupon est verrouillée. La suspension bloque les achats futurs. Un aperçu reprend les modèles de notification existants pour les offres publiques ou ciblées, sans destinataire ni envoi.
- La participation Coins est volontaire. Le vendeur fixe produits, taux, plafond, ventes, budget et dates. Le calcul serveur affiche prix, remise maximale, commission et net estimé au taux existant. L’enregistrement exprime le consentement du vendeur. Il ne crédite aucune pièce. Les ventes Coins restent indiquées en attente en l’absence de règlement.
- **Administration → Avantages et affiliation** conserve la gestion des affiliés. Les règles Coins sont modifiables en simulation, avec budget, valeur pour 1 000 pièces, semaine, expiration, missions proposées, plafonds, part de la plateforme et priorité. Le comparateur utilise le premier produit disponible d’une participation. Il compare un coupon fictif et une utilisation fictive de pièces. Les contrôles présentent participations, événements récents, réservations anciennes, soldes négatifs, doublons de code et utilisations rapprochées à examiner.
- **Campaign Studio → Mini-cartes du profil** règle visuel, titre, couleurs, rotation, flottement, révélation ou rendu fixe, destination parmi les trois pages, rang, visibilité et dates UTC. Aperçu mobile et restauration des modèles. Les références de médiathèque sont vérifiées côté serveur, y compris type et URL publique R2. Les originaux restent intacts. Les quatre nouveaux WebP sont livrés localement dans `public/benefits`. Aucun téléversement R2 supplémentaire dans ce lot.
- **IBX AI** ajoute l’outil en lecture seule `benefits.prepare`. Il prépare des sélections, textes et simulations à partir du catalogue et des hypothèses fournies, suggère des produits aux affiliés éligibles et prépare la rangée pour un gestionnaire autorisé. La publication, la modification et les décisions financières restent dans les écrans autorisés avec confirmation.

## 3. Serveur, droits et migration

[Migration locale 200](../prisma/sql/200_market_benefits.sql) à examiner sur un clone avant toute utilisation hébergée. Elle étend les promotions existantes et réutilise `live_coupon_redemptions`, `create_order`, la vue catalogue `ibx_offers`, les médias `ibx_assets`, les écritures de protection et les tables d’affiliation. Elle suppose les migrations précédentes, notamment les offres et le Studio, ainsi que l’affiliation pour les routes correspondantes. Les déploiements serveur et clients doivent être coordonnés avec le schéma.

- Les politiques de lecture publique écartent les codes. Les opérations passent par l’identité du demandeur et les droits serveur. Les identifiants des clients ciblés ne sont pas exposés au centre. Les boutiques non approuvées ou suspendues ne peuvent pas diffuser de nouveaux coupons. Le propriétaire, la version modifiée et les engagements limitent les écritures concurrentes.
- Les tables `ibx_collect`, `ibx_benefit_settings`, `ibx_benefit_events`, `ibx_card_media`, `ibx_coin_offers`, `ibx_coin_authority`, `ibx_coin_ledger` et `ibx_coin_holds` séparent bibliothèque, administration, participations, autorisation de financement, mouvements et réservations. Les routes de gestion ne peuvent pas approuver les paramètres financiers.
- Le panier suggère jusqu’à cinq coupons classés par économie calculée sur les produits concernés. Le serveur relit le prix et vérifie les règles, la disponibilité et les quotas. Pour une commande groupée, seul le vendeur concerné reçoit le code dans la création de sa commande. Le total reprend la remise retournée par cette transaction. Les nouveaux coupons générant une fraction de FCFA sont refusés, en attendant une règle d’arrondi validée.
- Une annulation définitive admissible ou un remboursement complet libère le quota du coupon géré et archive le reçu. Une restitution partielle ne recrée pas un coupon complet. Les fonctions privées de réservation et restitution Coins utilisent des verrous et des lots par échéance. Elles sont inaccessibles aux clients et au rôle de service applicatif. Elles ne modifient ni le paiement réel ni le portefeuille. La réservation expérimentale est limitée à une ligne par commande, sans coupon ni remise produit.
- Le profil renvoie un comptage SQL. Les listes détaillées restent bornées par les limites de réponse et les écrans de gestion lisent les 300 offres récentes par type. Le sélecteur vendeur lit au plus 1 000 produits et une cible explicite contient au plus 100 articles. Prévoir une pagination complète pour les catalogues dépassant ces bornes.

## 4. Vérifications locales

| Exécution | Résultat |
|---|---|
| Tests Node web via tsx | 1 570 réussis, 141 suites, aucun échec ni test ignoré |
| Tests Node Expo | 46 réussis, aucun échec ni test ignoré |
| TypeScript web et Expo | Contrôles sans émission réussis |
| Next.js local avec Webpack et adresses Supabase de test | Compilation réussie, 66 pages générées. Avertissement de fraîcheur de Browserslist |
| Expo hors ligne | Exports Hermes Android et iOS réussis. Aucun binaire de boutique construit |
| PostgreSQL isolé | Deux exécutions de la chaîne, 196 migrations sur 198, aucune erreur. Exclusions du laboratoire pour 73 et 78, suppression historique de tables et embeddings. Serveur arrêté après les essais |
| Chrome web avec API simulée | Profil, arrêt hors écran, reprise, mouvement réduit, récoltes, panier, formulaire, participation, Studio, simulateur, indisponibilité réseau et reprise. Contrôle à 320 px en thème sombre et à 360 px |
| Composants Expo via React Native Web | Profil, navigation, récolte, coupons, code transmis au panier, sélection et accès au formulaire. Adaptateurs natifs simulés |
| Affiliation et Studio avec services simulés | Adhésion, clic, attribution, sauvegarde, partage, copie, retrait de la bibliothèque, administration. Studio avec déplacement, annulation, scènes, durée et aperçu |

Le laboratoire a notamment vérifié deux récoltes simultanées pour un seul crédit, deux réservations concurrentes, un seul achat possible sur le dernier quota, prix et remise falsifiés ignorés, quantité négative refusée, ciblage, boutique bloquée, modification rétroactive refusée et restitution après annulation. Le test de remboursement sur plusieurs colis part d’une réservation fictive. Il restitue 50 pièces puis 140 au total sans double restitution au rejeu. Les scénarios existants vérifient aussi les remboursements partiels et complets, la réduction des commissions et les droits. Le simulateur d’administration a affiché une remise fictive de 1 250 FCFA sur 20 000 FCFA, financée à 625 FCFA par partie, sans enregistrement de paramètres.

**Mesures indicatives.** Les trois images initiales représentent 86 508 octets, les quatre WebP 116 800 octets. Lors du dernier passage Chrome à 360 px, le montage avec transport local simulé a pris 755 ms. Le navigateur a déclenché 91 rappels d’affichage en 1,5 seconde pour 11 animations et a indiqué environ 11,5 Mo de mémoire JavaScript pour la page de test entière. Ces valeurs dépendent de la machine et ne mesurent ni la batterie ni les images effectivement rendues sur téléphone.

| Bytecode Hermes local | Référence précédente | Lot actuel | Écart en octets |
|---|---:|---:|---:|
| Android | 11 342 226 | 11 404 101 | +61 875 |
| iOS | 11 126 188 | 11 200 625 | +74 437 |

**Compatibilité.** Le lot mobile modifie du TypeScript, des écrans, du routage Expo et des animations avec des modules déjà présents. Il est candidat à une OTA pour un binaire compatible avec le runtime déclaré `1.5.0`. Aucun ajout natif dans ce lot. Un binaire sans ces modules ou avec un runtime incompatible nécessitera une reconstruction. Les tailles du tableau sont celles des fichiers HBC. Le poids installé, la fluidité sur un appareil modeste, les transferts sur réseau réellement lent, la mémoire native et l’autonomie restent à mesurer.

## 5. Fichiers de ce lot

Les chemins suivants couvrent les ajouts et modifications liés à cette extension. Les travaux précédents du Studio et les changements indépendants présents dans les dépôts restent séparés.

**Web et serveur** sous `C:/IBXPRESSWEB`

```text
app/components/benefits/{Benefits.tsx,SellerBenefits.tsx,Management.tsx,marketKit.tsx,market.module.css}
app/components/admin/appearance/Studio.tsx
app/components/affiliate/{Board.jsx,Links.jsx,board.module.css}
app/{coins,coupons,profile,cart,my-shop,seller-dashboard,admin}/page.jsx
app/boutique/[sellerId]/page.jsx
app/marketplace/product/[id]/page.jsx
app/api/{benefits,affiliation,seller/promos,promos/validate}/route.ts
app/lib/benefits.ts
app/lib/orders/checkoutService.ts
app/lib/promos/promoService.ts
app/lib/products/marketplaceCatalog.js
app/lib/ibx-ai/tools/{benefits.ts,registry.ts}
app/lib/ibx-ai/permissions/toolCapabilities.ts
prisma/sql/200_market_benefits.sql
public/benefits/{coins,affiliation,coupons,pile}.webp
tests/appearance/benefits.test.ts
scripts/{verify-benefits,verify-benefits-ui,verify-benefits-native,verify-campaign-studio,verify-affiliate-ui}.mjs
scripts/{trust-lab,trust-decision-cases}.mjs
docs/IBX_AVANTAGES.md
docs/benefits/*.webp
docs/campaigns/affiliation*.webp
```

**Mobile** sous `C:/IBXpressMobile/src`

```text
app/(tabs)/account.tsx
app/affiliation.tsx
features/affiliate.tsx
app/seller.tsx
components/seller/SellerPromosPanel.tsx
components/seller/SellerProductsPanel.tsx
app/(tabs)/cart.tsx
app/coins.tsx
app/coupons.tsx
features/marketKit.tsx
features/Benefits.tsx
features/SellerBenefits.tsx
api/promos.ts
api/products.ts
app/_layout.tsx
app/vendors/[vendorId].tsx
app/product/[productId].tsx
```

## 6. Avant toute activation

1. Valider la valeur de 1 000 pièces, les sept récompenses, les missions et preuves, les expirations et le plafond de détention. Fixer le volume d’émission, les budgets, les parts de financement, le plafond par achat et le seuil de rentabilité.
2. Décider de l’arrondi en FCFA, de la priorité des avantages, des règles sur les paniers mixtes et des remboursements après expiration. Valider les remises fixes, les plafonds, les campagnes IBXpress et événementielles, les bases de commission et le partage applicable. Les réglages du simulateur ne modifient aucun paiement.
3. Sur un clone représentatif, vérifier les anciennes politiques, codes et commandes, la migration, les autorisations Supabase, les vrais médias R2 et le parcours complet de commande multi-vendeur. Le panier présente actuellement zéro pièce appliquée. Il reste à raccorder la réservation, le débit et les retours au paiement après validation, puis à tester les reprises après échec entre deux commandes.
4. Vérifier sur des téléphones Android et iOS la lisibilité, la gestuelle, le mode économie, les liens profonds, le partage, le cache et les performances. Tester les notifications en environnement contrôlé et vérifier les paramètres de diffusion avant tout envoi. Aucun accès à un prestataire de paiement réel n’a été utilisé.
