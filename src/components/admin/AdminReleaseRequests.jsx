import React, { useState, useEffect } from 'react';
import transactionsModule, { getTransactionById } from '../../data/transactions.js';
import { pushAudit } from '../../services/audit.js';

export default function AdminReleaseRequests() {
  const [requests, setRequests] = useState([]);
  const [message, setMessage] = useState(null);
  const [notes, setNotes] = useState({});

  useEffect(() => {
    loadRequests();
  }, []);

  function loadRequests() {
    try {
      const all = transactionsModule.transactions || [];
      const reqs = all.filter(t => t.type === 'payment' && t.meta && t.meta.released === true);
      setRequests(reqs);
    } catch (e) { console.error(e); setRequests([]); }
  }

  const approve = async (id) => {
    const apiBase = window.__IBX_PAYMENTS_API__ || 'http://localhost:4001';
    try {
      const res = await fetch(`${apiBase}/payments/${encodeURIComponent(id)}/release`, { method: 'POST' });
      const out = await res.json();
      if (out && out.error) throw new Error(out.error || JSON.stringify(out));
      setMessage(`Libération approuvée pour ${id}`);
      try { pushAudit('release_approved', { by: 'admin' }, id, notes[id] || null, { note: notes[id] || null }); } catch (e) {}
      loadRequests();
    } catch (err) {
      // fallback to local call: try to import requestReleaseBySeller dynamically
      try {
        const svc = await import('../../services/paymentService.js');
  const out = await svc.requestReleaseBySeller({ transactionId: id });
  if (out && out.error) throw new Error(out.error || JSON.stringify(out));
  setMessage(`Libération approuvée (local) pour ${id}`);
  try { pushAudit('release_approved', { by: 'admin' }, id, notes[id] || null, { local: true, note: notes[id] || null }); } catch (e) {}
  loadRequests();
      } catch (e) {
        console.error('approve error', e);
        setMessage('Erreur approbation: ' + (e.message || e));
      }
    }
    setTimeout(() => setMessage(null), 3000);
  };

  const reject = async (id) => {
    const apiBase = window.__IBX_PAYMENTS_API__ || 'http://localhost:4001';
    try {
      const res = await fetch(`${apiBase}/payments/${encodeURIComponent(id)}/status`, { method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify({ status: 'failed' }) });
      const out = await res.json();
      if (out && out.error) throw new Error(out.error || JSON.stringify(out));
  setMessage(`Libération rejetée pour ${id}`);
  try { pushAudit('release_rejected', { by: 'admin' }, id, notes[id] || null, { note: notes[id] || null }); } catch (e) {}
  loadRequests();
    } catch (err) {
      try {
        // fallback local: mark as failed
        const svc = await import('../../services/paymentService.js');
  await svc.updatePaymentStatusAndHandlePayout({ transactionId: id, status: 'failed' });
  setMessage(`Libération rejetée (local) pour ${id}`);
  try { pushAudit('release_rejected', { by: 'admin' }, id, notes[id] || null, { local: true, note: notes[id] || null }); } catch (e) {}
  loadRequests();
      } catch (e) {
        console.error('reject error', e);
        setMessage('Erreur rejet: ' + (e.message || e));
      }
    }
    setTimeout(() => setMessage(null), 3000);
  };

  return (
    <div className="p-4">
      <h3 className="text-xl font-bold mb-3">Demandes de libération</h3>
      <p className="text-sm text-gray-600 mb-3">Liste des paiements pour lesquels un vendeur a demandé la libération des fonds.</p>
      {message && <div className="mb-3 text-sm text-gray-700">{message}</div>}
      <div className="space-y-3">
        {requests.length === 0 && <div className="text-sm text-gray-500">Aucune demande en attente.</div>}
        {requests.map(r => (
          <div key={r.id} className="p-3 border rounded">
            <div className="flex justify-between items-start">
              <div>
                <div className="font-semibold">{r.id} — {r.amount} FCFA</div>
                <div className="text-xs text-gray-500">Status: {r.status} • {r.meta && r.meta.orderId ? `Order: ${r.meta.orderId}` : ''}</div>
                <div className="text-xs text-gray-500">Demandé par: {r.meta && r.meta.releasedBy ? r.meta.releasedBy : 'vendeur'} • {r.meta && r.meta.releasedAt ? new Date(r.meta.releasedAt).toLocaleString() : ''}</div>
                {r.meta && r.meta.reason && <div className="text-xs text-gray-700">Motif fourni: {r.meta.reason}</div>}
              </div>
            </div>
            <div className="mt-3 flex gap-2 items-start">
              <textarea value={notes[r.id] || ''} onChange={(e)=>setNotes(prev=>({ ...prev, [r.id]: e.target.value }))} placeholder="Note admin (optionnel)" className="border p-2 rounded w-full" rows={2} />
            </div>
            <div className="mt-3 flex gap-2 justify-end">
              <button onClick={() => approve(r.id)} className="px-3 py-1 bg-green-600 text-white rounded">Approuver</button>
              <button onClick={() => reject(r.id)} className="px-3 py-1 bg-red-600 text-white rounded">Rejeter</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
