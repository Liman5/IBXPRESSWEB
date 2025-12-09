import React, { useEffect, useState } from 'react';
import { markDeliveryAndTryProcess, updatePaymentStatusAndHandlePayout } from '../../services/paymentService.js';
import { getTransactionById } from '../../data/transactions.js';

const LS_KEY = 'ibx_mock_orders';

function genId() { return `${Date.now()}-${Math.floor(Math.random()*10000)}`; }

const DEFAULT_ORDERS = [
  { id: 'o1', number: 'CMD-1001', customer: 'Jean Dupont', email: 'jean@example.com', total: 129.99, status: 'pending', createdAt: new Date().toISOString(), items: [{title:'Montre X', qty:1, price:129.99}], notes:[], sellerId: 'seller_1' },
  { id: 'o2', number: 'CMD-1002', customer: 'Marie Curie', email: 'marie@example.com', total: 59.99, status: 'paid', createdAt: new Date().toISOString(), items: [{title:'Casque Y', qty:1, price:59.99}], notes:[], sellerId: 'seller_2' }
];

export default function AdminOrders() {
  const [all, setAll] = useState([]);
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [perPage] = useState(10);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [sellerInput, setSellerInput] = useState('');
  const [sellersList, setSellersList] = useState([]);
  const [sellerMode, setSellerMode] = useState('select'); // 'select' or 'manual'

  useEffect(() => {
    const raw = localStorage.getItem(LS_KEY);
    try { const parsed = raw ? JSON.parse(raw) : null; setAll(Array.isArray(parsed) && parsed.length ? parsed : DEFAULT_ORDERS); }
    catch (e) { setAll(DEFAULT_ORDERS); }
  }, []);

  useEffect(() => { fetchList(); }, [all, q, page]);

  function saveToStorage(arr) { try { localStorage.setItem(LS_KEY, JSON.stringify(arr)); } catch (e) { console.error(e); } }

  function fetchList() {
    setLoading(true);
    try {
      const ql = (q||'').toLowerCase();
      let l = all.slice().sort((a,b) => new Date(b.createdAt)-new Date(a.createdAt));
      if (ql) l = l.filter(o => (o.number||'').toLowerCase().includes(ql) || (o.customer||'').toLowerCase().includes(ql) || (o.email||'').toLowerCase().includes(ql));
      const total = l.length; setCount(total);
      const start = (page-1)*perPage; setList(l.slice(start, start+perPage));
    } catch(e){ console.error(e); }
    finally{ setLoading(false); }
  }

  function changeStatus(order, status) {
    if (!confirm(`Changer le statut de ${order.number} en ${status} ?`)) return;
    const next = all.map(o => o.id === order.id ? { ...o, status, updatedAt: new Date().toISOString() } : o);
    setAll(next); saveToStorage(next);
    // si on marque livré et qu'une transaction est associée, tenter la confirmation de livraison/paiement
    if (status === 'delivered') {
      const current = next.find(o => o.id === order.id);
      const txId = current && current.paymentTransactionId;
      if (txId) {
        (async () => {
          const apiBase = window.__IBX_PAYMENTS_API__ || 'http://localhost:4001';
          try {
            // Try to mark completed via API first
            const sRes = await fetch(`${apiBase}/payments/${encodeURIComponent(txId)}/status`, { method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify({ status: 'completed' }) });
            if (!sRes.ok) {
              // fallback to local
              await updatePaymentStatusAndHandlePayout({ transactionId: txId, status: 'completed' });
            }
            // then confirm delivery via API
            const dRes = await fetch(`${apiBase}/payments/${encodeURIComponent(txId)}/confirm-delivery`, { method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify({ by: 'admin' }) });
            if (!dRes.ok) {
              // fallback to local
              const out = await markDeliveryAndTryProcess({ transactionId: txId, by: 'admin' });
              if (out && out.error) {
                console.warn('Release failed (local):', out);
                alert(`Livraison marquée mais libération non effectuée: ${out.error}`);
              } else {
                alert('Livraison confirmée (local) et tentative de libération effectuée pour la transaction ' + txId);
              }
            } else {
              const dout = await dRes.json();
              if (dout && dout.error) {
                alert(`Livraison confirmée mais libération non effectuée: ${dout.error}`);
              } else {
                alert('Livraison confirmée et tentative de libération effectuée via API pour la transaction ' + txId);
              }
            }
          } catch (e) {
            console.error('Delivery confirmation failed, trying local:', e);
            try {
              const out = await updatePaymentStatusAndHandlePayout({ transactionId: txId, status: 'completed' });
              const out2 = await markDeliveryAndTryProcess({ transactionId: txId, by: 'admin' });
              if (out2 && out2.error) {
                alert('Livraison marquée mais libération non effectuée (local).');
              } else {
                alert('Livraison confirmée (local) et tentative de libération effectuée.');
              }
            } catch (e2) {
              console.error(e2);
              alert('Erreur lors du traitement local de la livraison/libération. Voir console.');
            }
          }
        })();
      }
    }
  }

  function openOrder(o) { setSelected(o); setNoteText(''); }

  // sync seller input when modal opens
  useEffect(() => {
    try { setSellerInput(selected && selected.sellerId ? selected.sellerId : ''); } catch (e) {}
    // load sellers from users mock in localStorage
    try {
      const raw = localStorage.getItem('ibx_mock_users');
      const parsed = raw ? JSON.parse(raw) : [];
      const sellers = Array.isArray(parsed) ? parsed.filter(u => u.role === 'seller') : [];
      setSellersList(sellers);
    } catch (e) { setSellersList([]); }
  }, [selected]);

  // build quick lookup map for seller display
  const sellersMap = React.useMemo(() => {
    const m = {};
    (sellersList || []).forEach(s => { m[s.id] = s; });
    return m;
  }, [sellersList]);

  function getSellerDisplay(id) {
    if (!id) return '—';
    const s = sellersMap[id];
    if (!s) return id;
    return `${s.name || s.email} (${s.id})`;
  }

  function closeOrder() { setSelected(null); setNoteText(''); }

  function addNote() {
    if (!noteText) return;
    const next = all.map(o => o.id === selected.id ? { ...o, notes: [{id: genId(), ts: Date.now(), text: noteText, by: 'admin'} , ...(o.notes||[])] , updatedAt: new Date().toISOString()} : o);
    setAll(next); saveToStorage(next);
    const updated = next.find(x => x.id === selected.id);
    setSelected(updated);
    setNoteText('');
  }

  function exportCSV() {
    try {
      const arr = all; // export all orders
      if (!arr.length) return alert('Aucun commande à exporter');
      const headers = ['id','number','customer','email','total','status','createdAt','updatedAt'];
      const rows = arr.map(o => headers.map(h => { const v=o[h]; return v===undefined||v===null? '': String(v).replace(/"/g,'""'); }).map(c=> `"${c}"`).join(','));
      const csv = [headers.join(','), ...rows].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `orders_export_${Date.now()}.csv`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    } catch(e){ console.error(e); alert('Erreur export'); }
  }

  function printInvoice(o) {
    // simple invoice mock: open a new window with minimal HTML
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Facture ${o.number}</title></head><body><h1>Facture ${o.number}</h1><p>Client: ${o.customer} (${o.email})</p><p>Date: ${new Date(o.createdAt).toLocaleString()}</p><h3>Items</h3><ul>${(o.items||[]).map(it=>`<li>${it.title} x${it.qty} — ${it.price}€</li>`).join('')}</ul><h2>Total: ${o.total} €</h2></body></html>`;
    const w = window.open('', '_blank');
    w.document.write(html); w.document.close();
  }

  return (
    <div>
      <h2 className="text-2xl font-bold mb-4">Commandes</h2>
      <div className="mb-4 flex gap-3">
        <input value={q} onChange={(e)=>{ setQ(e.target.value); setPage(1); }} placeholder="Rechercher par numéro, client, email..." className="border p-2 rounded flex-1" />
        <button onClick={fetchList} className="px-4 py-2 bg-blue-600 text-white rounded">Rechercher</button>
        <button onClick={exportCSV} className="px-4 py-2 bg-gray-800 text-white rounded">Exporter CSV</button>
      </div>

      <div className="bg-white p-4 rounded border">
        {loading ? <div>Chargement...</div> : (
          <ul className="space-y-3">
            {list.map(o => (
              <li key={o.id} className="border p-3 rounded flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <div>
                        <div className="font-semibold">{o.number} — {o.customer}</div>
                        <div className="text-sm text-gray-600">{o.email} • {new Date(o.createdAt).toLocaleString()}</div>
                        <div className="text-xs text-gray-500">Vendeur: {getSellerDisplay(o.sellerId)}</div>
                      </div>
                    <div className="text-sm">
                      <span className={`px-2 py-1 rounded text-white ${o.status==='pending'?'bg-yellow-500':o.status==='paid'?'bg-green-600':o.status==='shipped'?'bg-blue-500':o.status==='delivered'?'bg-gray-700':'bg-red-600'}`}>{o.status}</span>
                    </div>
                  </div>
                  <div className="mt-2 text-sm text-gray-700">Total: <span className="font-semibold">{o.total} €</span></div>
                </div>
                <div className="flex flex-col gap-2 ml-4">
                  <div className="flex gap-2">
                    {o.status !== 'paid' && <button onClick={() => changeStatus(o, 'paid')} className="px-3 py-1 bg-green-600 text-white rounded">Marquer payé</button>}
                    {o.status !== 'shipped' && <button onClick={() => changeStatus(o, 'shipped')} className="px-3 py-1 bg-blue-500 text-white rounded">Marquer expédié</button>}
                    {o.status !== 'delivered' && <button onClick={() => changeStatus(o, 'delivered')} className="px-3 py-1 bg-gray-700 text-white rounded">Marquer livré</button>}
                    {o.status !== 'cancelled' && <button onClick={() => changeStatus(o, 'cancelled')} className="px-3 py-1 bg-red-600 text-white rounded">Annuler</button>}
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => openOrder(o)} className="px-3 py-1 bg-yellow-400 rounded">Ouvrir</button>
                    <button onClick={() => printInvoice(o)} className="px-3 py-1 bg-indigo-600 text-white rounded">Imprimer facture</button>
                  </div>
                </div>
              </li>
            ))}
            {list.length===0 && <li className="p-4 text-gray-600">Aucune commande trouvée.</li>}
          </ul>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between">
        <div className="text-sm text-gray-600">Total commandes: {count}</div>
        <div className="flex items-center gap-2">
          <button disabled={page<=1} onClick={()=>setPage(p=>Math.max(1,p-1))} className="px-3 py-1 bg-gray-100 rounded">Préc</button>
          <div className="px-3 py-1">Page {page} / {Math.max(1, Math.ceil(count/perPage))}</div>
          <button disabled={page>=Math.ceil(count/perPage)} onClick={()=>setPage(p=>p+1)} className="px-3 py-1 bg-gray-100 rounded">Suiv</button>
        </div>
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full p-6" onClick={(e)=>e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <h3 className="text-xl font-bold">{selected.number} — {selected.customer}</h3>
              <div className="text-sm text-gray-600">{selected.status}</div>
            </div>
            <div className="mt-3">
              <div className="text-sm text-gray-700">Email: {selected.email}</div>
              <div className="text-sm text-gray-700">Date: {new Date(selected.createdAt).toLocaleString()}</div>
              <div className="mt-2 text-sm">
                <label className="text-xs text-gray-600">Seller (vendeur)</label>
                <div className="flex items-center gap-2 mt-1">
                  <select value={sellerMode} onChange={(e)=>setSellerMode(e.target.value)} className="border px-2 py-1 rounded">
                    <option value="select">Choisir un seller</option>
                    <option value="manual">Saisie manuelle</option>
                  </select>
                  {sellerMode === 'select' ? (
                    <div className="relative flex-1">
                      <input value={sellerInput} onChange={(e)=>setSellerInput(e.target.value)} placeholder="Rechercher un seller par nom, email ou id" className="border px-2 py-1 rounded w-full" />
                      {sellerInput && (
                        <div className="absolute z-20 bg-white border rounded mt-1 w-full max-h-40 overflow-auto">
                          {(sellersList.filter(s => (s.name||s.email||s.id||'').toLowerCase().includes((sellerInput||'').toLowerCase()))).slice(0,20).map(s => (
                            <div key={s.id} className="p-2 hover:bg-gray-100 cursor-pointer" onClick={() => setSellerInput(s.id)}>
                              <div className="font-semibold">{s.name || s.email}</div>
                              <div className="text-xs text-gray-500">{s.email} • {s.id}</div>
                            </div>
                          ))}
                          {sellersList.filter(s => (s.name||s.email||s.id||'').toLowerCase().includes((sellerInput||'').toLowerCase())).length === 0 && (
                            <div className="p-2 text-xs text-gray-500">Aucun seller trouvé.</div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <input value={sellerInput} onChange={(e)=>setSellerInput(e.target.value)} placeholder="seller_123" className="border px-2 py-1 rounded flex-1" />
                  )}
                  <button onClick={() => {
                    const next = all.map(o => o.id === selected.id ? { ...o, sellerId: sellerInput || undefined, updatedAt: new Date().toISOString() } : o);
                    setAll(next); saveToStorage(next);
                    const updated = next.find(x => x.id === selected.id);
                    setSelected(updated);
                    alert('sellerId enregistré.');
                  }} className="px-3 py-1 bg-gray-700 text-white rounded">Enregistrer</button>
                </div>
                <div className="text-xs text-gray-500 mt-1">Liste des sellers chargée depuis les utilisateurs (role = seller).</div>
              </div>

              {selected.paymentTransactionId && (
                <div className="mt-2 text-sm text-gray-700">Transaction liée: <span className="font-mono">{selected.paymentTransactionId}</span>
                  <div className="text-xs text-gray-500">Statut paiement: {(() => {
                    try {
                      const t = getTransactionById(selected.paymentTransactionId);
                      return t ? `${t.type} / ${t.status}` : 'Introuvable';
                    } catch (e) { return 'Erreur'; }
                  })()}</div>
                </div>
              )}

              {!selected.paymentTransactionId && (
                <div className="mt-2 text-sm">
                  <div className="flex items-center gap-2">
                    <button onClick={() => {
                      const tx = prompt('Collez l\'ID de transaction à associer à cette commande:');
                      if (!tx) return;
                      const next = all.map(o => o.id === selected.id ? { ...o, paymentTransactionId: tx, updatedAt: new Date().toISOString() } : o);
                      setAll(next); saveToStorage(next);
                      const updated = next.find(x => x.id === selected.id);
                      setSelected(updated);
                      alert('Transaction associée.');
                    }} className="px-3 py-1 bg-indigo-600 text-white rounded">Associer une transaction</button>

                    <button onClick={async () => {
                      // create a payment for this order via the payments API and associate the tx id
                      const apiBase = window.__IBX_PAYMENTS_API__ || 'http://localhost:4001';
                      const sellerId = selected.sellerId || sellerInput;
                      if (!sellerId) return alert('sellerId requis — remplissez le champ Seller ID et enregistrez-le.');
                      try {
                        const res = await fetch(`${apiBase}/payments`, { method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify({ sellerId, method: 'Local', amount: Number(selected.total || 0), meta: { orderId: selected.id, orderNumber: selected.number } }) });
                        const tx = await res.json();
                        if (!res.ok || tx.error) return alert('Erreur création paiement: ' + (tx && tx.error ? tx.error : res.statusText));
                        const next = all.map(o => o.id === selected.id ? { ...o, paymentTransactionId: tx.id, sellerId, updatedAt: new Date().toISOString() } : o);
                        setAll(next); saveToStorage(next);
                        const updated = next.find(x => x.id === selected.id);
                        setSelected(updated);
                        alert('Paiement créé et associé: ' + tx.id);
                      } catch (e) {
                        console.error(e); alert('Erreur lors de la création du paiement (voir console)');
                      }
                    }} className="px-3 py-1 bg-green-600 text-white rounded">Créer paiement et associer</button>
                  </div>
                </div>
              )}
              <h4 className="mt-3 font-semibold">Items</h4>
              <ul className="list-disc pl-6 text-sm text-gray-700">{(selected.items||[]).map(it=> <li key={it.title}>{it.title} x{it.qty} — {it.price} €</li>)}</ul>
              <h4 className="mt-3 font-semibold">Notes</h4>
              <div className="space-y-2 max-h-40 overflow-auto p-2 border rounded bg-gray-50">{(selected.notes||[]).map(n => (<div key={n.id} className="text-sm"><span className="text-gray-500 text-xs">{new Date(n.ts).toLocaleString()}</span> — {n.text}</div>))}</div>
              <div className="mt-2 flex gap-2">
                <input value={noteText} onChange={(e)=>setNoteText(e.target.value)} placeholder="Ajouter une note" className="border p-2 flex-1" />
                <button onClick={addNote} className="px-3 py-1 bg-blue-600 text-white rounded">Ajouter</button>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={closeOrder} className="px-4 py-2 bg-gray-300 rounded">Fermer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
