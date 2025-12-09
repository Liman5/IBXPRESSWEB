import React, { useState } from 'react';
import { pushAudit } from '../../services/audit.js';

export default function AdminTransactions() {
  const [sellerId, setSellerId] = useState('seller_1');
  const [transactions, setTransactions] = useState([]);
  const [message, setMessage] = useState(null);

  const fetchTx = async () => {
    try {
      const res = await fetch(`${window.__IBX_PAYMENTS_API__ || 'http://localhost:4001'}/sellers/${encodeURIComponent(sellerId)}/transactions`);
      const txs = await res.json();
      setTransactions(txs || []);
    } catch (err) {
      setMessage('Erreur fetch transactions: ' + err.message);
    }
  };

  const updateStatus = async (id, status) => {
    try {
      const res = await fetch(`${window.__IBX_PAYMENTS_API__ || 'http://localhost:4001'}/payments/${id}/status`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status })
      });
      const out = await res.json();
      if (out && out.error) throw new Error(out.error || JSON.stringify(out));
      setMessage(`Transaction ${id} mise à jour: ${status}`);
      fetchTx();
    } catch (err) {
      setMessage('Erreur mise à jour: ' + err.message);
    }
    setTimeout(() => setMessage(null), 3000);
  };

  const approveRelease = async (id) => {
    try {
      const res = await fetch(`${window.__IBX_PAYMENTS_API__ || 'http://localhost:4001'}/payments/${id}/release`, { method: 'POST' });
      const out = await res.json();
      if (out && out.error) throw new Error(out.error || JSON.stringify(out));
      setMessage(`Libération approuvée pour ${id}`);
      try { pushAudit('release_approved', { by: 'admin' }, id, null, {}); } catch(e) {}
      fetchTx();
    } catch (err) {
      setMessage('Erreur libération: ' + err.message);
    }
    setTimeout(() => setMessage(null), 3000);
  };

  const rejectRelease = async (id) => {
    try {
      // mark as failed or add a note — simple flow: mark transaction status 'failed' as rejection
      const res = await fetch(`${window.__IBX_PAYMENTS_API__ || 'http://localhost:4001'}/payments/${id}/status`, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ status: 'failed' }) });
      const out = await res.json();
      if (out && out.error) throw new Error(out.error || JSON.stringify(out));
      setMessage(`Libération rejetée pour ${id}`);
      try { pushAudit('release_rejected', { by: 'admin' }, id, null, {}); } catch(e) {}
      fetchTx();
    } catch (err) {
      setMessage('Erreur rejet: ' + err.message);
    }
    setTimeout(() => setMessage(null), 3000);
  };

  return (
    <div className="space-y-4">
      <h3 className="text-xl font-bold">Transactions (admin)</h3>
      <div className="flex gap-2">
        <input value={sellerId} onChange={e=>setSellerId(e.target.value)} className="border p-2 rounded" />
        <button onClick={fetchTx} className="bg-blue-600 text-white px-3 py-1 rounded">Charger</button>
      </div>
      {message && <div className="text-sm text-gray-700">{message}</div>}
      <div className="space-y-2">
        {transactions.length === 0 && <div className="text-sm text-gray-500">Aucune transaction.</div>}
        {transactions.map(t => (
          <div key={t.id} className="p-3 border rounded flex justify-between items-center">
            <div>
              <div className="font-semibold">{t.type} — {t.method} — {t.amount}</div>
              <div className="text-xs text-gray-500">{t.status} • {new Date(t.createdAt).toLocaleString()}</div>
              {t.meta && t.meta.transferId && <div className="text-xs text-green-700">Transféré (id: {t.meta.transferId})</div>}
              {t.meta && t.meta.released && <div className="text-xs text-orange-600">Demandé libération par: {t.meta.releasedBy || 'inconnu'}</div>}
            </div>
            <div className="flex gap-2">
              <button onClick={()=>updateStatus(t.id,'completed')} className="px-3 py-1 bg-green-600 text-white rounded">Complete</button>
              <button onClick={()=>updateStatus(t.id,'failed')} className="px-3 py-1 bg-red-600 text-white rounded">Fail</button>
              {/* If seller requested release, show admin approve/reject */}
              {t.meta && t.meta.released && (
                <>
                  <button onClick={async ()=>{ await approveRelease(t.id); try { const { pushAudit } = await import('../../services/audit.js'); pushAudit('release_approved', { by: 'admin' }, t.id, null, {}); } catch(e){}}} className="px-3 py-1 bg-blue-600 text-white rounded">Approuver libération</button>
                  <button onClick={async ()=>{ await rejectRelease(t.id); try { const { pushAudit } = await import('../../services/audit.js'); pushAudit('release_rejected', { by: 'admin' }, t.id, null, {}); } catch(e){} }} className="px-3 py-1 bg-yellow-600 text-white rounded">Rejeter libération</button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
