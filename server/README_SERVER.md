Server mock pour IBXPRESS Payments (dev)

Prérequis
- Node.js (LTS recommandé)
- npm

Installation et démarrage (PowerShell)

```powershell
cd server
npm install
npm run start
```

Endpoints disponibles
- GET /health
- POST /payments  { sellerId, method, amount, customerInfo, meta }
- POST /payments/:id/status { status, sellerStripeAccount, sellerPayPalAccount }
- POST /withdrawals { sellerId, method, amount, payoutDetails }
- GET /sellers/:sellerId/balances
- GET /sellers/:sellerId/transactions

Notes
- Ce serveur est un mock pour le développement front-end. En production, remplacez les adapters mock par les SDKs officiels et persistez les transactions dans une base sécurisée.
