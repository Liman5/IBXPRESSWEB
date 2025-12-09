// Petit store en mémoire pour les transactions (remplacer par une vraie DB côté serveur)

// ID generator simple (remplacer par uuid en backend réel)
export function makeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2,9)}`;
}

export const transactions = [];

export function addTransaction(tx) {
  transactions.push(tx);
  return tx;
}

export function getTransactionsBySeller(sellerId) {
  return transactions.filter(t => t.sellerId === sellerId);
}

export function getTransactionById(id) {
  return transactions.find(t => t.id === id) || null;
}

export function updateTransactionStatus(id, status) {
  const tx = getTransactionById(id);
  if (!tx) return null;
  tx.status = status;
  tx.updatedAt = new Date().toISOString();
  return tx;
}

export function markDeliveryConfirmed(id, by = 'buyer') {
  const tx = getTransactionById(id);
  if (!tx) return null;
  tx.meta = Object.assign({}, tx.meta || {}, { deliveryConfirmed: true, deliveryConfirmedBy: by, deliveryConfirmedAt: new Date().toISOString() });
  tx.updatedAt = new Date().toISOString();
  return tx;
}

export function markPaymentReleased(id, by = 'system') {
  const tx = getTransactionById(id);
  if (!tx) return null;
  tx.meta = Object.assign({}, tx.meta || {}, { released: true, releasedBy: by, releasedAt: new Date().toISOString() });
  tx.updatedAt = new Date().toISOString();
  return tx;
}

export function createNewTransaction({ sellerId, type, method, amount, status = 'pending', meta = null }) {
  const tx = {
    id: makeId(),
    sellerId,
    type,
    method,
    amount,
    status,
    meta,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  addTransaction(tx);
  return tx;
}

export default {
  transactions,
  addTransaction,
  getTransactionsBySeller,
  getTransactionById,
  updateTransactionStatus,
  createNewTransaction,
};
