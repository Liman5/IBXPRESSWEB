# IBX Wallet & Ledger — rapport de mise en œuvre

**Date** : 29 septembre 2026
**Périmètre** : site web IBXpress (`c:\IBXPRESSWEB`) **et** application mobile (`C:\IBSpressMobile`)
**Migration à exécuter** : `prisma/sql/65_wallet_ledger.sql` (après la `64_currency_rates.sql`)

---

## 1. Ce qui a été construit, en une phrase

Un **cœur financier** où l'argent ne peut pas être écrit : le solde est toujours
**calculé** à partir d'un **registre en double-entrée**, append-only, dont chaque
écriture est équilibrée, idempotente et traçable — et dont **aucune** interface,
**aucune** route et **aucun** administrateur ne peut modifier un montant en direct.

Le principe demandé est appliqué littéralement :

> « Aucun solde n'est modifiable directement. Toute variation d'argent passe par
> le Ledger. Le Ledger est append-only. »

**La garantie n'est pas une promesse de code : elle est dans le schéma.** Il
n'existe aucune colonne `balance` en base. Une requête du type
`UPDATE wallets SET balance = 5000000` ne peut pas exister : elle échouerait sur une
colonne inexistante.

---

## 2. Base de données — `prisma/sql/65_wallet_ledger.sql` (~1 750 lignes)

### 2.1 Tables créées

| Table | Rôle |
|---|---|
| `wallets` | Portefeuille logique : un par personne **et par type** (client, vendeur, livreur) + les comptes système (plateforme, frais) |
| `wallet_accounts` | Comptes du plan comptable : `available`, `pending`, `hold`, `dispute`, `reserve`, `fee`, `external`, `correction` |
| `ledger_transactions` | L'OPÉRATION (recharge, achat, retrait, litige, ajustement, correction…) |
| `ledger_entries` | Les ÉCRITURES comptables : `debit` / `credit`, **append-only** |
| `wallet_holds` | Réserves : retrait en cours, litige, réserve de remboursement |
| `wallet_withdrawals` | Demandes de retrait (référence, moyen, risque, ré-authentification, statut) |
| `withdrawal_attempts` | Chaque appel à un partenaire, échecs compris |
| `payment_intents` | Intention de paiement (recharge) — ne crédite rien |
| `payment_transactions` | Paiement encaissé chez le partenaire (référence unique) |
| `payment_webhooks` | **Tout** webhook reçu, valide ou non |
| `wallet_disputes` | Litiges financiers : montant gelé, répartition décidée |
| `wallet_adjustments` | Demandes d'ajustement (motif + double approbation) |
| `provider_accounts`, `provider_balances` | Comptes partenaires et soldes réels déclarés |
| `reconciliation_records` | Rapprochement registre ↔ partenaire (l'écart n'est jamais silencieux) |
| `risk_events` | Événements de risque (nouvelle destination, montant inhabituel…) |
| `wallet_audit_log` | Journal du moteur, append-only |

### 2.2 Les trois verrous structurels

1. **Append-only** — deux triggers refusent toute modification ou suppression
   d'une écriture ou d'une transaction postée. Une erreur se corrige par une
   **transaction de correction** (l'exacte inverse), jamais par une réécriture.
2. **Double-entrée** — `ledger_post()` refuse toute transaction dont
   `somme(débits) ≠ somme(crédits)`. La vérification est faite en base, pas
   seulement dans le code.
3. **Aucun droit d'écriture directe** — les tables du registre sont en RLS avec
   **zéro politique d'INSERT/UPDATE/DELETE** : un navigateur, même avec un jeton
   d'administrateur, ne peut pas poster une écriture. Seules les fonctions
   `SECURITY DEFINER` le peuvent, et elles sont réservées au `service_role`.

### 2.3 Fonctions serveur (RPC)

| Fonction | Ce qu'elle garantit |
|---|---|
| `wallet_for_user()` | Ouvre/retrouve un portefeuille — idempotent |
| `wallet_account()` | Compte d'un portefeuille, créé à la demande |
| `wallet_balances()` / `wallet_summary()` | **Calculent** les soldes depuis les écritures |
| `wallet_account_balance()` | Solde d'un compte (brique de tous les contrôles) |
| `ledger_post()` | La **seule** porte d'entrée de l'argent : équilibre + idempotence + devise |
| `wallet_deposit_topup()` | Recharge (après paiement vérifié) |
| `wallet_charge_order()` | Achat : client → vendeur **en attente** + commission |
| `wallet_release_sale()` | Livraison confirmée : en attente → disponible |
| `wallet_withdrawal_reserve()` | **Réserve** les fonds (refuse si solde insuffisant) |
| `wallet_withdrawal_settle()` | Payé (sortie) ou échoué (retour au disponible) |
| `wallet_dispute_open()` / `wallet_dispute_resolve()` | Gèle puis **répartit** — la somme des parts doit égaler le gel |
| `wallet_correction()` | Inverse une transaction, une seule fois |
| `wallet_adjustment_apply()` | Applique un ajustement **seulement** après approbation par un autre administrateur |

---

## 3. Soldes à plusieurs états (le point qui évite les malentendus)

L'interface ne montre jamais un chiffre unique. Chaque solde est présenté ainsi :

```
Total du portefeuille   500 000 FCFA
Disponible              320 000 FCFA   → retirable maintenant
En attente              150 000 FCFA   → ventes encaissées, débloquées après livraison
Bloqué                   30 000 FCFA   → réservé pour un retrait demandé
Litige                        0 FCFA   → gelé le temps d'une décision
```

Cycle normal d'une vente : `client paie` → `vendeur pending` → `livraison confirmée`
→ `vendeur available`. C'est ce qui rend les litiges propres : l'argent n'est jamais
détruit, seulement immobilisé, puis réparti (ex. `15 000 client / 5 000 vendeur`).

---

## 4. Code applicatif — web (`app/lib/wallet/`)

| Fichier | Contenu |
|---|---|
| `constants.ts` | Types de portefeuille, natures de compte, types d'opération, statuts, **plafonds** de retrait, seuils de risque, libellés français |
| `rules.ts` | **PUR, portable web + mobile** : `computeBalances()`, `validateWithdrawalRequest()`, `assessWithdrawalRisk()`, `buildIdempotencyKey()`, `maskDestination()`, `formatAmount()` |
| `ledger.ts` | **PUR** : constructions d'écritures (`buildPurchaseEntries`, `buildReleaseEntries`, `buildWithdrawalReserveEntries`, `buildDisputeSplitEntries`) + `assertEntriesBalanced()` (2ᵉ barrière avant la base) |
| `types.ts` | Formes exposées aux écrans + mappeurs |
| `walletService.ts` | Lecture : portefeuille, résumé, historique (part des comptes du portefeuille), retraits, litiges, compteurs |
| `walletFacade.ts` | Ce que les routes consomment (tableau de bord complet en un appel) |
| `withdrawalService.ts` | Demande de retrait : validation → risque → **réservation** → enregistrement |
| `withdrawalSettlement.ts` | Traitement du résultat (payé / échoué) et annulation |
| `adjustmentService.ts` | Ajustements : demande motivée, approbation par un **autre** admin, refus motivé |
| `paymentIntentService.ts` | Intentions de recharge |
| `paymentWebhookService.ts` | Webhooks : signature → référence → montant → devise → déjà traité → crédit |
| `webhook.ts` | Vérification HMAC (`timingSafeEqual`), normalisation du payload, sous-unités Paystack |
| `walletAudit.ts` | Journal + événements de risque + empreinte de requête (IP, appareil) |
| `walletGuards.ts` | Contrôle du portefeuille vendeur (compte approuvé) et de la propriété du portefeuille |

### 4.1 Routes API

| Route | Accès | Rôle |
|---|---|---|
| `GET /api/wallet` | connecté | Portefeuille client (+ vendeur si le compte vend), compteurs, intentions |
| `GET /api/wallet/dashboard?wallet=` | connecté | Soldes calculés, mouvements, retraits, litiges |
| `POST /api/wallet/topup` | connecté | Crée une **intention** de recharge (ne prélève rien) |
| `POST /api/wallet/withdrawals` | connecté | Demande de retrait (réservation immédiate) |
| `DELETE /api/wallet/withdrawals/{id}` | propriétaire | Annule une demande en attente (fonds rendus) |
| `POST /api/wallet/webhooks/{provider}` | **public signé** | Webhook partenaire : vérifié, conservé, idempotent |
| `GET /api/admin/wallet` | admin | Retraits en attente, ajustements, litiges, risque, audit, webhooks |
| `POST /api/admin/wallet/withdrawals/{id}` | admin | Marquer payé / en échec |
| `GET·POST /api/admin/wallet/adjustments` | admin | Lister / **déposer** une demande d'ajustement |
| `POST /api/admin/wallet/adjustments/{id}` | admin | Approuver (par un autre) ou refuser (motivé) |

### 4.2 Écrans

**Web — « Mon portefeuille » (`/wallet`)** : quatre cartes de solde, total, bascule
client/vendeur, onglets *Mouvements / Retraits / Litiges*, demande de retrait
(montant, moyen, destination, ré-authentification), recharge, annulation d'un
retrait en attente, rappel du principe de sécurité.

**Web — Administration → « Portefeuilles & registre »** : traitement des retraits
(risque affiché), approbation des ajustements (motif, demandeur, IP), litiges
ouverts, alertes de risque, webhooks reçus (signature valide ou non), journal.

**Mobile (`src/app/wallet.tsx`)** : mêmes informations et opérations, avec
`src/api/wallet.ts` (routes réelles du site, aucune inventée) et une entrée
« Portefeuille » dans les raccourcis du compte. Montants affichés en FCFA via
`formatPrice` du module de devise partagé.

---

## 5. Les dix règles, et où elles sont appliquées

| # | Règle | Mise en œuvre |
|---|---|---|
| 1 | Aucun solde modifiable directement | **Aucune colonne `balance`** ; soldes calculés par `wallet_summary()` |
| 2 | Toute variation passe par le Ledger | `ledger_post()` est la seule écriture possible |
| 3 | Registre append-only | Triggers `ledger_entries_immutable`, `ledger_transactions_protect` |
| 4 | Double-entrée | `ledger_post()` refuse un déséquilibre ; `assertEntriesBalanced()` côté TS |
| 5 | Aucun webhook cru sans vérification | Signature HMAC + référence connue + montant + devise + anti-doublon |
| 6 | Opérations idempotentes | `idempotency_key` unique partout ; `ledger_post` renvoie l'existant |
| 7 | Aucun admin ne crédite/débite en direct | `wallet_adjustments` + double approbation (contrainte `approved_by <> requested_by`) |
| 8 | Retraits : authentification forte + risque | Ré-authentification au-delà du plafond, score de risque, blocage **expliqué** |
| 9 | Chaque mouvement auditable | `wallet_audit_log` (immuable) + `ledger_*` + `risk_events` |
| 10 | Rapprochement avec les partenaires | `provider_balances` + `reconciliation_records` (écart jamais silencieux) |

### Autorisation par objet (le piège classique des API)

- L'identité vient **toujours du jeton**, jamais de l'URL : `GET /api/wallet` ne prend
  aucun identifiant en paramètre.
- La RLS filtre **ligne par ligne** (`owns_wallet()`) : on ne voit que ce qui touche
  son propre portefeuille — soldes, écritures, retraits, litiges.
- Les données de partenaire (`payment_transactions`, `payment_webhooks`) et les
  ajustements sont **réservés à l'administration**.
- Le portefeuille vendeur est refusé à un compte non vendeur (`walletGuards.ts` +
  contrôle dans la route du tableau de bord).

---

## 6. Validation exécutée

| Contrôle | Résultat |
|---|---|
| `npm run typecheck` (web) | **0 erreur** |
| `npm test` (web) | **443 / 443** — dont **21 nouveaux tests** dans `tests/wallet/` |
| `npx tsc --noEmit` (mobile) | **0 erreur** |
| `npx eslint` (fichiers mobiles touchés) | **0 erreur** |

**Trois défauts réels ont été trouvés par les tests et corrigés :**

1. une **nouvelle destination de retrait** ne pesait que 30 points (sous le seuil de
   vérification) → portée à **40** : elle déclenche désormais une revue. C'est le
   scénario d'attaque le plus courant (compte volé → numéro inconnu) ;
2. `formatAmount()` affichait « XOF », un code technique → affiche « **FCFA** » ;
3. un test de symétrie comparait l'**ordre** des lignes d'écriture au lieu des
   écritures elles-mêmes — corrigé côté test (le registre, lui, était correct).

---

## 7. À exécuter de votre côté

Dans l'éditeur SQL Supabase, **dans cet ordre** :

```
prisma/sql/63_currency_normalization.sql   (devise de référence FCFA)
prisma/sql/64_currency_rates.sql           (taux ajustables par l'administration)
prisma/sql/65_wallet_ledger.sql            (IBX Wallet & Ledger)  ← cette livraison
```

Sans la 65, l'application fonctionne : `/wallet` affiche « Le portefeuille n'est pas
encore disponible : exécutez la migration prisma/sql/65_wallet_ledger.sql ».

Vérifications utiles après exécution (requêtes fournies en fin de migration) :

1. **Le registre est-il équilibré ?** doit renvoyer `0` :
   chaque transaction doit avoir `somme(crédits) − somme(débits) = 0` ;
2. **Quels portefeuilles ont un solde non nul** (`wallet_summary`) ;
3. **D'où vient le solde d'un vendeur** (toute la vie du compte) ;
4. **Qui a crédité ce vendeur** (`wallet_adjustments` : demandeur, approbateur, motif).

---

## 8. Ce qui n'est **pas** fait — et pourquoi (à lire)

Je préfère l'écrire noir sur blanc plutôt que de laisser croire que tout est
opérationnel :

1. **Aucun argent réel ne circule.** Les connecteurs Paystack / Flutterwave
   (`app/lib/wallet/webhook.ts`) savent vérifier une signature et normaliser un
   événement, mais **aucune clé n'est configurée** : une recharge crée une
   *intention* et le déclare à l'utilisateur (« aucun montant n'a été prélevé »).
   Brancher un partenaire exige un compte marchand et un cadre juridique
   UEMOA/BCEAO — c'est une décision d'entreprise, pas une tâche de code.
   👉 **En attendant, le mode simulation (§9) permet de tester tout le cycle.**
2. **La vérification en deux étapes (2FA) n'est pas encore branchée.** Le champ
   `reauthenticated_at` existe, la règle « au-delà de 200 000 FCFA, ré-authentification
   obligatoire » est appliquée, mais l'écran se contente aujourd'hui d'une **case à
   cocher**. Il faut la remplacer par un vrai défi (code par e-mail/SMS ou
   application d'authentification) avant toute mise en production financière.
3. **Les retraits sont traités manuellement** par l'administration (marquer payé /
   échoué). C'est volontaire tant qu'aucun partenaire de décaissement n'est activé :
   cela évite d'automatiser une sortie d'argent sans contrôle.
4. **Le rapprochement n'est pas automatisé** : la table `reconciliation_records` et
   les requêtes de contrôle existent, mais aucune tâche planifiée ne compare encore
   notre registre au solde réel du partenaire. À brancher avec le partenaire.
5. **Le moteur n'encaisse toujours rien au moment de la commande** : le lien
   « commande payée → `wallet_charge_order()` » n'est pas encore appelé par le
   tunnel de commande existant (qui garde ses moyens de paiement actuels et le
   paiement à la livraison des frais, voir migration 62). Les fonctions serveur sont
   prêtes, l'appel reste à faire quand le paiement par portefeuille sera activé.

**Recommandation** : construire d'abord ce cœur (fait), brancher ensuite un
partenaire autorisé sur les *connecteurs* — le wallet, lui, n'aura pas à changer :
c'était exactement l'objectif de l'architecture demandée.

---

## 9. Mode SIMULATION (temporaire) — recharger et payer avant l'agrégateur

Sans agrégateur, impossible de recharger un solde réel : impossible donc de tester
le portefeuille. Ce mode le permet **sans introduire un second système** qu'il
faudrait jeter ensuite.

### Comment l'activer

```bash
# .env.local (serveur uniquement — jamais NEXT_PUBLIC_)
IBX_WALLET_SANDBOX=1
# Commission IBXpress sur une vente réglée par le portefeuille (0 = aucune)
IBX_WALLET_PLATFORM_FEE_PERCENT=0
```

Puis **redémarrer** le serveur Next. L'écran `/wallet` affiche un bandeau
« **Mode simulation actif** » et un bouton « **Créditer (test)** » ; le même bouton
existe sur mobile.

### Ce que la simulation ne fait PAS

- elle n'écrit **aucun solde** : elle appelle les **mêmes fonctions** que le réel
  (`wallet_deposit_topup`, `wallet_withdrawal_reserve` puis `settle`) — le registre
  reste équilibré, auditable, et il n'y a pas de code à jeter ;
- elle n'est **pas** accessible depuis le navigateur : la variable est serveur, et
  la route `POST /api/wallet/sandbox/deposit` répond **404** si elle est absente ;
- elle est **plafonnée** : 500 000 FCFA par opération, 1 000 000 FCFA par jour et
  par personne (une variable oubliée en production n'est donc pas une fabrique à
  argent) ;
- elle est **visible** : bandeau explicite côté web et mobile, et chaque mouvement
  porte `provider = 'sandbox'` + une référence `SIM-…`.

### Payer avec le solde (fonction réelle, pas simulée)

| Où | Action |
|---|---|
| `/wallet` (web et mobile) | Section « **Commandes à régler** » → bouton « **Payer avec mon solde** » (désactivé si le solde est insuffisant) |
| `POST /api/wallet/orders/{orderId}/pay` | Débite le client, crédite le vendeur **en attente**, constate la commission |
| `POST /api/wallet/webhooks/{provider}` | Crédite une recharge uniquement après vérification (signature, référence, montant, devise) |

Le livreur/vendeur est crédité **en attente** : les fonds sont débloqués après
confirmation de la livraison (`releaseOrderFunds`, à appeler depuis le flux de
livraison ; la fonction serveur est prête).

### Le retirer le jour du branchement (3 étapes)

1. **retirer la variable** `IBX_WALLET_SANDBOX` (ou la mettre à `0`) puis redémarrer :
   la route répond 404, les boutons disparaissent — aucun code à modifier ;
2. **lister** les mouvements simulés (requêtes fournies dans
   `prisma/sql/67_wallet_sandbox.sql`) ;
3. **les annuler par transaction de correction** (`wallet_correction`), jamais par
   suppression : le registre est append-only et l'histoire doit rester lisible.
   ⚠️ Une commande réelle réglée avec un solde simulé se **traite**, elle ne se
   corrige pas à l'aveugle — décision à documenter dans `wallet_adjustments`.

### Migrations ajoutées

| Fichier | Contenu |
|---|---|
| `66_wallet_payment_method.sql` | valeur d'enum `wallet` (fichier seul : `ALTER TYPE ADD VALUE`) |
| `67_wallet_sandbox.sql` | `orders.wallet_transaction_id`, `orders.paid_at`, marquage `sandbox`, requêtes de contrôle **et de purge** |
