import express from 'express';

const router = express.Router();

// helper to wrap async handlers and forward errors to Express error middleware
function wrap(fn) {
  return function (req, res, next) {
    try {
      const maybe = fn(req, res, next);
      if (maybe && typeof maybe.then === 'function') maybe.catch(next);
    } catch (err) {
      next(err);
    }
  };
}

// Simple in-memory users store for dev
let users = [
  { id: '1', email: 'admin@example.com', name: 'Admin', role: 'admin', active: true, createdAt: new Date().toISOString() },
  { id: '2', email: 'seller@example.com', name: 'Seller', role: 'seller', active: true, createdAt: new Date().toISOString() },
];

function genId() {
  return `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

// List users with optional search & pagination
router.get('/', wrap((req, res) => {
  const q = (req.query.q || '').toLowerCase();
  const page = parseInt(req.query.page || '1', 10);
  const perPage = parseInt(req.query.perPage || '50', 10);
  let list = users;
  if (q) list = list.filter((u) => (u.email || '').toLowerCase().includes(q) || (u.name || '').toLowerCase().includes(q));
  const start = (page - 1) * perPage;
  const paged = list.slice(start, start + perPage);
  res.json({ total: list.length, page, perPage, users: paged });
}));

// Create user
router.post('/', wrap((req, res) => {
  const { email, name, role = 'buyer' } = req.body;
  if (!email) return res.status(400).json({ error: 'email required' });
  const exists = users.find((u) => u.email === email);
  if (exists) return res.status(400).json({ error: 'email exists' });
  const u = { id: genId(), email, name: name || '', role, active: true, createdAt: new Date().toISOString() };
  users.unshift(u);
  res.status(201).json(u);
}));

// Update user
router.put('/:id', wrap((req, res) => {
  const { id } = req.params;
  const user = users.find((u) => u.id === id);
  if (!user) return res.status(404).json({ error: 'not found' });
  const { name, role, active } = req.body;
  if (name !== undefined) user.name = name;
  if (role !== undefined) user.role = role;
  if (active !== undefined) user.active = !!active;
  user.updatedAt = new Date().toISOString();
  res.json(user);
}));

// Delete user
router.delete('/:id', wrap((req, res) => {
  const { id } = req.params;
  const idx = users.findIndex((u) => u.id === id);
  if (idx === -1) return res.status(404).json({ error: 'not found' });
  const removed = users.splice(idx, 1)[0];
  res.json({ ok: true, removed });
}));

// Activate/deactivate
router.post('/:id/activate', wrap((req, res) => {
  const { id } = req.params;
  const { active } = req.body;
  const user = users.find((u) => u.id === id);
  if (!user) return res.status(404).json({ error: 'not found' });
  user.active = !!active;
  user.updatedAt = new Date().toISOString();
  res.json(user);
}));

// Reset password (mock)
// ⚠️ DEMONSTRATION UNIQUEMENT : le mot de passe temporaire est renvoye en clair.
// En production, la reinitialisation passe par Supabase Auth (`resetPasswordForEmail`),
// jamais par ce serveur. La route est donc DESACTIVEE hors developpement.
router.post('/:id/reset-password', wrap((req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(403).json({
      error:
        'Route de demonstration desactivee. En production, la reinitialisation de mot de passe passe par Supabase Auth.',
    });
  }

  const { id } = req.params;
  const user = users.find((u) => u.id === id);
  if (!user) return res.status(404).json({ error: 'not found' });
  const tempPw = `tmp-${Math.random().toString(36).slice(2, 10)}`;
  user.tempPassword = tempPw;
  user.updatedAt = new Date().toISOString();
  // In a real system we would send an email; here we return the temp password for dev/testing
  res.json({ ok: true, tempPassword: tempPw, mock: true });
}));

// Impersonate (mock) - returns a short-lived token to simulate impersonation
// ⚠️ Le jeton produit n'est PAS un JWT : il ne donne aucun droit. Route
// DESACTIVEE hors developpement (voir reset-password ci-dessus).
router.post('/:id/impersonate', wrap((req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(403).json({
      error: 'Route de demonstration desactivee. Utilisez une session reelle (Supabase Auth).',
    });
  }

  const { id } = req.params;
  const user = users.find((u) => u.id === id);
  if (!user) return res.status(404).json({ error: 'not found' });
  const token = `impersonate-${user.id}-${Date.now()}`;
  // Return token + minimal user info. Real implementation would create a JWT/session.
  res.json({ ok: true, token, user: { id: user.id, email: user.email, role: user.role } });
}));

// Block a user (prevent login/actions) - mock
router.post('/:id/block', wrap((req, res) => {
  const { id } = req.params;
  const { reason } = req.body || {};
  const user = users.find((u) => u.id === id);
  if (!user) return res.status(404).json({ error: 'not found' });
  user.blocked = true;
  user.blockReason = reason || 'blocked by admin';
  user.updatedAt = new Date().toISOString();
  res.json({ ok: true, user });
}));

// Unblock a user
router.post('/:id/unblock', wrap((req, res) => {
  const { id } = req.params;
  const user = users.find((u) => u.id === id);
  if (!user) return res.status(404).json({ error: 'not found' });
  user.blocked = false;
  delete user.blockReason;
  user.updatedAt = new Date().toISOString();
  res.json({ ok: true, user });
}));

// Suspend seller store (mock)
router.post('/:id/suspend-store', wrap((req, res) => {
  const { id } = req.params;
  const { reason } = req.body || {};
  const user = users.find((u) => u.id === id);
  if (!user) return res.status(404).json({ error: 'not found' });
  if (user.role !== 'seller') return res.status(400).json({ error: 'not a seller' });
  user.storeSuspended = true;
  user.suspendReason = reason || 'store suspended by admin';
  user.updatedAt = new Date().toISOString();
  res.json({ ok: true, user });
}));

// Unsuspend seller store
router.post('/:id/unsuspend-store', wrap((req, res) => {
  const { id } = req.params;
  const user = users.find((u) => u.id === id);
  if (!user) return res.status(404).json({ error: 'not found' });
  if (user.role !== 'seller') return res.status(400).json({ error: 'not a seller' });
  user.storeSuspended = false;
  delete user.suspendReason;
  user.updatedAt = new Date().toISOString();
  res.json({ ok: true, user });
}));

export default router;
