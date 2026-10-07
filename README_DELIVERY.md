# IBXpress – Livraison

Documentation du système de livraison IBXpress.
**Phases 1 à 9 terminées** : données + rôles + configuration vendeur, inscription et
vérification des livreurs, création d'expéditions (journal immuable), attribution et
acceptation atomique, code de collecte + preuves, suivi de position, code de livraison
+ preuve de livraison, estimation de distance (abstraction cartographique) et
rémunération du livreur (sans escrow simulé).
Les phases suivantes sont listées en fin de document.

> ⚠️ Aucune intégration externe (partenaire de livraison, Google Maps, prestataire de
> paiement) n'est active à ce stade. Toutes les intégrations futures passeront par des
> adapters (`DeliveryProvider`, `MapsProvider`) et ne sont **jamais** simulées.

---

## 1. Ce qui est réellement implémenté (Phase 1)

| Domaine | État |
|---|---|
| Enums livraison + rôle `delivery_driver` | ✅ SQL (`11_delivery_enums.sql`) |
| Helpers RLS (`is_admin`, `is_seller_owner`, `is_order_owner`) | ✅ SQL (`12_delivery_helpers.sql`) |
| Catalogue pays / villes (Togo actif, autres inactifs) | ✅ SQL + `GET /api/delivery/catalog` |
| Livreurs : niveaux centralisés, profils, véhicules, documents privés, scores | ✅ SQL (`14_delivery_drivers.sql`) |
| Configuration livraison vendeur (modes, zones, tarifs, point de collecte) | ✅ SQL + API + UI |
| Machine d'état stricte des livraisons | ✅ `stateMachine.ts` + tests |
| 5 modèles de tarification + séparation des montants (§20) | ✅ `pricing.ts` + tests |
| Éligibilité / classement des livreurs (§11) | ✅ `eligibility.ts` + tests |
| Validation serveur des entrées (§33) | ✅ `validation.ts` + tests |
| Interface « Paramètres → Livraison » | ✅ `app/seller-dashboard` |
| Inscription livreur (parcours §8 étapes 1 à 6) | ✅ API + `/driver-space` |
| Documents livreurs : bucket privé + URLs signées temporaires | ✅ API + UI |
| Vérification des dossiers par IBXpress (examen → décision) | ✅ API + onglet « Livreurs » admin |
| Statut / niveau / score modifiables **uniquement** par IBXpress | ✅ SQL + API admin |
| Espace livreur (profil, dossier, niveau, score, disponibilité) | ✅ `/driver-dashboard` |
| Création d'une expédition pour un vendeur d'une commande | ✅ `POST /api/delivery/missions` |
| Tarif calculé côté serveur + snapshot figé (§7) | ✅ `missionService.ts` |
| Devis de livraison : validation obligatoire avant expédition | ✅ `validate_quote` |
| Confirmation / annulation avec contrôle des droits | ✅ `missionPermissions.ts` |
| Journal d'événements **immuable** + transitions atomiques | ✅ SQL 16 + RPC |
| Suivi acheteur (`/deliveries`) et vendeur (onglet Livraisons) | ✅ |
| Recherche des livreurs éligibles (§11) + file d'attente | ✅ `driverMissionService.ts` |
| Masquage des données sensibles avant acceptation (§12) | ✅ `missionVisibility.ts` + tests |
| Acceptation atomique (verrou de ligne, double acceptation impossible) | ✅ RPC `delivery_accept_mission` |
| Refus enregistré (taux d'acceptation, §10) | ✅ `delivery_decline_mission` |
| Interface livreur : missions disponibles / en cours | ✅ `/driver-dashboard` |
| Code de collecte à usage unique (hash + chiffrement, jamais en clair) | ✅ SQL 18 + `deliveryCodeCrypto.ts` |
| Code dicté par le vendeur, jamais transmis au livreur par l'app | ✅ `SellerPickupCodePanel` |
| Vérification atomique + tentatives limitées (anti-force brute) | ✅ RPC `delivery_verify_code` |
| Preuves de collecte (photo, poids, numéro de colis) + dossier immuable | ✅ SQL 18 + `pickupService.ts` |
| Tests automatisés | ✅ 117 tests (`npm run test`) |
| TypeScript progressif (`allowJs`, `checkJs: false`) | ✅ `npm run typecheck` |
| Code de livraison, GPS, preuves de livraison, paiements, retours, litiges | ❌ Phases 6 à 13 |

---

## 2. Application des migrations

Fichiers SQL **idempotents**, à exécuter dans cet ordre dans le SQL Editor Supabase :

```
prisma/sql/11_delivery_enums.sql
prisma/sql/12_delivery_helpers.sql
prisma/sql/13_delivery_catalog.sql
prisma/sql/14_delivery_drivers.sql
prisma/sql/15_seller_delivery_settings.sql
prisma/sql/16_delivery_missions.sql     -- missions, journal immuable, RPC de transition
prisma/sql/17_delivery_assignment.sql   -- propositions, acceptation atomique, refus
prisma/sql/18_delivery_codes_proofs.sql -- codes à usage unique, preuves, RPC de vérification
prisma/sql/19_delivery_tracking.sql      -- positions, incidents, purge (Phase 6)
prisma/sql/20_delivery_payouts.sql       -- rémunération du livreur (Phase 9)
prisma/sql/21_seller_delivery_drivers.sql -- livreurs de l'équipe du vendeur (Phase 10)
prisma/sql/22_delivery_providers.sql      -- transporteurs / partenaires (Phase 11)
prisma/sql/23_delivery_returns_disputes.sql -- retours, incidents, litiges (Phase 12)
prisma/sql/24_pickup_points.sql           -- points relais (Phase 13)
prisma/sql/25_notifications.sql           -- notifications (§35, Phase 14)
prisma/sql/26_admins.sql                  -- administrateurs de la plateforme (§30, Phase 15)
prisma/sql/27_orders_real.sql              -- commandes réelles (order_items complétée, RPC create_order)
prisma/sql/28_seller_shop.sql              -- boutique du vendeur : vitrine + promotions (partagées mobile/web)
prisma/sql/29_seller_application_guard.sql  -- candidatures vendeurs : interdiction de s'auto-approuver (§33)
prisma/sql/30_contact_messages.sql          -- messages de contact réellement enregistrés
prisma/sql/31_push_tokens.sql               -- jetons push des appareils mobiles (API Expo Push)
prisma/sql/32_shop_collections.sql          -- collections et produits mis en avant de la boutique
prisma/sql/33_addresses_position.sql        -- position GPS exacte des adresses de livraison
prisma/sql/34_addresses_contact.sql         -- nom et téléphone du destinataire
prisma/sql/35_delivery_reassignment.sql     -- statut `reassignment_required` (§6)
prisma/sql/36_delivery_reassignment_rpc.sql -- libération d'affectation + remise à disposition
prisma/sql/37_product_media.sql             -- médias produit (galerie, vidéo)
prisma/sql/38_product_variants.sql          -- variantes produit (taille, couleur…)
prisma/sql/39_shop_activity.sql             -- état d'activité de la boutique (pause, vacances)
prisma/sql/40_product_badges.sql            -- badges produit
prisma/sql/41_seller_social.sql             -- suivi et réseaux du vendeur
prisma/sql/42_marketplace_banners.sql       -- bannières de la place de marché
prisma/sql/43_fix_orders_rls_recursion.sql  -- ⚠️ CORRECTIF OBLIGATOIRE : récursion RLS orders/order_items
prisma/sql/44_fix_pickup_code_ambiguous_column.sql -- ⚠️ CORRECTIF OBLIGATOIRE : validation des codes (42702)
prisma/sql/47_promo_code_checkout.sql       -- ⚠️ CODES PROMO : la remise est appliquée à la commande
prisma/sql/48_fix_requeue_status_enum.sql   -- ⚠️ CORRECTIF OBLIGATOIRE : remise en pool après libération (42804)
prisma/sql/49_driver_retake_cooldown.sql    -- délai de reprise de 24 h après refus ou libération (§6/§20.5)
prisma/sql/60_seller_coverage_zones.sql     -- ⚠️ ZONES DE COUVERTURE : catalogue pays (presque tous les pays),
                                            --    zone de base du vendeur, suppression des colonnes orphelines
prisma/sql/61_delivery_cities_africa.sql    -- villes de référence des 54 pays d'Afrique (région + code de zone + position)
prisma/sql/62_delivery_fee_cod.sql          -- ⚠️ PAIEMENT À LA LIVRAISON : les FRAIS DE LIVRAISON seulement
prisma/sql/63_currency_normalization.sql    -- ⚠️ DEVISES : le FCFA devient la devise de référence (prix, commandes, factures)
                                            --    + profils.preferred_currency (devise d'affichage, choisie à l'inscription)
prisma/sql/64_currency_rates.sql            -- ⚠️ TAUX DE CHANGE : table `currency_rates` + écran Administration > Devises & taux
                                            --    (ajustables par l'administration, suivis par le site ET le mobile)
prisma/sql/65_wallet_ledger.sql             -- ⚠️ IBX WALLET & LEDGER : registre double-entrée append-only, soldes calculés,
                                            --    retraits, litiges, ajustements (double approbation), webhooks PSP vérifiés,
                                            --    rapprochement et journal. AUCUN solde n'est stocké ni modifiable.
prisma/sql/66_wallet_payment_method.sql     -- moyen de paiement « wallet » (règlement d'une commande avec le solde)
                                            --    ⚠️ fichier SEUL : ALTER TYPE ADD VALUE
prisma/sql/67_wallet_sandbox.sql            -- traçabilité des paiements + MODE SIMULATION (dépôt/retrait de test,
                                            --    plafonnés et identifiables `SIM-…`, à retirer avant la mise en service)
                                            --    (`orders.cod_expected_amount`, le produit se règle sur IBXpress)
prisma/sql/68_chat_invoice_declared_amount.sql -- facture libellée en FCFA mais PAYÉE dans la devise du client
                                            --    (`declared_amount` / `declared_currency` / `declared_matches`) :
                                            --    le serveur convertit et RECONNAÎT l'équivalence, arrondi compris
prisma/sql/69_wallet_settings.sql           -- ⚠️ MODE SIMULATION PILOTÉ PAR L'ADMIN : table `wallet_settings`
                                            --    (interrupteur + plafonds + commission IBXpress), réglé depuis
                                            --    /admin > Portefeuilles & registre (plus besoin de variable serveur)
prisma/sql/70_fix_seller_wallet_owner.sql   -- ⚠️ CORRECTIF OBLIGATOIRE : le vendeur d'une commande est une BOUTIQUE
                                            --    (`seller_profiles.id`) alors que `wallets.owner_id` est un COMPTE
                                            --    (`profiles.id`). Sans lui, tout paiement par le solde échoue
                                            --    (« violates foreign key constraint wallets_owner_id_fkey »)
prisma/sql/71_wallet_transfer.sql           -- TRANSFERT ENTRE PERSONNES : `wallet_transfer()` deplace un solde
                                            --    disponible d'un compte vers un autre (double-entree, idempotent,
                                            --    aucun frais ; montants en attente / en litige jamais touches)
prisma/sql/72_courier_wallet_bridge.sql       -- PONT GAINS DE LIVRAISON ⇄ PORTEFEUILLE LIVREUR : la base crédite
                                            --    elle-même (déclencheurs sur `delivery_payouts`), le gain passe en
                                            --    attente puis devient retirable ; un retrait payé solde la course
prisma/sql/75_wallet_overview_and_pin_email.sql   -- ⚠️ `wallet_overview()` (portefeuille + soldes en UN appel :
                                            --    le portefeuille s'affiche plus vite) + CHANGEMENT DU CODE PIN PAR
                                            --    E-MAIL : code à 6 chiffres, haché, valable 10 min, 5 essais max
prisma/sql/74_wallet_pin.sql                 -- ⚠️ CODE PIN DU PORTEFEUILLE : hachage scrypt + sel par utilisateur,
                                            --    verrouillage 15 min après 5 essais ; une fois activé, le code est
                                            --    demandé à chaque retrait et chaque transfert (choix de l'utilisateur)
prisma/sql/73_drop_unused_wallet_tables.sql     -- ⚙️ OPTIONNEL : supprime les 4 tables du registre non utilisées
                                            --    (withdrawal_attempts, provider_accounts, provider_balances,
                                            --    reconciliation_records — prévues pour le rapprochement futur ;
                                            --    la 65 les recrée si besoin). Refuse de supprimer si non vides.
prisma/sql/76_order_payment_write_off.sql     -- ⚠️ CLÔTURE DES COMMANDES IMPAYÉES : état `written_off`, motif
                                            --    obligatoire (10 caractères), trace acteur + date. À utiliser
                                            --    depuis Administration → Commandes. ⚠️ Exécuter en entier, mais la
                                            --    ligne `ALTER TYPE ... ADD VALUE` doit passer SEULE si votre
                                            --    éditeur SQL enveloppe le script dans une transaction.

```

### Deux portefeuilles, deux règles (à ne pas confondre)

| | Portefeuille CLIENT | Portefeuille VENDEUR (et livreur) |
|---|---|---|
| Sert à | recharger, payer ses commandes, recevoir un **remboursement de litige** | encaisser ses **ventes**, retirer ses gains |
| Soldes affichés | **disponible** + **montants en litige** | disponible, **en attente** (ventes), **retrait en cours**, litiges |
| Retrait vers l'extérieur | **JAMAIS** : l'argent reste sur IBXpress (`isWithdrawableWallet`) | oui, plafonné et vérifié (2FA, risque) |
| Demande de retrait | refusée par le serveur (403, message explicite) | enregistrée, fonds réservés |

Un compte sans boutique approuvée ne voit que le portefeuille client ; un livreur utilise
son espace livreur et garde l'accès au portefeuille client.

### ⚠️ Installation existante : exécuter `43_fix_orders_rls_recursion.sql`

Sans ce fichier, `orders` et `order_items` échouent en erreur PostgreSQL **42P17**
(« infinite recursion detected in policy ») : **le vendeur ne voit aucune commande**
dans son tableau de bord. Le correctif remplace les deux politiques qui se
référençaient mutuellement par des fonctions `SECURITY DEFINER`
(`order_belongs_to_user`, `order_has_seller_line`), comme `public.is_admin()`.
Vérification : `npx tsx scripts/_smoke-seller-rls.mts` (lecture seule).

### ⚠️ Installation existante : exécuter `44_fix_pickup_code_ambiguous_column.sql`

Sans ce fichier, la validation d'un code **correct** (collecte comme livraison)
échoue en erreur PostgreSQL **42702** (« column reference "attempts" is
ambiguous ») : l'API répond **500** et la mission reste bloquée en
`driver_arrived_pickup`. La fonction déclarait une colonne OUT `attempts`
(`RETURNS TABLE`) tout en écrivant `attempts = attempts + 1`. La table est
désormais aliasée (`dc.attempts`). Le fichier `18_delivery_codes_proofs.sql` est
corrigé à la source pour les nouvelles installations.
Vérification : `npx tsx scripts/_verify-pickup-fix.mts <missionId>`.

### ⚠️ Installation existante : exécuter `47_promo_code_checkout.sql` (codes promo)

Sans ce fichier, les codes promo **ne peuvent pas réduire le total** : la table
`orders` n'a pas de colonne de remise et `public.create_order` n'accepte aucun
code. Le champ « Code promo » du site web était purement décoratif (un seul code
`IBX10` en dur) et l'application mobile n'en avait pas du tout.

Le fichier ajoute `orders.promo_code` / `orders.discount_amount` et remplace
`create_order` par une version qui valide le code **en base** (`seller_promos`,
type `coupon` : actif, non expiré, montant minimum atteint, produits du vendeur
réellement présents dans le panier) et applique la remise au sous-total éligible.
Seul le CODE circule depuis le client : la remise est toujours recalculée.

- Aperçu du panier : `POST /api/promos/validate` (web et mobile, mêmes règles).
- Tant que la migration n'est pas exécutée, les commandes **sans** code promo
  continuent de fonctionner ; une commande **avec** code est refusée avec un
  message explicite (jamais de remise silencieusement ignorée).
- Endpoint `POST /api/orders` accepte désormais `promoCode` (facultatif).

### ⚠️ Installation existante : exécuter `48_fix_requeue_status_enum.sql` (remise en pool)

Un livreur qui ne peut plus assurer la collecte libère sa mission : elle doit **repartir
immédiatement dans le pool**. La fonction `delivery_requeue_mission` déclarait
`v_from TEXT` puis l'insérait dans `delivery_events.status_from`
(`delivery_status_enum`) : erreur PostgreSQL **42804**, transaction annulée, mission
laissée en `reassignment_required` avec `driver_id = NULL` — **invisible de tous les
livreurs**, et l'échec n'était que journalisé (`console.error`).
Le correctif type correctement la variable ; l'API remonte désormais un
`requeueWarning` visible dans l'espace livreur.
Vérification / réparation : `npx tsx scripts/_requeue-stuck-missions.mts` (lecture seule)
puis `--apply` si des missions sont bloquées.

### ℹ️ Règle métier : délai de reprise de 24 h (`49_driver_retake_cooldown.sql`)

Règle appliquée **en base**, donc impossible à contourner depuis l'interface :

| Situation | Autres livreurs | Le livreur concerné |
|---|---|---|
| Mission **livrée** (menée à son terme) | plus proposée (`delivered`) | plus proposée |
| Mission **libérée** avant collecte (§6/§20.5) | proposée immédiatement | **visible**, acceptation refusée pendant 24 h |
| Mission **refusée** (`declined`) | proposée immédiatement | **visible**, acceptation refusée pendant 24 h |

- La décision vient de `public.delivery_driver_retake_blocked_until(delivery_id, driver_id)`
  (utilisée par `delivery_accept_mission`) : elle lit `delivery_offers`
  (`declined` → `responded_at`, `cancelled` → `released_at`) et renvoie la date limite
  (`instant + INTERVAL '24 hours'`), ou `NULL` si elle est dépassée.
- Lecture groupée pour l'interface : `public.delivery_driver_retake_blocks(driver_id, uuid[])`
  → `driverMissionService.loadRetakeBlocks()` remplit `retakeBlockedUntil` sur chaque
  mission disponible (aucune règle dupliquée en TypeScript).
- Refus : HTTP **409** avec le code machine `RETAKE_TOO_SOON|<epoch>`, reformulé en
  français par `app/lib/delivery/missionCooldown.ts` (« Reprise possible à partir du
  26/09/2026 à 14:30 »).
- Interface : la mission reste dans la liste avec la mention du délai ; la fenêtre
  d'acceptation explique le blocage et désactive le bouton.
- Le délai ne concerne **que le couple (mission, livreur)** : il ne bloque ni une autre
  mission, ni un autre livreur sur la même mission.

Vérification : `npx tsx scripts/_verify-retake-cooldown.mts` (lecture seule) puis
`--probe` pour déclencher un vrai refus d'acceptation (sans écriture).
Tests unitaires : `tests/delivery/missionCooldown.test.ts`.


Notes :
- `ALTER TYPE ... ADD VALUE` est isolé dans le fichier 11 : rien d'autre dans ce fichier
  n'utilise la nouvelle valeur, ce qui évite la restriction PostgreSQL sur les transactions.
- Les fonctions SQL sont validées à la création : `14` doit donc précéder tout usage de
  `owns_driver_profile()` (c'est le cas).
- Le projet n'utilise pas `prisma migrate` : `prisma/schema.prisma` sert de documentation,
  la source de vérité est `prisma/sql/*.sql`.

### Vérification après migration

```sql
select count(*) from public.driver_levels;         -- attendu : 4
select count(*) from public.delivery_countries;    -- attendu : 5 (seul TG actif)
select count(*) from public.delivery_cities;       -- attendu : 9
select relname, relrowsecurity from pg_class
  where relname in ('delivery_drivers','driver_scores','seller_delivery_settings');
select relname, relrowsecurity from pg_class
  where relname in ('delivery_orders','delivery_events');
-- Le journal doit être immuable :
-- UPDATE public.delivery_events SET event_type = 'X';  -- doit échouer
-- Phase 6 : aucune lecture client des positions, purge opérationnelle
select relname, relrowsecurity from pg_class
  where relname in ('delivery_locations','delivery_incidents');
-- select * from public.delivery_locations;              -- doit renvoyer 0 ligne en tant que client
select public.delivery_purge_locations();             -- retourne le nombre de points purgés
```

À planifier côté Supabase (pg_cron ou tâche planifiée), une fois par jour :

```sql
select public.delivery_purge_locations();  -- aligne la conservation sur DELIVERY_CONFIG.location.retentionDays
```

---

## 2 bis. Prix de livraison : qui décide quoi

> **IBXpress ne fixe pas le prix de livraison.** Il calcule, suggère et met en relation ;
> **le vendeur décide**, et l'acheteur voit exactement ce qui est certain et ce qui reste
> à confirmer.

| Qui | Ce qu'il fait |
| --- | --- |
| **Vendeur** | Configure ses zones et ses tarifs (`delivery_rates`) : forfait, tarif par zone, base + prix/km (+ prix/kg), plafonds, seuil de livraison offerte. Il choisit aussi les modes qu'il propose (livreur IBXpress, son équipe, transporteur externe, point relais, retrait). |
| **IBXpress** | Mesure la distance entre **son point de collecte** et **l'adresse de l'acheteur**, applique SES tarifs, et propose un montant. Le calculateur de ses réglages lui montre ce que le client paiera, et compare avec le prix qu'il compte proposer. |
| **Acheteur** | Au panier, il voit les modes que chaque vendeur a activés, avec leur prix, et il choisit. Il ne saisit jamais un montant. |

### Trois formulations, jamais mélangées

| Situation | Affichage |
| --- | --- |
| Forfait, tarif de zone, tarif partenaire | **Prix fixe : 1 500 XOF** |
| Base + prix/km (distance mesurée) | **Livraison estimée : 1 120 XOF** — la distance est une estimation |
| Aucun tarif exploitable, ou modèle « sur devis » | **Sur devis** — le vendeur donnera son prix |
| Montant d'achat au-dessus du seuil | **Livraison offerte** |

Un supplément au kilo n'est jamais oublié en silence : tant que le vendeur n'a pas pesé le
colis, l'option l'annonce (« le supplément au kilo sera ajouté après pesée »).

### Livraison « sur devis » : le vendeur propose, le client accepte

Quand le vendeur a choisi « sur devis » (ou qu'aucun tarif ne s'applique), le
client ne paie **jamais** un prix incertain. Le prix suit un chemin explicite :

| État | Qui agit | Effet |
| --- | --- | --- |
| `quote_requested` | le client (à la commande) | une demande est écrite dans la conversation + notification au vendeur |
| `quote_proposed` | le vendeur | il propose un montant ; **rien n'est facturé** |
| `quote_confirmed` | le client (il accepte) | **c'est ici seulement** que le montant entre dans le total de la commande |
| `quote_requested` (retour) | le client (il refuse, motif facultatif) | le devis repart en attente ; le vendeur peut proposer un autre montant — rien n'a jamais été facturé |

Chaque étape laisse un message système dans le fil et prévient l'autre partie.
Le vendeur propose depuis **ses commandes** (web : onglet Commandes ; mobile : hub
Vendeur → Commandes) ; le client accepte depuis **ses commandes** (web
`/my-orders`, mobile onglet Commandes).

Route : `POST /api/orders/{orderId}/delivery` — `{ action: "propose", sellerId, amount }`
(vendeur), `{ action: "accept", sellerId }` ou `{ action: "decline", sellerId, reason? }`
(client). Le montant proposé est conservé après un refus, pour que le vendeur
retrouve sa dernière proposition.

### Poids des produits

Le poids unitaire se renseigne sur la fiche produit (**facultatif**). Quand tous
les articles d'un vendeur sont pesés, le supplément au kilo est chiffré **dès le
panier** ; sinon l'interface annonce honnêtement « le supplément au kilo sera
ajouté après pesée » au lieu d'afficher un montant incomplet. Le poids vit sur
`products.weight_kg` (migration 57) et n'est jamais deviné.

### Mode de livraison repris à l'expédition

Quand le vendeur prépare une expédition, le mode choisi par le client est
**pré-rempli** dans le formulaire, avec un rappel (« Le client a choisi
“Livraison IBXpress” (1 500 XOF). Vous pouvez le modifier. »). Il n'a plus à
retrouver l'information lui-même.

### Ce qui est enregistré

- `delivery_rates` : les règles du vendeur (inchangé) ;
- `order_deliveries` (migration 56) : le **choix du client**, vendeur par vendeur, avec le
  montant recalculé par le serveur, la distance et le détail du calcul ;
- `orders.total_amount` : articles + livraisons **dont le prix est connu**. Une livraison
  « sur devis » n'est jamais facturée d'office : elle est enregistrée en attente et le
  vendeur est prévenu **dans la conversation** (il peut répondre, ou envoyer une facture).

### Panier multi-vendeurs

Un panier peut contenir les articles de plusieurs vendeurs : chacun a **sa** livraison
(« 1 000 FCFA pour A, 2 000 FCFA pour B, retrait pour C »), et le total additionne les
montants connus. Un même vendeur ne peut avoir qu'un seul mode par commande.

### Routes

| Méthode | Route | Rôle |
| --- | --- | --- |
| POST | `/api/delivery/options` | options par vendeur pour l'adresse choisie (prix recalculés en base) |
| POST | `/api/orders` | création de la commande **avec** les modes choisis (`deliveries`) |

### ⚠️ Installation existante : exécuter `56_order_deliveries.sql` (livraison choisie)

Sans elle, le panier affiche les options mais **le choix n'est pas enregistré** (l'API le
signale explicitement : « exécutez la migration 56 »). Les migrations 53 à 55 sont décrites
dans `README_CHAT.md` (factures, paiement passif, adresse de livraison obligatoire).

### ⚠️ Installation existante : exécuter `57_product_weight_and_delivery_quote.sql`

Deux ajouts : le **poids des produits** (`products.weight_kg`) et l'état
`quote_proposed` du devis de livraison. Sans elle, tout fonctionne sauf ces deux
points (le poids n'est pas chiffré au panier, et le vendeur ne peut pas proposer
de prix — la route le dit explicitement).

### ⚠️ Installation existante : exécuter `60_seller_coverage_zones.sql` (zones + tarifs)

Refonte de « Param. livraison » → **Zones de couverture et tarifs** :

1. **Catalogue pays** : presque tous les pays du monde sont ajoutés à `delivery_countries`
   (`is_active = TRUE`), avec les villes de référence des pays voisins. Sans pays au
   catalogue, un vendeur ne peut pas déclarer livrer hors de son pays ;
2. **Zone de base du vendeur** : `seller_delivery_settings.base_city_id` +
   `base_zone_code` (étape 1 : « Ma zone »). Sans ces colonnes, l'enregistrement renvoie
   un message explicite demandant la migration 60 ;
3. **Colonnes orphelines supprimées** (l'interface ne les propose plus) :
   `seller_delivery_settings.default_rate_model` (« Modèle de tarification par défaut »),
   `requires_quote` (« Livraison sur devis par défaut ») et `notes` (« Note interne »).
   Le devis reste possible : il vient du mode « Contacter le vendeur » ou du modèle de
   tarif `quote` d'une zone.

Ensuite, le vendeur coche les zones qu'il dessert et fixe leur prix : chaque ligne
`delivery_zones` est nommée « <zone du vendeur> - <zone choisie> » (local = zones du
catalogue de son pays, national = régions de son pays, international = pays desservis) et
son `delivery_rates` porte le tarif (`zone` = forfait, `distance` = base + prix/km).
Un acheteur ne se voit proposer que les zones du pays de destination.

### ⚠️ Installation existante : exécuter `61_delivery_cities_africa.sql` (villes d'Afrique)

Exactement la même méthode que le Togo dans `13_delivery_catalog.sql`, appliquée aux
**54 pays d'Afrique** : **499 villes de référence**, chacune avec sa **région**
(1er niveau administratif), son **code de zone IBXpress** (`<ISO2>-<REGION>`, ex.
`NG-LAGOS`, `CD-HAUT-KATANGA`, `TG-MARITIME`) et sa **position approximative**
(arrondie au centième de degré : elle sert au zonage, pas à la navigation). Les
22 villes posées sans coordonnées par la migration 60 sont complétées.

Ces lignes alimentent les listes « local » et « national » du bloc **« Zones de
couverture et tarifs »** du vendeur : un pays sans ville ne peut recevoir aucune
zone locale ou nationale. Le `ON CONFLICT (country_code, name)` ne complète que
les champs vides — **aucune valeur déjà saisie n'est écrasée**.

Prochaines étapes, dans cet ordre :
1. une migration `62…` pour les autres continents (Amériques, Asie, Europe, Océanie) ;
2. les **localités / quartiers** (ex. quartiers de Lomé), ville par ville, au fur et
   à mesure de l'ouverture des dessertes.

### ⚠️ Installation existante : exécuter `62_delivery_fee_cod.sql` (frais à la livraison)

Règle produit : « payer à la livraison » = **payer les frais de livraison** à la remise.
Le **produit** se règle sur IBXpress (paiement en ligne / facture du chat) : le livreur
ne l'encaisse jamais.

* nouvelle colonne `orders.cod_expected_amount` : le montant à encaisser par le livreur
  (les frais de livraison), figé à la création de la commande ;
* `cod_amount` reste le montant **réellement** encaissé (écrit par le livreur, plafonné
  au montant attendu) ;
* sans cette migration, le montant attendu retombe sur le total de la commande (repli
  explicite, aucune donnée inventée) — exécutez-la pour que le livreur n'encaisse que
  les frais.

## 3. Variables d'environnement

| Variable | Usage | Exposée au navigateur |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL du projet Supabase | oui (normal) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | clé anonyme (validation du JWT entrant) | oui (normal) |
| `SUPABASE_SERVICE_ROLE_KEY` | écritures serveur (contourne la RLS) | **NON** – serveur uniquement |
| `DELIVERY_CODE_SECRET` | clé des codes de collecte/livraison (hash + chiffrement) | **NON** – serveur uniquement |
| `NEXT_PUBLIC_DELIVERY_ACTIVE_COUNTRIES` | repli d'affichage si la base n'est pas migrée | oui (aucun secret) |

`SUPABASE_SERVICE_ROLE_KEY` n'est lue que dans `app/lib/supabaseServer.ts`, qui refuse de
s'exécuter si `window` existe (import accidentel côté client).

---

## 4. Commandes

```bash
npm run dev         # Next.js (App Router)
npm run typecheck   # tsc --noEmit (domaine typé + tests)
npm run test        # node --test + tsx (tests/delivery/*.test.ts)
npm run build       # build de production
```

---

## 5. Architecture

### Domaine pur (testable, sans réseau ni base de données)

`app/lib/delivery/`
- `constants.ts` – modes, statuts, modèles de tarif, types d'événements. Les valeurs sont
  **identiques** en base et dans le domaine (snake_case minuscule) : aucune table de
  conversion, donc aucun risque de décalage.
- `config.ts` – configuration centralisée (codes, GPS, payout, devis, pays de repli).
- `driverLevels.ts` – reflet exact de `public.driver_levels` (source de vérité en base).
- `stateMachine.ts` – transitions autorisées + transitions exigeant un code à usage unique.
- `pricing.ts` – 5 modèles de tarification, `splitDeliveryAmounts` (§20), seuil de gratuité.
- `tripDistance.ts` – distance vendeur → acheteur (Routes API, sinon estimation à vol
  d'oiseau **étiquetée comme telle**). Un seul endroit calcule les kilomètres, avant l'achat
  comme à la création de l'expédition.
- `deliveryOptions.ts` – options proposées au client : prix **fixe**, **estimé** (calculé sur
  une distance) ou **sur devis**. Aucun montant n'est inventé : sans tarif exploitable,
  l'option reste un devis.
- `eligibility.ts` – éligibilité (§11) et classement des candidats.
- `validation.ts` – validation serveur ; le `sellerId` y est **injecté**, jamais lu du payload.
- `types.ts`, `apiTypes.ts`, `mappers.ts` – typage et conversion base ⇄ domaine.

### Serveur

- `app/lib/http.ts` – `HttpError`, réponses JSON normalisées, lecture de corps.
- `app/lib/supabaseServer.ts` – client service-role + `requireUser` / `requireSeller` /
  `requireAdmin` (vérification du JWT `Authorization: Bearer`).
- `app/api/delivery/catalog` – `GET` (public, lecture seule).
- `app/api/delivery/settings` – `GET`, `PUT` (vendeur propriétaire uniquement).
- `app/api/delivery/zones` – `POST`, `PATCH`, `DELETE`.
- `app/api/delivery/rates` – `POST`, `PATCH`, `DELETE`.
- `app/api/delivery/pickup-points` – `POST`, `PATCH`, `DELETE`.

Toutes les mutations filtrées par `seller_id` renvoient `404` si la ligne n'appartient pas
au vendeur connecté (aucune fuite d'existence).

### Interface

- `app/components/delivery/SellerDeliverySettings.tsx` – orchestration du panneau
  « Param. livraison » (modes, enregistrement, bascule « mode local », outil d'estimation,
  point de collecte).
- `app/components/delivery/SellerCoverageEditor.tsx` – **zones de couverture et tarifs** :
  1. « Ma zone » (pays + ville de référence du vendeur) ; 2. délais et conditions ;
  3. zones desservies local / national / international, avec leur prix. Chaque zone
  enregistrée s'appelle « <zone du vendeur> - <zone choisie> ».
- `app/components/delivery/PickupPointsEditor.tsx` – point de collecte + bouton GPS.
- `app/lib/delivery/clientApi.ts` – ajoute le jeton de session, décode l'enveloppe
  `{ ok, data }` / `{ ok, error }`.
- Intégration : onglet **Livraison** dans `app/seller-dashboard/page.jsx` (aucune
  fonctionnalité existante supprimée ; les réglages localStorage restent alimentés).

---

## 6. Sécurité et confidentialité

1. **Le serveur ne fait jamais confiance au frontend** : validation systématique ; le
   `sellerId` est toujours déduit du compte authentifié (test « un vendeur ne peut pas
   imposer le sellerId d'un autre vendeur »).
2. **Isolation par vendeur** : requêtes filtrées par `seller_id` **et** policies RLS
   (`is_seller_owner`). Test obligatoire §38 à exécuter en base après migration.
3. **Un livreur ne peut pas s'auto-approuver** : RLS (INSERT restreint à `pending`,
   `level = 1`) + trigger `delivery_drivers_protect_columns()` qui bloque toute modification
   du statut, du niveau, de la vérification, du compteur de missions ou de `approved_at`.
4. **Score non modifiable par le livreur** : `driver_scores` n'a **aucune** policy d'écriture
   (seuls le service role et l'administration écrivent).
5. **Documents privés** : `driver_documents` ne stocke qu'un `storage_path` (bucket privé),
   aucune URL publique, dépôt forcé en `pending`.
6. **Coordonnées** : le point de collecte n'est jamais public ; la position du livreur n'est
   enregistrée que pendant une mission active, partagée **arrondie** avec l'acheteur et le
   vendeur, et purgée au-delà de la durée de conservation (§15, §16, §34).
7. **Montants calculés côté serveur** ; la part du livreur n'est pas éligible avant
   livraison (`DELIVERY_CONFIG.payout.releaseBeforeDeliveryAllowed = false`).
8. **Livraison sur devis** : `requiresQuote = true` bloque l'expédition tant que le tarif
   n'est pas validé (§3, modèle 5).
9. **Pays** : `TG` seul actif par défaut ; une livraison internationale doit être
   explicitement activée en base (`delivery_countries.is_active`).

---

## 7. Inscription et vérification des livreurs (Phase 2)

### Parcours (§8)

Inscription → informations personnelles → véhicule → documents → conditions de service →
soumission (`pending`) → examen IBXpress → décision.

Statuts : `pending`, `under_review`, `approved`, `rejected`, `suspended`, `expired`.
**Un dossier ne peut pas être approuvé sans passer par `under_review`**, et seul le statut
`approved` autorise l'attribution de missions.

### Routes API

| Méthode | Route | Rôle |
|---|---|---|
| `PUT` | `/api/delivery/drivers/apply` | soumettre / corriger la candidature (+ véhicule) |
| `GET` | `/api/delivery/drivers/me` | état complet du dossier (statut, documents, niveau, score) |
| `PATCH` | `/api/delivery/drivers/me` | modifier uniquement les champs autorisés par le statut |
| `POST` | `/api/delivery/drivers/me/documents` | déposer un document (multipart) |
| `GET` | `/api/delivery/drivers/me/documents?docId=` | URL signée temporaire de **son** document |
| `DELETE` | `/api/delivery/drivers/me/documents?docId=` | retirer un document encore en attente |
| `GET` | `/api/delivery/admin/drivers` | lister les dossiers (+ compteurs) |
| `GET` | `/api/delivery/admin/drivers/[id]` | dossier détaillé |
| `PATCH` | `/api/delivery/admin/drivers/[id]` | décision : examiner / approuver / corriger / refuser / suspendre |
| `GET` | `/api/delivery/admin/drivers/[id]/documents` | documents (+ `?docId=` → URL signée admin) |
| `PATCH` | `/api/delivery/admin/drivers/[id]/documents` | valider / refuser un document |

### Interface

- `/driver-space` – présentation + formulaire de candidature + dépôt des documents.
- `/driver-dashboard` – statut du dossier, niveau, score, disponibilité, documents.
- `/admin` → onglet **Livreurs** – examen des dossiers et vérification document par document.

### Documents : stockage privé

- Bucket **privé** `driver-documents` (créé automatiquement au premier dépôt, `public: false`).
- Chemin cloisonné : `drivers/{driverId}/{typeDocument}-{timestamp}.{ext}` ; le nom de fichier
  d'origine n'est **jamais** utilisé.
- Types acceptés : JPEG, PNG, WEBP, PDF — 5 Mo maximum (politique centralisée dans
  `DELIVERY_CONFIG.driverOnboarding`).
- Aucune URL publique : l'accès se fait par URL signée de **60 secondes**, après vérification
  du propriétaire (livreur) ou du rôle administrateur.
- Aucune policy RLS publique n'est nécessaire : les écritures passent par le service role côté
  serveur, et la RLS protège les accès directs depuis un client Supabase.

### Règles de statut appliquées côté serveur

- Un livreur non approuvé (`pending`, `under_review`, `rejected`, `suspended`, `expired`) est
  inéligible aux missions — vérifié par `isDriverActiveForMissions()` **et** par la RLS SQL.
- Modifier un document d'un livreur **approuvé** le replace en `under_review` : ses documents ne
  sont plus couverts par la vérification précédente.
- Un livreur **suspendu** ne peut plus déposer de documents (traitement par le support).
- Le refus et la suspension **exigent un motif** (`review_note`), affiché au livreur.
- La validation document par document ne change **jamais** le statut du livreur : l'approbation
  reste une décision humaine (aucune approbation automatique).
- Le compteur de suspensions et le score sont tenus par le serveur ; le livreur n'a **aucun**
  droit d'écriture sur `driver_scores`.

---

## 8. Missions / expéditions (Phase 3)

### Modèle

Une **mission** (`delivery_orders`) = une expédition pour **un vendeur** d'**une commande**.
Une commande multi-vendeurs produit donc plusieurs missions, une par vendeur (§6).

Toutes les données sont des **snapshots figés** à la création : adresse de collecte (point du
vendeur), adresse de livraison, informations du colis, montants. Un trigger SQL interdit toute
modification de ces colonnes dès que la mission quitte le statut `created` (§7).

### Calcul du prix (serveur uniquement)

1. Vérification de la commande (propriété, statut `pending`/`confirmed`).
2. Détermination du vendeur (et du montant produit via `order_items → products`).
3. Vérification des options du vendeur : mode activé, couverture (locale/nationale/internationale),
   pays explicitement actif.
4. Résolution du point de collecte et de la ligne tarifaire (zone + mode, sinon tarif général).
5. `computeDeliveryFee()` : 5 modèles possibles. Si le prix n'est pas calculable (modèle
   « distance » sans distance, partenariat non configuré, ou modèle devis) → **livraison sur
   devis** : `requires_quote = true`, **l'expédition n'est pas confirmable**.
6. Seuil de livraison offerte du vendeur appliqué.
7. `splitDeliveryAmounts()` : `productAmount`, `deliveryFee`, `platformFee`, `sellerAmount`,
   `driverAmount`. La part du livreur n'est **jamais** acquise à la création (§21).

### Journal d'événements immuable (§27)

- `delivery_events` est **append-only** : un trigger refuse `UPDATE` et `DELETE` pour tout le
  monde, y compris le service role. Aucun événement n'est jamais modifié ni supprimé.
- Chaque événement porte : type, date, acteur, mission, commande, statut avant/après, source,
  métadonnées, et une localisation si disponible.
- Le **changement de statut et l'écriture de l'événement** sont réalisés dans **une seule
  transaction** par la fonction `public.delivery_apply_transition(...)`, avec un **verrou
  optimiste** (`p_expected_status`) : deux requêtes concurrentes ne peuvent pas appliquer la
  même transition (base de la protection contre les doubles actions, §33).

### Actions disponibles en Phase 3

| Action | Qui | Conditions |
|---|---|---|
| `confirm` | vendeur, IBXpress | statut `created`, tarif validé (pas de devis en attente) |
| `cancel` | acheteur (avant attribution), vendeur (jusqu'à attribution), IBXpress | transitions autorisées uniquement |
| `validate_quote` | vendeur, IBXpress | statut `created`, montant > 0 |

Le rôle de l'appelant est **déduit du serveur** (propriété de la commande, de la boutique, de la
fiche livreur) : aucun paramètre de requête n'accorde de droit.

### Routes API

| Méthode | Route | Rôle |
|---|---|---|
| `GET` | `/api/delivery/missions?scope=buyer\|seller\|all` | liste + événements regroupés |
| `POST` | `/api/delivery/missions` | créer une expédition |
| `GET` | `/api/delivery/missions/[id]` | détail + journal (acheteur, vendeur, livreur, admin) |
| `POST` | `/api/delivery/missions/[id]/actions` | `confirm` / `cancel` / `validate_quote` |

### Interface

- `/deliveries` – suivi côté acheteur (liste, journal, annulation).
- `/seller-dashboard` → onglet **Livraisons** – création, confirmation, devis, annulation, journal.

---

## 9. Attribution et acceptation d'un livreur (Phase 4)

### Modèle retenu

La mission confirmée passe en `waiting_for_driver`. Elle est **proposée à tous les livreurs
éligibles** ; **le premier qui accepte l'emporte**. L'atomicité est garantie par un **verrou de
ligne** (`SELECT ... FOR UPDATE`) : deux livreurs ne peuvent jamais obtenir la même mission.

### Recherche des livreurs (§11)

`listDriverMissions()` filtre les missions ouvertes mission par mission :

1. statut `waiting_for_driver` **et** aucun livreur attribué ;
2. éligibilité recalculée depuis la base (`checkDriverEligibility`) : compte **approuvé**,
   disponible, capacité du niveau non saturée, zone autorisée, valeur et poids du colis dans les
   limites du niveau, produits fragiles réservés aux niveaux habilités, pays identique ;
3. classement : **distance réelle** si connue (Phase 8), sinon **proximité approximative**
   (même ville → même zone → autre), puis capacité restante, puis performance, puis ordre stable.

Le livreur ne voit **jamais** une mission pour laquelle il n'est pas éligible.

Cas particulier (§6/§20.5) — **délai de reprise de 24 h** : une mission que **ce** livreur a
libérée ou refusée reste affichée dans sa liste (elle existe toujours, un autre livreur peut la
prendre) mais son acceptation est refusée pendant 24 h. Le champ `retakeBlockedUntil` renvoyé
par l'API porte la date limite calculée en base, et la fenêtre d'acceptation l'explique.

### Masquage avant acceptation (§12)

| Visible avant acceptation | Masqué avant acceptation |
|---|---|
| zone / ville, adresse (sans coordonnées exactes) | téléphone et nom des contacts |
| rémunération, poids, valeur déclarée, fragilité | instructions d'accès (collecte et livraison) |
| niveau de risque calculé | contenu déclaré du colis |
| numéro de commande | coordonnées GPS précises (arrondies) |

### Acceptation atomique (RPC `delivery_accept_mission`)

Dans **une seule transaction** :
1. verrou de la mission + contrôle du statut et de l'absence de livreur ;
2. verrou de la fiche livreur : **approuvé**, **disponible**, niveau connu ;
2 bis. **délai de reprise** (§6/§20.5) : refus si **ce** livreur a refusé ou libéré cette
   mission il y a moins de 24 h — erreur `RETAKE_TOO_SOON|<epoch>` traduite en **409**
   « Reprise possible à partir du … » ;
3. capacité **recalculée depuis la base** (nombre de missions réellement en cours) puis
   plafonds `max_parcel_value` et `max_weight_kg` du niveau ;
4. `waiting_for_driver → driver_assigned` (événement `DRIVER_ASSIGNED`) puis
   `driver_assigned → driver_accepted` (événement `DRIVER_ACCEPTED`) : le journal reste fidèle
   à la machine d'état §17 ;
5. proposition enregistrée (`delivery_offers`, statut `accepted`) pour le taux d'acceptation §10 ;
6. `delivery_refresh_driver_load()` recalcule la charge du livreur.

Tout échec métier renvoie un message préfixé `CONFLIT_LIVRAISON:` que l'API traduit en **409**
avec un texte lisible (mission déjà prise, capacité atteinte, compte non approuvé...).

### Routes API

| Méthode | Route | Rôle |
|---|---|---|
| `GET` | `/api/delivery/driver/missions` | missions disponibles (masquées) + en cours |
| `POST` | `/api/delivery/driver/missions/[id]/respond` | `{ action: "accept" \| "decline", reason? }` |

### Interface

`/driver-dashboard` → panneau **Missions de livraison** : missions disponibles (rémunération,
poids, valeur, risque, accepter/refuser) et missions en cours (détails complets + journal).

---

## 10. Code de collecte et preuves (Phase 5)

### Principe (§13)

> « Le vendeur ne doit pas simplement cliquer "remis". »

1. Le livreur accepte la mission → un **code de 6 chiffres** est généré automatiquement.
2. Le **vendeur** l'affiche dans son onglet Livraisons et le **dicte** au livreur.
3. Le livreur se déclare en route puis arrivé, puis **saisit le code**.
4. Code valide → `driver_arrived_pickup → pickup_verification → picked_up` (deux étapes de la
   machine d'état §17, journalisées : `PICKUP_CONFIRMED` puis `PACKAGE_PICKED_UP`).

### Sécurité des codes (§33)

| Exigence | Mise en œuvre |
|---|---|
| jamais stocké en clair | `code_hash` (HMAC-SHA256) + `code_cipher` (AES-256-GCM) |
| non devinable | `crypto.randomInt` sur alphabet numérique, 6 chiffres |
| à usage unique | `consumed_at` posé à la validation, réutilisation refusée |
| expiration | `expires_at` (collecte : 24 h, livraison : 2 h) |
| anti-force brute | `attempts` + `max_attempts` (5) persistés à chaque échec, tentative journalisée |
| pas de fuite au livreur | le champ `code` n'est renvoyé que par la route vendeur/IBXpress |
| atomicité | `delivery_verify_code()` : verrou mission + verrou code, une seule transaction |

La clé provient de `DELIVERY_CODE_SECRET`. **Sans ce secret, les codes sont désactivés** (503)
plutôt que faiblement protégés.

### Preuves de collecte (§14, §19)

- Types : photo du colis, photo de l'emballage, poids relevé, numéro de colis, signature.
- **Aucune photo n'est obligatoire par défaut.** Elle devient exigée au-delà d'une valeur
  déclarée (`DELIVERY_CONFIG.proof.pickup.photoRequiredAboveValue`), jamais en dessous.
- Fichiers dans un bucket **privé** (`delivery-proofs`), chemins
  `deliveries/{mission}/{type}-{horodatage}.{ext}`, formats JPEG/PNG/WEBP, 5 Mo max.
- `delivery_proofs` est **append-only** : une preuve ne peut être ni modifiée ni supprimée.
- Consultation par URL signée temporaire (5 minutes), après contrôle d'accès serveur.

### Routes API

| Méthode | Route | Qui |
|---|---|---|
| `GET` | `/api/delivery/missions/[id]/pickup-code` | vendeur / IBXpress (génère si nécessaire) |
| `POST` | `/api/delivery/missions/[id]/pickup-code` | vendeur / IBXpress (régénère) |
| `GET` | `/api/delivery/missions/[id]/proofs` | acheteur, vendeur, livreur assigné, IBXpress |
| `POST` | `/api/delivery/driver/missions/[id]/progress` | livreur (`en_route`, `arrived_pickup`) |
| `POST` | `/api/delivery/driver/missions/[id]/proofs` | livreur (multipart) |
| `POST` | `/api/delivery/driver/missions/[id]/pickup-code` | livreur (saisie du code) |

---

## 11. Suivi de position des livreurs (Phase 6)

### Principes retenus (§15, §16, §34)

1. **Aucune collecte hors mission** : une position n'est enregistrée que si la mission
   est **active** et appartient au livreur appelant (RPC `delivery_record_location`).
   L'application livreur arrête la lecture de position dès qu'il n'y a plus de mission
   en cours et affiche « Aucune mission en cours : votre position n'est ni lue ni
   enregistrée. ».
2. **Minimisation** : latitude/longitude, précision, vitesse et cap facultatifs ;
   **un intervalle minimal** (`minIntervalSeconds`) et **un plafond de points par
   mission** (`maxPointsPerMission`) sont appliqués côté base — un point trop récent
   est refusé (`throttled`).
3. **Position arrondie pour tout le monde sauf l'administration** : l'acheteur et le
   vendeur reçoivent une position arrondie à `sharedPrecisionDegrees` (~550 m), **sans**
   vitesse ni cap. La position exacte n'est renvoyée qu'à l'administration
   (`includeExact`), pour traiter un incident.
4. **Conservation limitée** : `delivery_purge_locations()` supprime les points au-delà
   de `retentionDays` (90 par défaut). À planifier (pg_cron ou tâche planifiée) :
   `SELECT public.delivery_purge_locations();`
5. **Le serveur ne force jamais la permission système** : l'application avertit,
   retente (`clientRetryAttempts`), puis déclare l'indisponibilité.

### Chaîne §16 (localisation perdue)

1. l'application livreur affiche **« La localisation est requise pour cette mission. »** ;
2. elle tente une récupération explicite (`clientRetryAttempts` tentatives) ;
3. si l'échec persiste, `POST /api/delivery/driver/missions/{id}/location`
   (`unavailable: true`) déclenche, **dans une seule transaction** :
   événement `LOCATION_UNAVAILABLE`, incident `location_unavailable`
   (`responsible_party = 'unknown'` — aucune culpabilité automatique, §23),
   passage de la mission en `location_status = 'unavailable'` et **blocage des
   nouvelles missions** du livreur ;
4. l'interface livreur affiche le blocage, invite à rétablir la localisation et
   indique qu'un incident a été signalé au support ;
5. le rétablissement (`unavailable: false`) exige qu'un point valide soit réellement
   obtenu par l'appareil, mais **ce point n'est pas stocké** ; le blocage est levé.

Le contrôle du blocage est effectué **côté serveur** avant toute acceptation
(`assertDriverLocationAvailable`) et la liste des missions disponibles est vide tant
que le blocage est actif — l'interface ne peut pas le contourner.

> Précision honnête : ce contrôle de **politique** est appliqué dans la couche API, tandis
> que la RPC `delivery_accept_mission` reste le garant des **invariants d'intégrité**
> (double acceptation, approbation, capacité, plafonds). Un appel direct à la RPC avec la
> clé service-role contournerait le blocage de localisation : c'est volontaire et documenté
> ici, aucune autre voie d'accès n'existe dans l'application.

### Routes API

| Route | Rôle |
|---|---|
| `POST /api/delivery/driver/locations` | Enregistre un point (mission active uniquement) |
| `POST /api/delivery/driver/missions/{missionId}/location` | Déclare l'indisponibilité ou le rétablissement |
| `GET /api/delivery/missions/{missionId}/location` | Suivi (arrondi) pour acheteur/vendeur/livreur, exact pour l'admin |

### Interface

- `DriverLocationTracker` (tableau de bord livreur) : état du suivi, dernière
  transmission, avertissement §16, bouton **Rétablir la localisation**.
- `MissionTrackingIndicator` (suivi acheteur) : phrase de suivi + lien vers la **zone
  approximative**. Les coordonnées exactes ne sont jamais affichées.

---

## 12. Code de livraison et preuve de livraison (Phase 7)

### Principe (§18)

1. Dès que le colis est pris en charge (`picked_up`), un **code de livraison** unique est
   généré côté serveur (6 chiffres, `crypto.randomInt`), **jamais stocké en clair**
   (empreinte HMAC + chiffrement authentifié, comme le code de collecte).
2. Ce code est lisible **par l'acheteur** (c'est lui qui le donne au livreur, §18) et par
   IBXpress pour le support — **jamais par le livreur, jamais par le vendeur**.
3. Le livreur signale son arrivée (`driver_arrived_delivery`), saisit le code du client :
   `delivery_verification` → `delivered` (transition atomique via `delivery_verify_code`,
   `delivered_at` posé en base). Les événements `DELIVERY_CODE_VERIFIED` puis `DELIVERED`
   sont journalisés.
4. Code **à usage unique**, expirant (`ttlMinutesByPurpose.delivery`), compteur de
   tentatives persisté : au-delà du maximum, le code est verrouillé et doit être régénéré.

### Progression du livreur (étendue en Phase 7)

`POST /api/delivery/driver/missions/{id}/progress` accepte désormais :
`en_route`, `arrived_pickup`, `in_transit`, `arrived_delivery`. Aucune de ces étapes ne
remplace un code : la collecte exige le code du vendeur, la remise exige celui du client.

### Preuve de livraison (§19)

- Aucune photo n'est obligatoire par défaut (`DELIVERY_CONFIG.proof.delivery.photoRequired = false`) ;
  le code reste la preuve principale.
- Fenêtre de dépôt décidée **par le serveur** (`isProofWindowOpen`) : de la prise en charge
  jusqu'à `afterDeliveryWindowMinutes` (120 min par défaut) après la livraison.
- Types acceptés : `delivery_photo`, `signature`, `package_number`, `other` — bucket privé,
  dossier de preuve **immuable**, consultation par URL signée.

### Routes

| Route | Rôle |
|---|---|
| `GET/POST /api/delivery/missions/{missionId}/delivery-code` | Code côté acheteur (génération/régénération) |
| `POST /api/delivery/driver/missions/{missionId}/delivery-code` | Saisie du code par le livreur |
| `POST /api/delivery/driver/missions/{missionId}/proofs` | Preuves (collecte, puis livraison) |

---

## 13. Distance et cartographie (Phase 8)

### Abstraction `MapsProvider` (§4)

`app/lib/delivery/maps/` :

| Fichier | Rôle |
|---|---|
| `types.ts` | Contrat : `geocode`, `reverseGeocode`, `estimateRoute` |
| `geo.ts` | Géométrie pure : `haversineKm`, `straightLineEstimate` (étiqueté `straight_line`) |
| `googleMapsProvider.ts` | Adapter Google Maps Platform (Geocoding + Routes API) |
| `index.ts` | Sélection du fournisseur + `describeMapsStatus()` |

- Provider actif : `DELIVERY_MAPS_PROVIDER` (`google` | `none`, défaut `none`).
- Clé : `GOOGLE_MAPS_API_KEY` — **variable serveur**, jamais `NEXT_PUBLIC_*`. Si elle est
  absente, `configured = false` et **aucune requête réseau** n'est émise.
- Sans fournisseur : estimation **à vol d'oiseau × 1,4** (facteur de détour) et durée
  déduite de `averageSpeedKmh`, toujours présentée comme estimation. Jamais un faux itinéraire.

### Règle §7 : aucun recalcul silencieux

- `POST /api/delivery/missions/{id}/distance` (vendeur/admin) calcule et **mémorise**
  `distance_km` + `duration_minutes` et journalise `DISTANCE_ESTIMATED` avec sa nature
  (`route` ou `straight_line`).
- La route **refuse** (`409`) dès que l'expédition est confirmée : un montant déjà réglé
  par l'acheteur ne change pas parce qu'un nouveau calcul est disponible.
- Si le tarif est « par distance » et que le prix n'était pas calculable, l'expédition
  reste en **devis** : le vendeur valide le montant via l'action existante.

---

## 14. Rémunération du livreur (Phase 9)

### Ce qui est fait — et ce qui n'est PAS fait

> **Aucun escrow n'est simulé.** IBXpress n'intègre aucun prestataire de paiement à ce
> stade : le système enregistre l'**éligibilité** et l'**état** de la rémunération du
> livreur, et n'enregistre un « versé » qu'après un **versement réellement effectué**
> (référence obligatoire). Les routes renvoient explicitement
> `payoutProviderConfigured: false`.

### Cycle (§21)

| Étape | État | Déclencheur |
|---|---|---|
| Livraison confirmée | `pending` | `delivery_sync_driver_earning` (appelée à la validation du code client) |
| Délai de sécurité écoulé (`holdHours`, 24 h) | `available` | `delivery_release_driver_earning` |
| Versement réel enregistré | `paid` | `delivery_mark_driver_earning_paid` (référence obligatoire) |
| Enquête / examen | `withheld` | `delivery_withhold_driver_earning` (**motif écrit obligatoire**) |

- La rémunération n'est **jamais** disponible avant une livraison effective
  (`EARNING_HOLD_PERIOD`, `DELIVERY_NOT_COMPLETED`).
- Une dérogation administrative est possible mais **exige un motif** journalisé.
- Le livreur ne peut **rien** modifier : lecture seule de ses gains.

### Routes

| Route | Rôle |
|---|---|
| `GET /api/delivery/drivers/me/earnings` | Gains du livreur (attente / disponible / versé / retenu) |
| `GET /api/delivery/admin/payouts` | Vue administration (filtre `?status=`) |
| `POST /api/delivery/admin/payouts` | `release` \| `mark_paid` \| `withhold` |

### Interface

- `DriverEarningsPanel` (espace livreur) : cumuls + détail, texte expliquant le délai de
  sécurité et le rôle du prestataire.
- `AdminPayoutsPanel` (onglet **Rémunérations**) : mise à disposition, dérogation motivée,
  enregistrement d'un versement réel, retenue motivée.

---

## 15. Tests (§38)

Exécution : `npm run test` → **252 tests, 0 échec**.

Couvert automatiquement (domaine pur) :

| Exigence §38 | Test |
|---|---|
| Livreur non approuvé ne peut pas accepter | `eligibility.test.ts` |
| Livreur suspendu ne peut pas accepter | `eligibility.test.ts` |
| Colis trop cher → mission non proposée | `eligibility.test.ts` |
| Mauvais code refusé / code réutilisé refusé (règles) | `stateMachine.test.ts` (transitions exigeant un code) |
| Commande déjà livrée impossible à modifier | `stateMachine.test.ts` |
| Changement de statut non autorisé rejeté | `stateMachine.test.ts` |
| Vendeur ne peut pas imposer le `sellerId` d'un autre | `validation.test.ts` |
| Frais de livraison non libérés avant la condition prévue | `config.test.ts` (§21) |
| Tarif non calculable → devis, expédition bloquée | `pricing.test.ts`, `config.test.ts` |
| Aucun tarif partenaire inventé | `pricing.test.ts` |
| Un dossier doit passer par l'examen avant approbation | `driverWorkflow.test.ts` |
| Un livreur non approuvé n'est jamais « actif pour missions » | `driverWorkflow.test.ts` |
| Dépôt de documents bloqué pendant une suspension | `driverWorkflow.test.ts` |
| Modification d'un document d'un livreur approuvé → re-vérification | `driverWorkflow.test.ts` |
| Candidature incomplète (véhicule, conditions, documents) refusée | `driverWorkflow.test.ts` |
| Formats et taille de fichiers refusés si non conformes | `driverDocuments.test.ts` |
| Chemin de stockage cloisonné par livreur, extension déduite du MIME | `driverDocuments.test.ts` |
| Refus / suspension sans motif rejetés | `driverValidation.test.ts` |
| Un acheteur ne peut pas confirmer ni fixer un prix | `missionPermissions.test.ts` |
| Une livraison sur devis non validé n'est pas expédiable | `missionPermissions.test.ts` |
| Annulation refusée selon l'acteur et l'état | `missionPermissions.test.ts` |
| Colis annexe : mode sans expédition refusé à la création | `missionValidation.test.ts` |
| Actions de mission invalides rejetées | `missionValidation.test.ts` |
| Contacts et instructions masqués avant acceptation | `missionVisibility.test.ts` |
| Coordonnées GPS arrondies avant acceptation | `missionVisibility.test.ts` |
| Niveau de risque (valeur, poids, fragilité) | `missionVisibility.test.ts` |
| Proximité : même ville, puis même zone, puis autre | `missionAssignment.test.ts` |
| La distance réelle reste prioritaire sur la proximité | `missionAssignment.test.ts` |
| Un livreur inéligible ne passe jamais devant | `missionAssignment.test.ts` |
| Code consommé / expiré / verrouillé refusé | `codePolicy.test.ts` |
| Photo exigée seulement au-dessus du seuil de valeur | `codePolicy.test.ts` |
| Formats/taille des preuves contrôlés, chemin cloisonné | `codePolicy.test.ts` |
| Code jamais stocké en clair, empreinte déterministe | `deliveryCodeCrypto.test.ts` |
| Code restituable au vendeur (chiffrement authentifié) | `deliveryCodeCrypto.test.ts` |
| Charge chiffrée altérée → indéchiffrable | `deliveryCodeCrypto.test.ts` |
| Position hors bornes / précision inutilisable refusée | `locationPolicy.test.ts` |
| Vitesse incohérente refusée (anti-spoof basique) | `locationPolicy.test.ts` |
| Localisation absente pendant mission détectée (§16) | `locationPolicy.test.ts` (`isTrackingLost`) |
| Indisponibilité déclarée prioritaire sur la fraîcheur | `locationPolicy.test.ts` |
| Livreur bloqué (localisation indisponible) identifié | `locationPolicy.test.ts` |
| Coordonnées arrondies avant partage, vitesse/cap exclus | `locationPolicy.test.ts` |
| Conservation limitée : date de purge et détection | `locationPolicy.test.ts` |
| Preuve de livraison refusée hors fenêtre (§19) | `deliveryCode.test.ts` |
| Durée du code de livraison plus courte que la collecte | `deliveryCode.test.ts` |
| La livraison exige un code (`delivery_verification → delivered`) | `deliveryCode.test.ts` |
| Distance orthodromique plausible et bornée | `maps.test.ts` |
| Estimation de repli **toujours** étiquetée `straight_line` | `maps.test.ts` |
| Sans clé serveur, aucun fournisseur déclaré configuré | `maps.test.ts` |
| Fournisseur demandé sans clé → repli, jamais de faux itinéraire | `maps.test.ts` |
| Rémunération non disponible avant livraison effective | `payoutPolicy.test.ts` |
| Délai de sécurité respecté, dérogation motivée exigée | `payoutPolicy.test.ts` |
| Versement impossible sans référence réelle | `payoutPolicy.test.ts` |
| Retenue impossible sans motif écrit | `payoutPolicy.test.ts` |
| Cumuls de gains séparés (attente/disponible/versé/retenu) | `payoutPolicy.test.ts` |
| Un livreur d'équipe non actif n'est jamais assigné (§22) | `sellerDriverPolicy.test.ts` |
| Un livreur d'équipe ne reçoit que des missions du vendeur, mode équipe | `sellerDriverPolicy.test.ts` |
| Aucune étape de code n'est opérable par le vendeur | `sellerDriverPolicy.test.ts` |
| Aucun devis ni suivi partenaire n'est inventé sans API (§31) | `partners.test.ts` |
| Partenaire non déployé → explicitement non configuré | `partners.test.ts` |
| Aucune responsabilité automatique sur un incident (§23, §24) | `casePolicy.test.ts` |
| Responsabilité refusée sans preuve **et** décision écrite | `casePolicy.test.ts` |
| Retour : aucun saut d'étape du workflow §25 | `casePolicy.test.ts` |
| Litige : décision écrite obligatoire pour résoudre/rejeter | `casePolicy.test.ts` |
| Point relais : validation, rattachement, message de retrait (§32) | `pickupPointPolicy.test.ts` |

**Non couvert automatiquement à ce stade** (nécessite une base de données et/ou une session
authentifiée) — à traiter ultérieurement : double acceptation atomique, validation des codes
en base, isolation RLS vendeur A / vendeur B, **isolation RLS entre deux livreurs**, propriété
des URL signées de documents, visibilité des missions par livreur, **refus serveur d'une
position hors mission active**, **création de l'incident §16 et blocage du livreur**,
**idempotence de `delivery_sync_driver_earning`**, **hold period en base**, **isolation
`delivery_payouts` entre deux livreurs**. Ces tests devront s'exécuter contre un projet
Supabase de test.

---

## 16. Limites connues (à ne pas oublier)

- **Le parcours de livraison est complet de bout en bout** (acceptation → collecte → transit →
  remise avec code client → livraison). Le livreur **propre au vendeur** (§22, Phase 10) et les
  **transporteurs externes/partenaires** (§31, Phase 11) ne sont pas encore implémentés :
  le mode existe en base, mais aucune mission ne peut être confiée à une équipe du vendeur.
- **Aucun prestataire de paiement n'est intégré** : les rémunérations sont enregistrées
  (`pending` → `available` → `paid`) et un « versé » exige une référence réelle. Il n'existe
  aucun escrow, aucun virement automatique, aucune intégration Mobile Money.
- **Cartographie** : sans `GOOGLE_MAPS_API_KEY` côté serveur, la distance est une estimation
  à vol d'oiseau (× 1,4) clairement étiquetée. Aucune carte interactive n'est affichée dans
  l'interface (le suivi acheteur fournit un lien externe vers la zone approximative).
- **`DELIVERY_CODE_SECRET` est obligatoire** pour les codes de collecte **et de livraison** :
  sans lui, aucune livraison ne peut être validée (503 explicite, jamais de code faible).
- **Phase 3 n'ouvre que les modes nécessitant une mission** : `ibxpress_driver`,
  `seller_driver`, `external_carrier`. `seller_pickup` (retrait chez le vendeur) ne crée pas
  d'expédition et `pickup_point` attend la Phase 13.
- **Aucun flux de commande réel n'alimente encore la création d'expédition** : le panier et
  `my-orders` restent simulés. Les écrans de livraison affichent donc une liste vide tant
  qu'aucune commande réelle n'existe dans `public.orders`.
- **Aucune tâche planifiée (cron) ne marque encore les documents comme expirés.** La date
  d'expiration est saisie, stockée et affichée ; le passage automatique en statut `expired` est à
  prévoir.
- **Notifications (§35)** : la cloche et la page `/notifications` sont
  opérationnelles (notifications **in-app** dérivées du journal immuable).
  **L'e-mail, le SMS et le push restent « non configurés »** tant que les clés
  serveur ne sont pas fournies (voir §19) : aucun envoi n'est simulé — le statut
  est `skipped` avec un motif lisible.
- Le bucket Storage `driver-documents` est créé automatiquement au premier dépôt ; le projet
  Supabase doit disposer d'un quota de stockage disponible.
- Les routes API nécessitent `SUPABASE_SERVICE_ROLE_KEY` : sans elle, elles renvoient `500`
  et l'interface bascule en **mode local** explicitement affiché.
- Les grilles tarifaires ne sont volontairement pas lisibles publiquement (pas de policy
  `SELECT` pour l'acheteur) : l'exposition au moment du choix de livraison se fera via une
  route serveur filtrée en Phase 3.
- Le dossier `server/` (Express) reste un mock non fonctionnel (il importe un dossier `src/`
  inexistant) : il n'est pas utilisé par le système de livraison.
- `prisma/schema.prisma` n'est pas à jour par rapport aux nouvelles tables SQL (il n'est pas
  utilisé par l'application) — à synchroniser si Prisma est adopté plus tard.

---

## 17. Feuille de route

| Phase | Contenu |
|---|---|
| 1 ✅ | Modèles de données, rôles, configuration vendeur |
| 2 ✅ | Inscription / vérification des livreurs (`pending → under_review → approved`) |
| 3 ✅ | Création d'une livraison IBXpress (missions + journal immuable) |
| 4 ✅ | Attribution et acceptation atomique d'un livreur |
| 5 ✅ | Code de collecte à usage unique + preuve de collecte |
| 6 ✅ | Suivi de position pendant la mission (§15, §16, §34) |
| 7 ✅ | Code de livraison + preuve de livraison |
| 8 ✅ | Distance / cartographie (`MapsProvider`) et règle de non-recalcul (§7) |
| 9 ✅ | Rémunération du livreur (`pending → available → paid`, sans escrow simulé) |
| 10 ✅ | Livreurs de l'équipe du vendeur (§22 : équipe, assignation, étapes opérées) |
| 11 ✅ | Transporteurs externes (`DeliveryProvider` + adapter manuel, §31) |
| 12 ✅ | Incidents, retours et litiges (§23 à §26) |
| 13 ✅ | Points relais (§32 : catalogue, rattachement, retrait par code de livraison) |
| 14 ✅ | Notifications (§35 : in-app réel, e-mail/SMS/push si clés serveur fournies) |
| 15 ✅ | Administrateurs de la plateforme (§30 : table dédiée, niveaux, audit, garde-fous) |

### Détail des phases 10 à 13 (ce qui est réellement en place)

**Phase 10 – livreurs du vendeur (§22)** : table `seller_delivery_drivers`
(RLS : chaque vendeur ne voit que son équipe), routes `GET/POST/PATCH
/api/delivery/seller/drivers` et `POST /api/delivery/missions/{id}/assign-driver`
(`assign` / `operate`). Le trigger `delivery_orders_check_seller_driver` garantit
en base : **mode `seller_driver`**, **même vendeur**, **livreur actif**. Ces
livreurs n'ont aucun compte et ne touchent jamais le réseau IBXpress
(`driver_id` reste NULL). Interface : `SellerDeliveryTeamPanel` et
`SellerTeamAssignment`.

**Phase 11 – transporteurs (§31)** : `DeliveryProviderAdapter` (`getQuote`,
`createShipment`, `cancelShipment`, `trackShipment`, `getShipmentStatus`) avec
**un seul adapter réel : `manual`**. Toute autre valeur renvoie
`configured = false` → **503 explicite**, aucune donnée fabriquée. Tables
`delivery_providers` et `delivery_provider_shipments` ; le vendeur saisit le
devis, la référence et le statut réels. **Interfaces** : onglet admin
**Transporteurs** (catalogue, activation/désactivation, mention explicite
« adapter absent ») et `SellerCarrierPanel` côté vendeur (saisie du devis réel).

**Phase 12 – incidents / retours / litiges (§23 à §26)** : tables
`delivery_returns`, `delivery_disputes`, `delivery_dispute_notes` (append-only).
Aucun responsable n'est désigné automatiquement : `responsible_party` reste
`unknown` tant que le support n'a pas écrit une décision **et** fourni un
élément vérifiable. Routes `GET/POST /api/delivery/missions/{id}/cases` (toute
partie concernée : acheteur, vendeur, livreur assigné) et
`GET/POST /api/delivery/admin/cases` (décisions). **Interfaces** : onglet admin
**Incidents & litiges** et panneau `MissionIssuePanel` intégré au suivi acheteur,
au tableau de bord vendeur et à l'espace livreur.

**Phase 13 – points relais (§32)** : table `pickup_points` + rattachement
`delivery_orders.relay_point_id` (trigger : mode `pickup_point`, point **actif**
uniquement). Le retrait utilise le **code de livraison** de l'acheteur (§18) :
un seul code, aucune duplication. Le mode `pickup_point` est désormais accepté à
la création d'expédition. Routes : `GET/POST /api/delivery/admin/pickup-points`,
`POST /api/delivery/missions/{id}/relay`. **Interface** : onglet admin
**Points relais** (création, modification, horaires, capacité, statut).

---

## 18. Inscription et orientation des comptes (§34)

La page `/register` a été complétée pour couvrir le parcours réel de la
plateforme :

| Champ | Règle |
|---|---|
| Nom complet | obligatoire (3 caractères minimum) |
| E-mail | format vérifié, doublon signalé explicitement |
| Téléphone | facultatif mais recommandé ; 8 à 15 chiffres — il sert de **contact de livraison** |
| Rôle | `buyer`, `seller` ou `delivery_driver` (jamais `admin` : non auto-attribuable) |
| Mot de passe | 6 caractères minimum, confirmation vérifiée, indicateur de robustesse |
| Conditions | acceptation **obligatoire** des conditions d'utilisation et de la politique de confidentialité |

- Le téléphone et le rôle sont écrits dans `public.profiles` (RLS
  `profiles_update_own`), uniquement lorsqu'une session existe.
- **Confirmation d'e-mail** : si Supabase exige la confirmation, aucune session
  n'est ouverte — la page affiche alors un écran dédié avec **renvoi de l'e-mail**
  au lieu de rediriger l'utilisateur vers une page vide.
- **Orientation** après inscription : acheteur → `/dashboard`, vendeur →
  `/seller-space` (dossier à compléter), livreur → `/driver-dashboard` (espace
  dédié : statut du dossier, documents, missions, gains).

### Correction importante (redirection par rôle)

Avant, **la connexion renvoyait tout le monde vers `/dashboard`** : un livreur
inscrit n'atteignait donc jamais son espace. Deux corrections :

1. `resolveUserLanding()` (dans `app/lib/supabaseAuth.js`) lit le rôle dans
   `public.profiles`, **complète le profil depuis les métadonnées du compte** si le
   rôle n'y a pas été écrit (cas fréquent : Supabase exige la confirmation de
   l'e-mail, donc aucune session n'existait au moment de l'inscription), puis
   renvoie le chemin de l'espace correspondant.
2. `/login` (email **et** Google) l'utilise ; en cas d'échec (mode local sans
   Supabase) il retombe sur `/dashboard` — jamais d'écran vide.

Accès à la page dédiée : liens **« Espace livreur »** et **« Notifications »**
ajoutés aux raccourcis du profil et au pied de page, en plus du bouton
« Mon espace livreur (missions, gains, documents) » de `/driver-space`.

> Vérification rapide : `select id, email, role, phone from public.profiles where email = 'votre@email';`
> Si `role` reste `buyer` sur un compte livreur créé avant cette correction, la
> première connexion le corrige automatiquement à partir des métadonnées du compte.

---

## 19. Notifications (Phase 14, §35)

### Principe : dérivées du journal, jamais dupliquées

`materializeNotifications()` lit `delivery_events` (journal **immuable**, §27) et crée
les notifications correspondantes. La contrainte
`UNIQUE (user_id, channel, notification_type, event_id)` rend l'opération
**idempotente** : un événement ne produit jamais deux fois la même notification, et
aucune logique métier n'est dupliquée.

### Couverture §35 (18 types)

| Public | Notifications |
|---|---|
| Acheteur | commande confirmée, livreur trouvé, mission acceptée, colis récupéré, livreur arrivé, livré, retour, incident |
| Vendeur | nouvelle commande, livreur assigné, livreur arrivé, colis récupéré, livré, retour, incident |
| Livreur | nouvelle mission, localisation requise, rémunération enregistrée, rémunération disponible, incident |

Les événements techniques (`LOCATION_UPDATED`, `STATUS_CHANGED`, `DISTANCE_ESTIMATED`…)
ne génèrent **aucune** notification.

### Canaux : aucun faux envoi

| Canal | Réalité |
|---|---|
| `in_app` | **toujours actif** : la notification est la ligne en base (cloche + page `/notifications`) |
| `email` | actif **uniquement** si `RESEND_API_KEY` + `NOTIFICATION_EMAIL_FROM` sont définis côté serveur |
| `sms` | actif **uniquement** si `NOTIFICATION_SMS_WEBHOOK_URL` est défini |
| `push` | actif **uniquement** si `NOTIFICATION_PUSH_WEBHOOK_URL` est défini |

Sans configuration : statut `skipped` + motif explicite (`Canal e-mail non configuré…`).
Un `provider_reference` n'est stocké que si le prestataire a **réellement accepté**
l'envoi. Les clés sont **serveur uniquement** (jamais `NEXT_PUBLIC_*`).

### Consentement et conservation (§34)

- `notification_preferences` : consentement **par canal**, modifiable depuis
  `/notifications`. Une préférence refusée → statut `skipped` (`preference_disabled`).
- `delivery_purge_notifications()` : purge des notifications au-delà de 180 jours
  (à planifier comme la purge des positions).

### Routes et interface

| Route | Rôle |
|---|---|
| `GET /api/notifications` | matérialise depuis le journal puis renvoie liste + non-lues + état des canaux |
| `POST /api/notifications` | `{ action: "mark_read" }` ou `{ action: "preference", channel, enabled }` |

`NotificationsBell` (compteur réel dans la barre de navigation) et page
`/notifications` (détail, marquage lu, canaux).

> Limite assumée : la matérialisation a lieu **à la lecture** (et lors de la validation
> d'un code de livraison). Un envoi e-mail/SMS/push immédiat sans passage de
> l'utilisateur nécessitera une **tâche planifiée** appelant `materializeForUser`.

---

## 20. Administrateurs de la plateforme (Phase 15, §30)

### Table dédiée : `public.admins`

Jusqu'ici, « administrateur » se déduisait de `profiles.role = 'admin'`. La table
`public.admins` devient la **source de vérité** et permet de **nommer / révoquer** :

| Colonne | Rôle |
|---|---|
| `user_id` | compte concerné (unique) |
| `level` | `owner`, `admin`, `operations`, `support`, `finance` |
| `permissions` | permissions explicites en plus de celles du niveau |
| `is_active`, `granted_at/by`, `revoked_at/by`, `notes` | traçabilité complète |

- Un trigger **synchronise `profiles.role`** : administrateur actif ⇒ `admin`,
  sortie de la table ⇒ retour à `buyer` (un compte ne peut pas garder un rôle admin
  sans ligne active).
- La migration **reprend les comptes déjà administrateurs** (`role = 'admin'` ou
  l'e-mail de référence historique) au niveau `owner` : personne ne perd l'accès.
  **Aucun administrateur n'est inventé.**

### Garde-fous (appliqués côté serveur, testés)

1. Impossible de se **révoquer soi-même**.
2. Le **dernier propriétaire** ne peut ni être révoqué ni rétrogradé.
3. Impossible de nommer ou de modifier un niveau **supérieur au sien**.
4. Seul un propriétaire peut nommer un autre propriétaire.
5. La personne ciblée doit **avoir un compte** (`profiles`) — IBXpress ne crée pas
   de compte à sa place.

Permissions : `platform.manage`, `admins.manage`, `drivers.review`, `payouts.manage`,
`cases.manage`, `partners.manage`, `pickup_points.manage`.

### Journal d'audit

`admin_audit_log` (**append-only** : trigger bloquant UPDATE/DELETE) enregistre
acteur, action (`admin_granted` / `admin_updated` / `admin_revoked`), cible et
métadonnées. Purge fournie : `admin_purge_audit()` (730 jours par défaut).

### Routes et interface

| Route | Rôle |
|---|---|
| `GET /api/admin/team` | liste, propriétaires actifs, journal, **mon accès** (niveau + permissions) |
| `POST /api/admin/team` | `grant` \| `update` \| `revoke` (permission `admins.manage` requise) |

`getAdminContext()` (serveur) lit la table `admins` et renvoie niveau + permissions ;
`isAdminUser()` en découle, donc **toutes les routes admin existantes** en bénéficient.
Interface : onglet admin **Administrateurs** (`AdminTeamPanel`).

### Amorçage du tout premier administrateur

Tant qu'aucun administrateur n'existe, la page `/admin` est inaccessible. Deux cas :

- un compte porte déjà `role = 'admin'` (ou l'e-mail `admin@ibxpress.com`) → la
  migration 26 le reprend automatiquement en `owner` ;
- sinon, une seule requête à exécuter dans Supabase SQL Editor :

```sql
insert into public.admins (user_id, email, full_name, level, is_active, notes)
select id, email, full_name, 'owner', true, 'Amorçage initial'
  from public.profiles
 where email = 'ton@email';   -- ← remplace par TON adresse
```

Ensuite, tout se fait depuis l'interface : nominer, changer de niveau, révoquer.
| 8 | Distance / tarification + abstraction `MapsProvider` |
| 9 | Rémunération du livreur (`DRIVER_EARNING_PENDING → AVAILABLE`) |
| 10 | Livreurs propres aux vendeurs (`seller_delivery_drivers`) |
| 11 | Transporteurs externes / partenaires (`DeliveryProvider` + adapters) |
| 12 | Retours, incidents, litiges |
| 13 | Points relais (`pickup_points`) |



## 21. Commandes réelles (migration 27)

### Le constat qui a déclenché cette étape

Avant la migration 27, **la plateforme ne créait aucune commande** :

- le panier du site vivait uniquement dans le `localStorage` du navigateur ;
- le bouton « Passer la commande » **n'appelait rien** (aucun `onClick`) ;
- la page « Mes commandes » affichait **trois commandes fictives codées en dur** ;
- la table `public.orders` existait mais **personne n'y écrivait**, et sa politique
  `orders_own` (portée `ALL`) autorisait en plus un client à insérer une commande avec un
  montant arbitraire.

### Ce qui a été mis en place

| Élément | Rôle |
|---|---|
| `public.order_items` | lignes réellement commandées — table **existante complétée** (voir ci-dessous) |
| `public.create_order(...)` | création **atomique** : commande + lignes + stock dans une seule transaction |
| Politiques `orders_own_read` / `orders_seller_read` / `orders_admin_read` | lecture seule côté client : l'acheteur voit ses commandes, le vendeur celles qui contiennent ses articles |
| `public.refresh_order_status()` + trigger | le statut de la commande suit l'avancement réel des expéditions |
| `POST /api/orders` | création par un utilisateur authentifié |
| `GET /api/orders` · `GET /api/orders/{id}` | suivi (acheteur propriétaire, vendeurs concernés, administration) |

### Alignement sur l'existant (important)

`prisma/sql/06_order_items.sql` créait **déjà** `public.order_items` avec
`id, order_id, product_id, quantity, unit_price, total_price`. La migration 27 **ne crée donc pas
une seconde table** : elle **complète** l'existante (`seller_id`, `product_name`, `currency`,
`created_at`), reprend les lignes déjà présentes, puis applique les contraintes.
Le nom d'API reste `lineTotal`, mappé depuis la colonne historique `total_price`.

Deux politiques héritées de la phase 1 ouvraient une écriture directe par le client
(`orders_own` et `order_items_own`, portée `ALL`) : elles sont remplacées par des politiques de
**lecture seule**, la création passant désormais par la fonction serveur.


### Règles de sécurité appliquées

1. **Aucun prix ni total n'est accepté depuis le client** : `create_order` relit `public.products`.
2. Le prix unitaire appliqué et le total sont **calculés en base** (jamais dans le navigateur).
3. Les produits sont relus **sous verrou de ligne** (`FOR UPDATE`) : pas de survente.
4. Un article inexistant, inactif ou en **stock insuffisant** fait échouer **toute** la commande.
5. L'**adresse de livraison** doit appartenir à l'acheteur.
6. Le stock est décrémenté et le compteur de ventes incrémenté dans la même transaction.
7. Les lignes de commande (`order_items`) ne sont **jamais** modifiables depuis un client : la
   fonction SQL est le seul écrivain.
8. **Aucun paiement n'est déclenché** : IBXpress n'a pas de prestataire branché. La commande reste
   « en attente » ; le suivi de livraison démarre quand le vendeur confirme une expédition.

### Côté interface

- **Panier du site** : le bouton « Passer la commande » appelle réellement l'API, signale les
  articles de démonstration de la vitrine (badge « Démo — non commandable »), vide le panier
  **uniquement** après confirmation du serveur, et affiche le numéro de commande. Non connecté →
  message explicite et lien vers la connexion.
- **`/my-orders`** : la page fictive a été remplacée par la **liste réelle** (`GET /api/orders`),
  avec statut, lignes, montants, état vide honnête et lien vers le suivi de livraison.
- **Application mobile** : catalogue réel → panier local → `POST /api/orders` (mêmes garanties) et
  nouvel écran « Mes commandes ».

> Limite assumée : la **vitrine du site** (accueil, catégories, fiches produit) reste alimentée par
> des données de démonstration (`app/lib/mockMarketplace.js`). Ces articles ne peuvent pas être
> commandés — l'interface le dit explicitement au lieu de simuler une commande. Migrer la vitrine
> vers `public.products` est un chantier distinct, à décider séparément.

---

## 19. Boutique du vendeur : vitrine et promotions partagées (migration 28)

### Le problème constaté

`app/my-shop/page.jsx` stockait toute la boutique (bannière, slogan, thème, photos, TikTok Live,
moyens de paiement, délais) et les promotions **dans le `localStorage` du navigateur** : aucune
table, aucune API. Conséquence : configuration perdue au vidage du cache, invisible depuis un autre
appareil, et impossible à exploiter par l'application mobile.

### Ce qui a été ajouté

| Objet | Rôle |
|---|---|
| `public.seller_shop_settings` | une ligne par vendeur (clé primaire = `seller_id`) : identité, thème, photos, paiements, délais, zones annoncées, seuil de livraison offerte |
| `public.seller_promos` | promotions `flash` / `coupon` / `bundle` : libellé, remise 1-100 %, code, commande minimum, produits concernés, date de fin, activation |
| `GET/POST /api/seller/shop` | lecture et enregistrement de la vitrine (créée à la volée si absente) |
| `GET/POST/DELETE /api/seller/promos` | liste, création, modification, suppression (ciblée par `?promoId=`) |

**Sécurité** : lecture publique (comme `seller_profiles` et `products`) pour que les acheteurs et
la boutique voient la vitrine ; **écriture réservée au vendeur propriétaire** (ou à l'administration).
Le `sellerId` est toujours déduit du jeton : une requête ne peut pas viser la boutique d'un autre
vendeur, et modifier/supprimer une promotion d'un autre vendeur renvoie `404`.

### Côté mobile

Le hub `/seller` de l'application (projet `IBSpressMobile`) expose une section **Boutique** avec
trois sous-onglets — *Vitrine*, *Promotions*, *Aperçu* — qui utilisent ces deux routes. La
configuration est donc **la même sur le site et sur l'application**.

> À faire (non automatisable ici) : `app/my-shop/page.jsx` continue d'utiliser le `localStorage`.
> Le branchement du site sur ces deux routes est volontairement laissé à une étape ultérieure pour
> ne pas modifier le comportement actuel de la page sans validation.

**MISE À JOUR — la page `/my-shop` est désormais branchée.** Elle charge la boutique et les
promotions depuis ces routes dès qu'un vendeur est connecté (`app/lib/seller/shopClient.js`),
et publie les enregistrements côté serveur :
- le `localStorage` est conservé comme **cache local** ; sans session, la page fonctionne comme
  avant et affiche un bandeau « Connectez-vous pour publier votre boutique » ;
- `featured` (produits mis en avant) et `collections` sont conservés en base grâce à la
  **migration 32** — sans ces colonnes, rebrancher la page les aurait fait disparaître ;
- la validation de `/api/seller/shop` est désormais **partielle** : seules les clés réellement
  envoyées sont écrites. C'est indispensable pour que le site et l'application mobile ne
  s'écrasent pas mutuellement (le site n'envoie pas `notes`, le mobile n'envoie pas
  `collections`). Six tests unitaires couvrent cette règle (`tests/seller/shopService.test.ts`).

### Vérification

```sql
-- les deux tables existent
select count(*) from public.seller_shop_settings;
select count(*) from public.seller_promos;

-- l'écriture est bien réservée au propriétaire
select policyname, cmd from pg_policies
 where tablename in ('seller_shop_settings','seller_promos');
```
Attendu : `select` publique + `ALL`/`INSERT/UPDATE/DELETE` liées au vendeur propriétaire.


