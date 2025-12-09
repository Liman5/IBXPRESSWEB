import React, { useEffect, useState } from 'react';
import ReasonModal from './ReasonModal';

// For now use a frontend-only mock store (no API calls) so admin can test flows offline.
// Data is persisted to localStorage under key 'ibx_mock_users' so it survives reloads.
const LS_KEY = 'ibx_mock_users';

function genId() {
  return `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

const DEFAULT_USERS = [
  { id: '1', email: 'admin@example.com', name: 'Admin', role: 'admin', active: true, blocked: false, createdAt: new Date().toISOString() },
  { id: '2', email: 'seller@example.com', name: 'Seller', role: 'seller', active: true, blocked: false, storeSuspended: false, createdAt: new Date().toISOString() },
  { id: '3', email: 'buyer@example.com', name: 'Buyer', role: 'buyer', active: true, blocked: false, createdAt: new Date().toISOString() },
];

export default function Users() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage] = useState(50);
  const [filterMode, setFilterMode] = useState('all'); // all | blocked | suspended
  const [roleFilter, setRoleFilter] = useState('all'); // all | admin | seller | buyer
  const [statusFilter, setStatusFilter] = useState('all'); // all | active | inactive
  const [form, setForm] = useState({ email: '', name: '', role: 'buyer' });
  const [editing, setEditing] = useState(null);
  const [allUsers, setAllUsers] = useState([]);
  const [showReasonModal, setShowReasonModal] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);

  // Initialize mock users from localStorage and recompute visible list when data changes
  useEffect(() => {
    const raw = localStorage.getItem(LS_KEY);
    try {
      const parsed = raw ? JSON.parse(raw) : null;
      setAllUsers(Array.isArray(parsed) && parsed.length ? parsed : DEFAULT_USERS);
    } catch (e) {
      setAllUsers(DEFAULT_USERS);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // recompute visible users whenever data, query, pagination or filter change
    fetchList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allUsers, q, page, filterMode]);

  function saveToStorage(list) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(list));
    } catch (e) {
      console.error('Failed to save users to storage', e);
    }
  }

  function pushAudit(action, user, reason, meta) {
    try {
      const LS_AUDIT = 'ibx_audit_log';
      const raw = localStorage.getItem(LS_AUDIT);
      const arr = raw ? JSON.parse(raw) : [];
      const item = { id: `${Date.now()}-${Math.floor(Math.random()*10000)}`, ts: Date.now(), action, userId: user.id, userEmail: user.email, reason, meta };
      arr.unshift(item);
      localStorage.setItem(LS_AUDIT, JSON.stringify(arr));
    } catch (e) { console.error('audit push', e); }
  }

  function fetchList() {
    setLoading(true);
    setError(null);
    try {
      const ql = (q || '').toLowerCase();
      let list = allUsers.slice();
      // apply main filter mode
      if (filterMode === 'blocked') list = list.filter((u) => !!u.blocked);
      else if (filterMode === 'suspended') list = list.filter((u) => !!u.storeSuspended);
      // apply role filter
      if (roleFilter && roleFilter !== 'all') list = list.filter((u) => (u.role || '') === roleFilter);
      // apply status filter
      if (statusFilter === 'active') list = list.filter((u) => !!u.active);
      else if (statusFilter === 'inactive') list = list.filter((u) => !u.active);
      // apply search query
      if (ql) list = list.filter((u) => (u.email || '').toLowerCase().includes(ql) || (u.name || '').toLowerCase().includes(ql));
      const t = list.length;
      const start = (page - 1) * perPage;
      const paged = list.slice(start, start + perPage);
      setUsers(paged);
      setTotal(t);
    } catch (err) {
      console.error('fetch users (mock)', err);
      setError('Erreur interne mock');
    } finally {
      setLoading(false);
    }
  }

  function getFilteredFullList() {
    const ql = (q || '').toLowerCase();
    let list = allUsers.slice();
    if (filterMode === 'blocked') list = list.filter((u) => !!u.blocked);
    else if (filterMode === 'suspended') list = list.filter((u) => !!u.storeSuspended);
    if (roleFilter && roleFilter !== 'all') list = list.filter((u) => (u.role || '') === roleFilter);
    if (statusFilter === 'active') list = list.filter((u) => !!u.active);
    else if (statusFilter === 'inactive') list = list.filter((u) => !u.active);
    if (ql) list = list.filter((u) => (u.email || '').toLowerCase().includes(ql) || (u.name || '').toLowerCase().includes(ql));
    return list;
  }

  function exportFilteredCSV() {
    try {
      const arr = getFilteredFullList();
      if (!arr || !arr.length) return alert('Aucun utilisateur à exporter pour les filtres sélectionnés.');
      const headers = ['id','email','name','role','active','blocked','storeSuspended','createdAt','updatedAt','blockReason','suspendReason'];
      const rows = arr.map(u => headers.map(h => {
        const v = u[h];
        if (v === undefined || v === null) return '';
        return String(v).replace(/"/g, '""');
      }).map(cell => `"${cell}"`).join(','));
      const csv = [headers.join(','), ...rows].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `users_export_${Date.now()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('export csv', e);
      alert('Erreur lors de l\'export');
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    if (!form.email) return alert('Email requis');
    try {
      const u = { id: genId(), email: form.email, name: form.name || '', role: form.role || 'buyer', active: true, blocked: false, createdAt: new Date().toISOString() };
      const next = [u, ...allUsers];
      setAllUsers(next);
      saveToStorage(next);
      setForm({ email: '', name: '', role: 'buyer' });
    } catch (err) {
      console.error('create user (mock)', err);
    }
  }

  function startEdit(u) {
    setEditing({ ...u });
  }

  function cancelEdit() {
    setEditing(null);
  }

  async function saveEdit() {
    try {
      const next = allUsers.map((u) => (u.id === editing.id ? { ...u, ...editing, updatedAt: new Date().toISOString() } : u));
      setAllUsers(next);
      saveToStorage(next);
      setEditing(null);
    } catch (err) {
      console.error('save edit (mock)', err);
    }
  }

  async function handleDelete(id) {
    if (!confirm('Supprimer cet utilisateur ?')) return;
    try {
      const next = allUsers.filter((u) => u.id !== id);
      setAllUsers(next);
      saveToStorage(next);
    } catch (err) {
      console.error('delete (mock)', err);
    }
  }

  async function toggleActive(u) {
    try {
      const next = allUsers.map((x) => (x.id === u.id ? { ...x, active: !x.active, updatedAt: new Date().toISOString() } : x));
      setAllUsers(next);
      saveToStorage(next);
    } catch (err) {
      console.error(err);
    }
  }

  async function handleBlock(u) {
    // open modal to capture reason
    setPendingAction({ type: 'block', user: u });
    setShowReasonModal(true);
  }

  async function handleUnblock(u) {
    if (!confirm(`Débloquer ${u.email} ?`)) return;
    try {
      const next = allUsers.map((x) => (x.id === u.id ? { ...x, blocked: false, blockReason: undefined, updatedAt: new Date().toISOString() } : x));
      setAllUsers(next);
      saveToStorage(next);
      pushAudit('unblock_user', u, 'unblocked by admin');
    } catch (err) {
      console.error(err);
      alert('Erreur lors du déblocage');
    }
  }

  async function handleSuspendStore(u) {
    setPendingAction({ type: 'suspend', user: u });
    setShowReasonModal(true);
  }

  async function handleUnsuspendStore(u) {
    if (!confirm(`Réactiver la boutique de ${u.email} ?`)) return;
    try {
      const next = allUsers.map((x) => (x.id === u.id ? { ...x, storeSuspended: false, suspendReason: undefined, updatedAt: new Date().toISOString() } : x));
      setAllUsers(next);
      saveToStorage(next);
      pushAudit('unsuspend_store', u, 'unsuspended by admin');
    } catch (err) {
      console.error(err);
      alert('Erreur lors de la réactivation');
    }
  }

  async function handleResetPassword(u) {
    if (!confirm(`Générer un mot de passe temporaire pour ${u.email} ?`)) return;
    try {
      const tempPw = `tmp-${Math.random().toString(36).slice(2, 10)}`;
      const next = allUsers.map((x) => (x.id === u.id ? { ...x, tempPassword: tempPw, updatedAt: new Date().toISOString() } : x));
      setAllUsers(next);
      saveToStorage(next);
      alert(`Mot de passe temporaire (mock): ${tempPw}`);
    } catch (err) {
      console.error(err);
      alert('Erreur lors du reset');
    }
  }

  async function handleImpersonate(u) {
    if (!confirm(`Impersonate ${u.email} ? Vous serez redirigé dans un nouvel onglet (mock).`)) return;
    try {
      const token = `impersonate-${u.id}-${Date.now()}`;
      alert(`Impersonation token (mock): ${token}`);
      window.open(`/?impersonate_token=${encodeURIComponent(token)}`, '_blank');
      pushAudit('impersonate', u, null, { token });
    } catch (err) {
      console.error(err);
      alert('Erreur impersonation');
    }
  }

  function handleReasonConfirm(reason) {
    if (!pendingAction) return setShowReasonModal(false);
    const { type, user } = pendingAction;
    if (type === 'block') {
      const next = allUsers.map((x) => (x.id === user.id ? { ...x, blocked: true, blockReason: reason || 'blocked by admin', updatedAt: new Date().toISOString() } : x));
      setAllUsers(next);
      saveToStorage(next);
      pushAudit('block_user', user, reason);
    }
    if (type === 'suspend') {
      const next = allUsers.map((x) => (x.id === user.id ? { ...x, storeSuspended: true, suspendReason: reason || 'suspended by admin', updatedAt: new Date().toISOString() } : x));
      setAllUsers(next);
      saveToStorage(next);
      pushAudit('suspend_store', user, reason);
    }
    setPendingAction(null);
    setShowReasonModal(false);
  }

  function handleReasonCancel() {
    setPendingAction(null);
    setShowReasonModal(false);
  }

  return (
    <div>
      {/* compute counts for UI */}
      {(() => {
        /* inline IIFE to avoid polluting top-level scope with consts outside JSX */
      })()}
      <ReasonModal open={showReasonModal} initial={''} title={pendingAction?.type === 'block' ? 'Raison du blocage' : 'Raison de la suspension'} onCancel={handleReasonCancel} onConfirm={handleReasonConfirm} />
      <h2 className="text-2xl font-bold mb-4">Utilisateurs</h2>
      <div className="mb-4 flex gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher..." className="border p-2 rounded flex-1" />
        <button onClick={fetchList} className="px-4 py-2 bg-blue-600 text-white rounded">Rechercher</button>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-6">
        <div className="bg-white p-4 rounded border">
          <h3 className="font-bold mb-2">Créer un utilisateur</h3>
          <form onSubmit={handleCreate} className="space-y-3">
            <input placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="border p-2 w-full" />
            <input placeholder="Nom" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="border p-2 w-full" />
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="border p-2 w-full">
              <option value="buyer">Buyer</option>
              <option value="seller">Seller</option>
              <option value="admin">Admin</option>
            </select>
            <button type="submit" className="bg-green-600 text-white px-4 py-2 rounded">Créer</button>
          </form>
        </div>

        <div className="bg-white p-4 rounded border overflow-auto max-h-96">
          <h3 className="font-bold mb-2">Liste</h3>
          {/* filter buttons + counts */}
          <div className="mb-3 flex items-center gap-3">
            <div className="text-sm text-gray-700">Total: {allUsers.length}</div>
            <div className="ml-4 text-sm text-gray-700">Bloqués: {allUsers.filter(u => !!u.blocked).length} • Susp.: {allUsers.filter(u => !!u.storeSuspended).length}</div>
            <div className="flex gap-2 ml-auto items-center">
              {/* main filter chips */}
              <button onClick={() => { setFilterMode('all'); setPage(1); }} className={`px-3 py-1 rounded ${filterMode === 'all' ? 'bg-blue-600 text-white' : 'bg-gray-100'}`}>Tous ({allUsers.length})</button>
              <button onClick={() => { setFilterMode('blocked'); setPage(1); }} className={`px-3 py-1 rounded ${filterMode === 'blocked' ? 'bg-red-600 text-white' : 'bg-gray-100'}`}>Bloqués ({allUsers.filter(u => !!u.blocked).length})</button>
              <button onClick={() => { setFilterMode('suspended'); setPage(1); }} className={`px-3 py-1 rounded ${filterMode === 'suspended' ? 'bg-orange-500 text-white' : 'bg-gray-100'}`}>Boutiques suspendues ({allUsers.filter(u => !!u.storeSuspended).length})</button>
              {/* role filter */}
              <div className="ml-2">
                <select value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }} className="border p-1 rounded text-sm">
                  <option value="all">Tous les rôles</option>
                  <option value="admin">Admin</option>
                  <option value="seller">Seller</option>
                  <option value="buyer">Buyer</option>
                </select>
              </div>
              {/* status filter */}
              <div>
                <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="border p-1 rounded text-sm">
                  <option value="all">Tous statuts</option>
                  <option value="active">Actif</option>
                  <option value="inactive">Inactif</option>
                </select>
              </div>
              {/* export button */}
              <button onClick={exportFilteredCSV} className="px-3 py-1 bg-gray-800 text-white rounded text-sm">Exporter CSV</button>
            </div>
          </div>
          {loading ? (
            <div>Chargement...</div>
          ) : error ? (
            <div className="p-4 bg-red-50 border border-red-200 rounded">
              <div className="text-red-700 mb-2">{error}</div>
              <div className="flex gap-2">
                <button onClick={() => fetchList()} className="px-3 py-1 bg-blue-600 text-white rounded">Réessayer</button>
                <button onClick={() => window.open('about:blank', '_self') /* noop */} className="px-3 py-1 bg-gray-200 rounded">OK</button>
              </div>
            </div>
          ) : (
            <ul className="space-y-3">
              {users.map((u) => (
                <li key={u.id} className="border p-2 rounded flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-3">
                      <div className="font-semibold">{u.name || u.email}</div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs px-2 py-0.5 rounded bg-gray-100 text-gray-700 border">{u.role}</span>
                        {u.blocked && <span className="text-xs px-2 py-0.5 rounded bg-red-600 text-white">BLOQUÉ</span>}
                        {u.storeSuspended && <span className="text-xs px-2 py-0.5 rounded bg-orange-500 text-white">BOUTIQUE SUSPENDUE</span>}
                      </div>
                    </div>
                    <div className="text-sm text-gray-600">{u.email} • {u.active ? 'Actif' : 'Inactif'}</div>
                  </div>
                    <div className="flex gap-2">
                      <button onClick={() => startEdit(u)} className="px-3 py-1 bg-yellow-400 rounded">Modifier</button>
                      <button onClick={() => toggleActive(u)} className="px-3 py-1 bg-blue-400 rounded">{u.active ? 'Désactiver' : 'Activer'}</button>
                      {u.blocked ? (
                        <button onClick={() => handleUnblock(u)} className="px-3 py-1 bg-green-600 text-white rounded">Débloquer</button>
                      ) : (
                        <button onClick={() => handleBlock(u)} className="px-3 py-1 bg-red-600 text-white rounded">Bloquer</button>
                      )}
                      {u.role === 'seller' && (
                        u.storeSuspended ? (
                          <button onClick={() => handleUnsuspendStore(u)} className="px-3 py-1 bg-green-700 text-white rounded">Réactiver boutique</button>
                        ) : (
                          <button onClick={() => handleSuspendStore(u)} className="px-3 py-1 bg-orange-600 text-white rounded">Suspendre boutique</button>
                        )
                      )}
                      <button onClick={() => handleResetPassword(u)} className="px-3 py-1 bg-indigo-500 text-white rounded">Reset PW</button>
                      <button onClick={() => handleImpersonate(u)} className="px-3 py-1 bg-purple-500 text-white rounded">Impersonate</button>
                      <button onClick={() => handleDelete(u.id)} className="px-3 py-1 bg-red-600 text-white rounded">Supprimer</button>
                    </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {editing && (
        <div className="bg-white p-4 rounded border">
          <h3 className="font-bold mb-2">Modifier {editing.email}</h3>
          <div className="space-y-2">
            <input value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="border p-2 w-full" />
            <select value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value })} className="border p-2 w-full">
              <option value="buyer">Buyer</option>
              <option value="seller">Seller</option>
              <option value="admin">Admin</option>
            </select>
            <div className="flex gap-2">
              <button onClick={saveEdit} className="bg-green-600 text-white px-4 py-2 rounded">Enregistrer</button>
              <button onClick={cancelEdit} className="px-4 py-2 bg-gray-300 rounded">Annuler</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
