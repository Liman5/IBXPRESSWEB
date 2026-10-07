// =============================================================================
// SERVEUR DE DEVELOPPEMENT (MOCK) — NE PAS DEPLOYER
// -----------------------------------------------------------------------------
// Ce serveur ne parle PAS a Supabase : il rend des donnees de demonstration
// (paiements, retraits, utilisateurs admin). L'authentification reelle, les
// mots de passe et l'argent vivent dans l'application Next (`app/`) et dans
// Supabase Auth.
//
// GARDE-FOU : en production, ce serveur REFUSE de demarrer. Sans cela, ses
// routes de demonstration (mot de passe temporaire en clair, impersonation
// factice) pourraient se retrouver exposees sur Internet.
// =============================================================================
const isProduction =
  process.env.NODE_ENV === 'production' ||
  process.env.IBX_ALLOW_MOCK_SERVER !== '1' && process.env.VERCEL === '1';

if (process.env.NODE_ENV === 'production') {
  console.error(
    '[mock-server] Refus de demarrer : ce serveur de demonstration ne doit pas ' +
      'tourner en production. Utilisez l\'application Next (`npm run dev` / `npm run build`).',
  );
  process.exit(1);
}

void isProduction;

import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

import * as paymentService from '../src/services/paymentService.js';
import transactionsModule from '../src/data/transactions.js';
import usersRouter from './routes/adminUsers.js';

const app = express();
app.use(cors());
app.use(express.json());

// Simple health
app.get('/health', (req, res) => res.json({ ok: true, now: new Date().toISOString() }));

// Create a payment (buyer checkout)
app.post('/payments', async (req, res) => {
  const { sellerId, method, amount, customerInfo, meta } = req.body;
  const tx = await paymentService.createPayment({ sellerId, method, amount, meta, customerInfo });
  if (tx && tx.error) return res.status(500).json(tx);
  return res.status(201).json(tx);
});

// Update payment status (e.g., on webhook / manual)
app.post('/payments/:id/status', async (req, res) => {
  const { id } = req.params;
  const { status, sellerStripeAccount, sellerPayPalAccount } = req.body;
  const out = await paymentService.updatePaymentStatusAndHandlePayout({ transactionId: id, status, sellerStripeAccount, sellerPayPalAccount });
  if (out && out.error) return res.status(500).json(out);
  return res.json(out);
});

// Confirm delivery for a payment (admin/buyer action)
app.post('/payments/:id/confirm-delivery', async (req, res) => {
  const { id } = req.params;
  // optional body: by
  const by = req.body && req.body.by ? req.body.by : 'buyer';
  const out = await paymentService.markDeliveryAndTryProcess({ transactionId: id, by });
  if (out && out.error) return res.status(500).json(out);
  return res.json(out);
});

// Seller requests release for a payment
app.post('/payments/:id/release', async (req, res) => {
  const { id } = req.params;
  const by = req.body && req.body.by ? req.body.by : 'seller';
  const out = await paymentService.requestReleaseBySeller({ transactionId: id, by });
  if (out && out.error) return res.status(500).json(out);
  return res.json(out);
});

// Create withdrawal request
app.post('/withdrawals', async (req, res) => {
  const { sellerId, method, amount, payoutDetails } = req.body;
  const tx = await paymentService.createWithdrawalRequest({ sellerId, method, amount, payoutDetails });
  if (tx && tx.error) return res.status(500).json(tx);
  return res.status(201).json(tx);
});

// Get balances for seller
app.get('/sellers/:sellerId/balances', (req, res) => {
  const { sellerId } = req.params;
  const b = paymentService.getSellerBalances(sellerId);
  return res.json(b);
});

// List transactions for seller
app.get('/sellers/:sellerId/transactions', (req, res) => {
  const { sellerId } = req.params;
  const txs = transactionsModule.transactions.filter(t => t.sellerId === sellerId);
  return res.json(txs);
});

// Admin users (in-memory mock)
app.use('/api/admin/users', usersRouter);

// Global error handler - return JSON on errors
app.use((err, req, res, next) => {
  console.error('Server error:', err && err.stack ? err.stack : err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: err && err.message ? err.message : 'Internal Server Error' });
});

const PORT = process.env.PORT || 4001;
app.listen(PORT, () => console.log(`IBXpress payments mock server running on http://localhost:${PORT}`));
