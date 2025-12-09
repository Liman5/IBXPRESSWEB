import { createNewTransaction, updateTransactionStatus, getTransactionsBySeller } from '../data/transactions.js';
import { markDeliveryConfirmed, markPaymentReleased, getTransactionById } from '../data/transactions.js';
import { pushAudit } from './audit.js';
import { createPaymentRecord } from './paymentModel.js';

// Mock adapters: remplacer par appels réels aux SDKs (Stripe, PayPal, providers locaux)
const adapters = {
  Stripe: {
    async charge(customerInfo, amount, meta) {
      // Simule un appel vers Stripe
      return { ok: true, providerId: `stripe_${Date.now()}` };
    },
    async transferToSeller(stripeAccountId, amount) {
      // Simule un transfert via Stripe Connect
      return { ok: true, transferId: `tr_${Date.now()}` };
    },
  },
  PayPal: {
    async charge(customerInfo, amount, meta) {
      return { ok: true, providerId: `paypal_${Date.now()}` };
    },
    async payoutToSeller(paypalAccount, amount) {
      return { ok: true, payoutId: `payout_${Date.now()}` };
    },
  },
  Local: {
    async charge(localMethod, amount, meta) {
      // Stocke les fonds dans le wallet interne (simulé)
      return { ok: true, providerId: `local_${Date.now()}` };
    },
  },
};

/**
 * createPayment
 * - crée un enregistrement transactionnel (status pending)
 * - appelle le provider (mocké) pour initier le paiement si nécessaire
 * - retourne l'objet transaction
 */
async function createPayment({ sellerId, method, amount, type = 'payment', meta = null, customerInfo = null }) {
  try {
    // enregistre en base (ou store) comme pending
    const tx = createNewTransaction({ sellerId, type, method, amount, status: 'pending', meta });

    // appeler provider si nécessaire
    if (method === 'Stripe') {
      const res = await adapters.Stripe.charge(customerInfo, amount, meta).catch(err => ({ ok: false, error: err }));
      if (!res.ok) {
        updateTransactionStatus(tx.id, 'failed');
        return { error: 'stripe_error', detail: res.error };
      }
      // on peut stocker providerId dans meta
      tx.meta = Object.assign({}, tx.meta, { providerId: res.providerId });
    } else if (method === 'PayPal') {
      const res = await adapters.PayPal.charge(customerInfo, amount, meta).catch(err => ({ ok: false, error: err }));
      if (!res.ok) {
        updateTransactionStatus(tx.id, 'failed');
        return { error: 'paypal_error', detail: res.error };
      }
      tx.meta = Object.assign({}, tx.meta, { providerId: res.providerId });
    } else if (method === 'Local') {
      const res = await adapters.Local.charge(meta && meta.localMethod, amount, meta).catch(err => ({ ok: false, error: err }));
      if (!res.ok) {
        updateTransactionStatus(tx.id, 'failed');
        return { error: 'local_error', detail: res.error };
      }
      tx.meta = Object.assign({}, tx.meta, { providerId: res.providerId });
    }

    // audit
    try { pushAudit('payment_created', { sellerId }, tx.id, null, { amount, method, meta }); } catch (e) {}
    return tx;
  } catch (err) {
    return { error: 'internal_error', detail: err.message };
  }
}

/**
 * updatePaymentStatus
 * - change le status (pending -> completed / failed)
 * - si completed et méthode Stripe => lance le transfert vers le seller (simulé)
 */
async function updatePaymentStatusAndHandlePayout({ transactionId, status, sellerStripeAccount = null, sellerPayPalAccount = null }) {
  try {
    const tx = updateTransactionStatus(transactionId, status);
    if (!tx) return { error: 'not_found' };

    // si on complète une payment, tenter le paiement au vendeur si les conditions sont remplies
    if (status === 'completed' && tx.type === 'payment') {
      // Only process payout if either the payment was released or delivery was confirmed
      const fresh = getTransactionById(transactionId);
      const ready = (fresh.meta && (fresh.meta.released === true || fresh.meta.deliveryConfirmed === true));
      if (ready) {
        // effectuer le transfert selon la méthode
        if (tx.method === 'Stripe') {
          const res = await adapters.Stripe.transferToSeller(sellerStripeAccount, tx.amount).catch(err => ({ ok: false, error: err }));
          if (!res.ok) {
            updateTransactionStatus(transactionId, 'failed');
            try { pushAudit('payout_failed', { sellerStripeAccount }, tx.id, null, { error: res.error }); } catch (e) {}
            return { error: 'stripe_transfer_failed', detail: res.error };
          }
          tx.meta = Object.assign({}, tx.meta, { transferId: res.transferId });
          try { pushAudit('payout_sent', { sellerStripeAccount }, tx.id, null, { transferId: res.transferId, amount: tx.amount }); } catch (e) {}
        }
        if (tx.method === 'PayPal') {
          // Optionally handle PayPal payout here
        }
        // Local: funds remain in internal wallet; marking released is enough
      } else {
        // not ready to payout — keep as completed but held
      }
    }

    return tx;
  } catch (err) {
    return { error: 'internal_error', detail: err.message };
  }
}

// Try to process payout when delivery confirmed or release requested
async function tryProcessPayout(tx, { sellerStripeAccount = null, sellerPayPalAccount = null } = {}) {
  if (!tx || tx.type !== 'payment') return { error: 'invalid_tx' };
  // only when completed and flagged released/deliveryConfirmed
  if (tx.status !== 'completed') return { error: 'not_completed' };
  const ready = tx.meta && (tx.meta.released === true || tx.meta.deliveryConfirmed === true);
  if (!ready) return { error: 'not_ready' };

  // perform provider transfer if needed
  if (tx.method === 'Stripe') {
    const res = await adapters.Stripe.transferToSeller(sellerStripeAccount, tx.amount).catch(err => ({ ok: false, error: err }));
    if (!res.ok) {
      updateTransactionStatus(tx.id, 'failed');
      try { pushAudit('payout_failed', { sellerStripeAccount }, tx.id, null, { error: res.error }); } catch (e) {}
      return { error: 'stripe_transfer_failed', detail: res.error };
    }
    tx.meta = Object.assign({}, tx.meta, { transferId: res.transferId });
    try { pushAudit('payout_sent', { sellerStripeAccount }, tx.id, null, { transferId: res.transferId, amount: tx.amount }); } catch (e) {}
    return tx;
  }
  // PayPal / Local handling can be added similarly
  return tx;
}

async function markDeliveryAndTryProcess({ transactionId, by = 'buyer', sellerStripeAccount = null, sellerPayPalAccount = null }) {
  try {
    const tx = markDeliveryConfirmed(transactionId, by);
    if (!tx) return { error: 'not_found' };
    try { pushAudit('delivery_confirmed', { by }, tx.id, null, { by }); } catch (e) {}
    // attempt payout if ready
    const out = await tryProcessPayout(tx, { sellerStripeAccount, sellerPayPalAccount }).catch(e => ({ error: e.message }));
    return out;
  } catch (err) {
    return { error: 'internal_error', detail: err.message };
  }
}

async function requestReleaseBySeller({ transactionId, by = 'seller', sellerStripeAccount = null, sellerPayPalAccount = null }) {
  try {
    const tx = markPaymentReleased(transactionId, by);
    if (!tx) return { error: 'not_found' };
    try { pushAudit('release_requested', { by }, tx.id, null, { by }); } catch (e) {}
    const out = await tryProcessPayout(tx, { sellerStripeAccount, sellerPayPalAccount }).catch(e => ({ error: e.message }));
    try { pushAudit('release_processed', { by }, tx.id, null, out && out.error ? { error: out.error } : { processed: true }); } catch (e) {}
    return out;
  } catch (err) {
    return { error: 'internal_error', detail: err.message };
  }
}

/**
 * createWithdrawalRequest
 * - enregistre une transaction de type withdrawal (pending)
 * - côté backend réel, déclencherait un workflow de vérification puis payout
 */
async function createWithdrawalRequest({ sellerId, method = 'Local', amount, payoutDetails = null }) {
  try {
    const tx = createNewTransaction({ sellerId, type: 'withdrawal', method, amount, status: 'pending', meta: payoutDetails });
    return tx;
  } catch (err) {
    return { error: 'internal_error', detail: err.message };
  }
}

/**
 * getSellerBalances (calcul rapide à partir des transactions en mémoire)
 * - total balance = sum completed payments - sum withdrawals completed
 * - available balance = completed payments - completed withdrawals
 * - pending balance = sum pending payments
 */
function getSellerBalances(sellerId) {
  const txs = getTransactionsBySeller(sellerId);
  let totalReceived = 0;
  let totalWithdrawn = 0;
  let pending = 0;

  txs.forEach(t => {
    if (t.type === 'payment') {
      if (t.status === 'completed') totalReceived += t.amount;
      if (t.status === 'pending') pending += t.amount;
    }
    if (t.type === 'withdrawal' && t.status === 'completed') totalWithdrawn += t.amount;
    if (t.type === 'refund' && t.status === 'completed') totalReceived -= t.amount;
  });

  const available = Math.max(0, totalReceived - totalWithdrawn);
  const total = totalReceived - totalWithdrawn + pending; // approximation

  return { total, available, pending };
}

export {
  createPayment,
  updatePaymentStatusAndHandlePayout,
  createWithdrawalRequest,
  getSellerBalances,
  tryProcessPayout,
  markDeliveryAndTryProcess,
  requestReleaseBySeller,
};

export default {
  createPayment,
  updatePaymentStatusAndHandlePayout,
  createWithdrawalRequest,
  getSellerBalances,
};
