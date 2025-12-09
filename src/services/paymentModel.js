// Modèle de données partagé pour les paiements
// Chaque paiement ou retrait suit cette structure minimale

/**
 * Payment model
 * @typedef {Object} Payment
 * @property {string} id - identifiant unique
 * @property {string} sellerId
 * @property {"payment"|"withdrawal"|"refund"} type
 * @property {"Stripe"|"PayPal"|"Local"} method
 * @property {number} amount
 * @property {"pending"|"completed"|"failed"} status
 * @property {string} [meta] - données additionnelles (json stringifiable)
 * @property {string} createdAt
 * @property {string} updatedAt
 */

export const createPaymentRecord = ({ id, sellerId, type, method, amount, status = 'pending', meta = null }) => {
  const now = new Date().toISOString();
  return {
    id,
    sellerId,
    type,
    method,
    amount,
    status,
    meta,
    createdAt: now,
    updatedAt: now,
  };
};

export default {
  createPaymentRecord,
};
