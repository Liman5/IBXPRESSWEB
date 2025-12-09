import React, { useState } from 'react';

export default function AdminPayments() {
  const [sellerId, setSellerId] = useState('seller_1');
  const [amount, setAmount] = useState(1000);
  const [method, setMethod] = useState('Local');
  const [message, setMessage] = useState(null);

  const createPayment = async () => {
    try {
      const res = await fetch(`${window.__IBX_PAYMENTS_API__ || 'http://localhost:4001'}/payments`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sellerId, amount: Number(amount), method })
      });
      const out = await res.json();
      if (out && out.error) throw new Error(out.error || JSON.stringify(out));
      setMessage(`Paiement créé: ${out.id}`);
    } catch (err) {
      setMessage('Erreur création paiement: ' + err.message);
    }
    setTimeout(()=>setMessage(null),3000);
  };

  return (
    <div className="space-y-4">
      <h3 className="text-xl font-bold">Créer un paiement (admin)</h3>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
        <input value={sellerId} onChange={e=>setSellerId(e.target.value)} className="border p-2 rounded" />
        <input type="number" value={amount} onChange={e=>setAmount(e.target.value)} className="border p-2 rounded" />
        <select value={method} onChange={e=>setMethod(e.target.value)} className="border p-2 rounded">
          <option>Local</option>
          <option>Stripe</option>
          <option>PayPal</option>
        </select>
        <button onClick={createPayment} className="bg-indigo-600 text-white px-3 py-1 rounded">Créer</button>
      </div>
      {message && <div className="text-sm text-gray-700">{message}</div>}
    </div>
  );
}
