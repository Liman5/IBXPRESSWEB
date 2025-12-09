IBXPRESS — Spécification et implémentation (front-end mock)

But
----
Ce dossier contient une implémentation frontend-side / mock du système de paiements décrit dans le plan. Elle fournit :

 Un serveur mock (optionnel)
 ---------------------------
 Un petit serveur Express mock a été ajouté dans le dossier `server/` pour faciliter l'intégration front-end lors du développement. Il expose des endpoints simples (GET balances, GET transactions, POST payments, POST withdrawals).

 Pour le lancer :

 ```powershell
 cd server
 npm install
 npm run start
 ```

 Le composant `DashboardPayments.jsx` essaie automatiquement de récupérer les soldes et transactions depuis `http://localhost:4000` si tu passes la prop `sellerId` et si la prop `payments` n'est pas fournie.

Remarques importantes
---------------------
- Ceci est une implémentation côté client / mock pour faciliter le développement UI et les flows. Elle n'est pas sécurisée pour la production.
- En production, ces fonctions doivent être déplacées côté serveur (API REST/GraphQL) avec une vraie base de données et les SDKs officiels (Stripe, PayPal, providers locaux comme TMoney/Moov/Wave/Flutterwave, etc.).

Comment utiliser (exemples)
--------------------------
Exemples d'appel (Node.js ou dans le backend) :

const paymentService = require('./src/services/paymentService');

// créer un paiement (buyer paye)
const tx = await paymentService.createPayment({ sellerId: 'seller_1', method: 'Stripe', amount: 1000, customerInfo: { /* ... */ } });

// quand livraison confirmée
await paymentService.updatePaymentStatusAndHandlePayout({ transactionId: tx.id, status: 'completed', sellerStripeAccount: 'acct_...' });

// créer une demande de retrait
const w = await paymentService.createWithdrawalRequest({ sellerId: 'seller_1', method: 'Local', amount: 500, payoutDetails: { bankAccount: '...' } });

Extensibilité
------------
- Remplacer les adaptateurs mock dans `src/services/paymentService.js` par les SDKs réels (stripe, @paypal/checkout-server-sdk, etc.).
- Ajouter un backend pour persister dans une vraie DB et sécuriser les clés et webhooks.
