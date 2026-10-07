1. Je donnerais un nom précis au système

Je ne l'appellerais pas simplement wallet.

IBX Wallet & Ledger

avec :

Wallet = compte financier logique de l'utilisateur.
Ledger = registre immuable de tous les mouvements.
Payment Engine = communication avec Paystack/Flutterwave/autres PSP.
Settlement Engine = rapprochement avec les fonds réellement disponibles chez les partenaires.
Withdrawal Engine = gestion des retraits.
Dispute/Refund Engine = litiges et remboursements.
Risk Engine = détection et blocage des opérations suspectes.

Cela permet d'avoir une architecture beaucoup plus solide.

2. Tout le monde possède un wallet

Je ne créerais pas des systèmes complètement différents.

Je créerais un même moteur de wallet, avec différents types de comptes.

IBX Wallet
│
├── CUSTOMER_WALLET
│
├── SELLER_WALLET
│
├── COURIER_WALLET
│
├── PLATFORM_WALLET
│
├── FEE_WALLET
│
└── HOLD / ESCROW ACCOUNTS

Mais les règles changent selon le type.

Client

Peut :

recharger ;
acheter ;
recevoir un remboursement ;
utiliser son solde ;
demander un retrait selon les règles applicables.
Vendeur

Peut :

recevoir les fonds de ses commandes ;
voir son solde disponible ;
voir les fonds en attente ;
recevoir des remboursements/ajustements ;
demander un retrait.
Livreur

Peut :

recevoir ses frais de livraison ;
voir son solde disponible ;
demander un retrait.
Platform

Compte interne réservé au système :

commissions IBS Press ;
frais ;
ajustements autorisés.

Le compte plateforme ne doit jamais être manipulable par un administrateur ordinaire.

3. Le point le plus important : ne jamais faire ceci

Je veux que ce soit interdit dans ton architecture :

UPDATE wallets
SET balance = 5000000
WHERE user_id = ...

Même pour un administrateur.

Parce qu'un jour, quelqu'un fera une erreur.

Ou une API sera compromise.

Ou un compte admin sera volé.

Et tu pourrais avoir :

2 000 FCFA → 2 000 000 FCFA.

À la place, le solde est calculé à partir du Ledger.

4. Le Ledger devient la source de vérité

Exemple.

Un utilisateur recharge 10 000 FCFA.

On crée une transaction :

TX-000001

type: DEPOSIT
wallet: USER-123
amount: +10 000
currency: XOF
status: POSTED
provider: PAYSTACK
provider_reference: xxx
created_at: ...

Puis il achète un produit à 2 000 :

TX-000002

type: PURCHASE
wallet: USER-123
amount: -2 000
order: ORD-9842
status: POSTED

Solde :

10 000 - 2 000 = 8 000 FCFA

Personne ne tape "8 000" dans le wallet.

Le système le déduit des transactions.

5. Et je pousserais même plus loin : double-entry ledger

Pour un système financier sérieux, je recommande un ledger à double entrée.

Par exemple :

Client paie 2 000 FCFA.

On ne fait pas simplement :

Client -2 000

On enregistre deux écritures équilibrées :

CLIENT_WALLET       -2 000
SELLER_PENDING      +2 000

Total :

-2 000 + 2 000 = 0

Plus tard, lorsque la commande est validée :

SELLER_PENDING      -2 000
SELLER_AVAILABLE    +2 000

Et si IBS Press prend 100 FCFA :

SELLER_AVAILABLE    -2 000
SELLER_NET          +1 900
PLATFORM_FEES       +100

Ainsi, chaque mouvement doit être équilibré.

C'est beaucoup plus difficile à falsifier.

6. Les soldes doivent avoir plusieurs états

Ne montre pas simplement :

Solde : 150 000 FCFA

Pour un vendeur, je mettrais :

Solde total          500 000 FCFA

Disponible           320 000 FCFA
En attente            150 000 FCFA
Bloqué / litige        30 000 FCFA
Pourquoi ?

Parce que si une commande de 50 000 FCFA vient d'être payée, l'argent ne doit pas forcément devenir immédiatement retirable.

Exemple :

Client paie
     ↓
50 000
     ↓
SELLER_PENDING
     ↓
Livraison
     ↓
Confirmation
     ↓
SELLER_AVAILABLE

C'est exactement ce qui va t'aider pour les litiges.

7. Le système de litige devient beaucoup plus propre

Supposons :

Commande = 20 000 FCFA

Client paie.

CLIENT
-20 000

SELLER_PENDING
+20 000

Le vendeur expédie.

Le client ouvre un litige.

Le système peut alors faire :

SELLER_PENDING
      ↓
DISPUTE_HOLD

L'argent n'est pas détruit.

Il est simplement bloqué.

Puis :

Litige gagné par l'acheteur
DISPUTE_HOLD
      ↓
CUSTOMER_REFUND

Le client récupère son droit au remboursement.

Litige gagné par le vendeur
DISPUTE_HOLD
      ↓
SELLER_AVAILABLE
Décision partagée

Exemple :

20 000 FCFA :

Acheteur : 15 000
Vendeur  : 5 000

Le Ledger peut enregistrer exactement cette répartition.

8. Les retraits doivent être un système séparé

Un vendeur possède :

320 000 FCFA disponibles

Il demande :

Retirer 100 000 FCFA

Le système ne fait pas :

balance = balance - 100000

Il crée :

WITHDRAWAL_REQUEST
100 000 FCFA
status = PENDING

Puis le système réserve les fonds :

AVAILABLE
320 000

WITHDRAWAL_HOLD
100 000

RESTANT DISPONIBLE
220 000

Ensuite le Payment Engine demande le paiement au partenaire.

Lorsque le partenaire confirme :

WITHDRAWAL
SUCCESS

Sinon :

WITHDRAWAL
FAILED

et les 100 000 retournent au disponible.

9. Très important : idempotence

C'est une protection extrêmement importante.

Imagine que l'API du PSP répond mal.

IBS Press envoie :

Retirer 100 000.

Le serveur ne reçoit pas la réponse.

Il pense :

« Ça n'a pas marché. »

Il recommence.

Sans protection, tu pourrais envoyer :

100 000
100 000

au lieu de :

100 000

Donc chaque opération financière doit posséder une clé unique :

idempotency_key

Exemple :

WD-USER123-20260929-00001

Si la même opération arrive deux fois :

Le système reconnaît que c'est la même opération et ne la traite qu'une fois.

10. Les webhooks des PSP ne doivent jamais être crus aveuglément

C'est également essentiel.

Le PSP dit :

Payment successful.

IBS Press ne doit pas simplement faire :

if webhook:
   balance += amount

Il faut :

vérifier la signature du webhook ;
vérifier le provider ;
vérifier la référence ;
vérifier le montant ;
vérifier la devise ;
vérifier le statut ;
vérifier que la transaction existe ;
vérifier qu'elle n'a pas déjà été traitée ;
enregistrer l'événement ;
seulement ensuite poster la transaction.

Les API et intégrations externes sont justement une surface d'attaque importante ; OWASP recommande notamment de traiter les API tierces avec méfiance et de contrôler strictement authentification, autorisation et données reçues.

11. Même les administrateurs ne doivent pas pouvoir modifier un solde

Ça, je veux vraiment le mettre au centre.

Un administrateur devrait pouvoir :

voir

mais pas :

modifier directement.

Par exemple :

Admin
  ↓
Demande d'ajustement
  ↓
Motif obligatoire
  ↓
Montant
  ↓
Justification
  ↓
Deuxième approbation
  ↓
Ledger transaction

Et tout est enregistré :

admin_id
timestamp
IP
device
reason
old_state
new_state
approval_id
transaction_id

Donc si quelqu'un demande :

« Qui a crédité ce vendeur de 50 000 FCFA ? »

Tu peux retrouver exactement qui, quand, pourquoi et par quelle opération.

12. Sécurité des comptes

Pour les utilisateurs ordinaires :

mot de passe hashé avec un algorithme moderne ;
sessions sécurisées ;
refresh token protégé ;
rate limiting ;
détection de connexions inhabituelles ;
MFA/2FA pour les opérations sensibles.

Pour les vendeurs :

2FA obligatoire pour retrait/changement des coordonnées de paiement ;
re-authentification avant retrait important.

Pour les administrateurs :

MFA obligatoire.

Et idéalement :

Admin login
     ↓
Password
     +
Authenticator / passkey
     ↓
Admin dashboard

La BCEAO définit elle-même l'authentification forte autour d'au moins deux facteurs parmi connaissance, possession et caractéristique personnelle.

13. Protection contre le vol de compte

Imagine qu'un pirate vole le mot de passe d'un vendeur.

Il ne devrait pas pouvoir immédiatement :

changer le numéro Mobile Money → son numéro
retirer 500 000 FCFA.

Je mettrais :

Changement du compte de retrait
             ↓
MFA
             ↓
Confirmation email/SMS
             ↓
Période de sécurité
             ↓
Contrôle risque
             ↓
Retrait autorisé

Et pour un gros retrait :

Risk Score
     ↓
LOW      → automatique
MEDIUM   → vérification supplémentaire
HIGH     → blocage temporaire + review
14. Protection contre les attaques API

Ton backend doit avoir une autorisation à plusieurs niveaux.

Un utilisateur ne doit jamais pouvoir faire :

GET /api/wallet/USER-456

simplement parce qu'il connaît l'ID.

OWASP classe justement le Broken Object Level Authorization parmi les principaux risques des API : connaître/modifier un identifiant ne doit jamais suffire pour accéder à l'objet d'un autre utilisateur.

Donc :

User A
   ↓
GET wallet A
   ✓

User A
   ↓
GET wallet B
   ✗ 403

Et même chose pour :

commandes ;
retraits ;
litiges ;
transactions ;
vendeurs ;
documents ;
comptes bancaires.
15. La base de données

Je ferais notamment quelque chose comme :

wallets
wallet_accounts
ledger_transactions
ledger_entries
payment_intents
payment_transactions
payment_webhooks
orders
order_payments
refunds
disputes
holds
withdrawals
withdrawal_attempts
provider_accounts
provider_balances
settlements
reconciliation_records
risk_events
audit_logs
admin_actions

Et surtout :

ledger_entries

qui devient quasiment append-only.

Une transaction financière postée ne doit pas être supprimée.

Si erreur :

❌ modifier l'ancienne transaction

mais :

✅ créer une transaction corrective.

16. Exemple d'erreur

Supposons :

+10 000 FCFA

Mais tu découvres qu'il fallait seulement créditer :

+8 000 FCFA

Tu ne modifies pas :

+10 000

Tu ajoutes :

Correction
-2 000

Historique :

Recharge                 +10 000
Correction                -2 000
────────────────────────────────
Solde                     8 000

L'histoire ne disparaît jamais.

C'est extrêmement important pour les audits et les litiges.

17. Et il faut un système de réconciliation

C'est probablement l'un des éléments les plus importants de tout ton projet.

Tous les jours, IBS Press compare :

Notre Ledger
Total attendu chez Provider A
= 15 400 000 FCFA
Provider
Solde réellement disponible
= 15 400 000 FCFA

Résultat :

DIFFÉRENCE = 0

Excellent.

Mais si :

IBS Press : 15 400 000
Provider  : 15 250 000

DIFFÉRENCE : -150 000

🚨

Le système doit déclencher une alerte.

On ne laisse jamais une différence financière silencieuse.

18. Je séparerais aussi l'argent par fonction

Même si tout passe par les mêmes partenaires, ton Ledger doit distinguer :

CUSTOMER FUNDS
SELLER FUNDS
COURIER FUNDS
PLATFORM FEES
REFUND RESERVE
WITHDRAWAL HOLD
DISPUTE HOLD

Ça permet de savoir à tout moment :

« Cette somme appartient à qui ? »

et

« Pourquoi cette somme n'est-elle pas encore disponible ? »

19. Architecture globale IBS Press

Je vois quelque chose comme ceci :

                         IBX PRESS
                            │
                     ┌──────┴──────┐
                     │ API / AUTH  │
                     └──────┬──────┘
                            │
                    ┌───────▼────────┐
                    │ WALLET ENGINE  │
                    └───────┬────────┘
                            │
                 ┌──────────▼──────────┐
                 │   DOUBLE-ENTRY      │
                 │      LEDGER          │
                 └──────────┬──────────┘
                            │
       ┌────────────┬───────┼────────┬────────────┐
       ▼            ▼       ▼        ▼            ▼
   Payments      Orders   Refunds  Disputes   Withdrawals
       │
       ▼
┌─────────────────────────────┐
│ PAYMENT / PSP CONNECTORS    │
│ Paystack / Flutterwave / ...│
└──────────────┬──────────────┘
               │
               ▼
        Argent réel chez
        partenaires autorisés

Et autour :

             ┌───────────────┐
             │ RISK ENGINE   │
             └───────────────┘

             ┌───────────────┐
             │ AUDIT ENGINE  │
             └───────────────┘

             ┌───────────────┐
             │ RECONCILIATION│
             └───────────────┘
20. Le principe de sécurité absolu

Je résumerais le protocole IBS Press en 10 règles inviolables :

Aucun solde n'est modifiable directement.
Toute variation d'argent passe par le Ledger.
Le Ledger est append-only.
Toutes les transactions financières sont double-entry.
Aucun webhook PSP n'est accepté sans vérification.
Toutes les opérations sont idempotentes.
Aucun admin ne peut créditer/débiter directement un wallet.
Les retraits nécessitent authentification forte + contrôles de risque.
Chaque mouvement est auditable.
Le Ledger IBS Press est réconcilié avec les fonds réellement disponibles chez les partenaires.

C'est cette architecture qui fait que même si quelqu'un obtient un accès partiel à l'application, il ne devrait pas pouvoir simplement changer 2 000 en 2 000 000.

Et la sécurité ne s'arrête pas à la base : chiffrement en transit et au repos, gestion des secrets hors du code, séparation des privilèges, sauvegardes chiffrées, tests de restauration, monitoring, alertes et tests de pénétration doivent compléter le dispositif. OWASP recommande notamment une autorisation explicite par fonction et objet, la limitation des ressources, une configuration sécurisée et une protection forte de l'authentification.

Une dernière chose importante

Je ne mettrais pas encore ce système directement en production financière. L'architecture peut être construite maintenant, mais la partie où IBS Press reçoit, conserve, rembourse et permet de retirer des fonds doit être branchée sur un partenaire autorisé et validée juridiquement pour le Togo/UEMOA. La BCEAO encadre précisément ces services.

En revanche, le moteur Wallet + Ledger peut être conçu dès maintenant. C'est même préférable : on construit d'abord un cœur financier propre, puis on branche les agrégateurs derrière lui. Ainsi, si demain tu changes de Paystack à Flutterwave ou ajoutes un autre PSP, le wallet IBS Press ne change pas : seul le connecteur de paiement change.