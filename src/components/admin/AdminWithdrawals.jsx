import React, { useState } from 'react';

export default function AdminWithdrawals() {
  const [sellerId, setSellerId] = useState('seller_1');
  const [withdrawals, setWithdrawals] = useState([]);
  const [message, setMessage] = useState(null);

  const fetchWithdrawals = async () => {
    try {
      const res = await fetch(`${window.__IBX_PAYMENTS_API__ || 'http://localhost:4001'}/sellers/${encodeURIComponent(sellerId)}/transactions`);
      const txs = await res.json();
      setWithdrawals((txs || []).filter(t => t.type === 'withdrawal'));
    } catch (err) {
      setMessage('Erreur fetch: ' + err.message);
    }
  };

  const approve = async (id) => {
    try {
      const res = await fetch(`${window.__IBX_PAYMENTS_API__ || 'http://localhost:4001'}/payments/${id}/status`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'completed' }) });
      const out = await res.json();
      if (out && out.error) throw new Error(out.error || JSON.stringify(out));
      setMessage('Retrait approuvé');
      fetchWithdrawals();
    } catch (err) {
      setMessage('Erreur: ' + err.message);
    }
    setTimeout(()=>setMessage(null),3000);
  };

  const reject = async (id) => {
    try {
      const res = await fetch(`${window.__IBX_PAYMENTS_API__ || 'http://localhost:4001'}/payments/${id}/status`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'failed' }) });
      const out = await res.json();
      if (out && out.error) throw new Error(out.error || JSON.stringify(out));
      setMessage('Retrait rejeté');
      fetchWithdrawals();
    } catch (err) {
      setMessage('Erreur: ' + err.message);
    }
    setTimeout(()=>setMessage(null),3000);
  };

  return (
    <div className="space-y-4">
      <h3 className="text-xl font-bold">Gestion des retraits</h3>
      <div className="flex gap-2">
        <input value={sellerId} onChange={e=>setSellerId(e.target.value)} className="border p-2 rounded" />
        <button onClick={fetchWithdrawals} className="bg-blue-600 text-white px-3 py-1 rounded">Charger</button>
      </div>
      {message && <div className="text-sm text-gray-700">{message}</div>}
      <div className="space-y-2">
        {withdrawals.length === 0 && <div className="text-sm text-gray-500">Aucun retrait.</div>}
        {withdrawals.map(w => (
          <div key={w.id} className="p-3 border rounded flex justify-between items-center">
            <div>
              <div className="font-semibold">{w.amount} — {w.method}</div>
              <div className="text-xs text-gray-500">{w.status} • {new Date(w.createdAt).toLocaleString()}</div>
            </div>
            <div className="flex gap-2">
              <button onClick={()=>approve(w.id)} className="px-3 py-1 bg-green-600 text-white rounded">Approuver</button>
              <button onClick={()=>reject(w.id)} className="px-3 py-1 bg-red-600 text-white rounded">Rejeter</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
