import React, { useState, useEffect } from "react";
import { requestReleaseBySeller, markDeliveryAndTryProcess } from '../../services/paymentService.js';

export default function DashboardPayments({ payments, onConnectStripe, onUpdateBank, sellerId }) {
  const [bankInfo, setBankInfo] = useState({ iban: "", bic: "" });
  // local payment methods state (start from payments.methods if provided)
  const [methods, setMethods] = useState(() => payments?.methods || [
    { id: 'paypal', name: 'PayPal', fee: 2.9, active: true, logo: '/images/payments/paypal.svg', scope: 'international' },
    { id: 'visa', name: 'Carte bancaire (VISA)', fee: 1.5, active: true, logo: '/images/payments/visa.svg', scope: 'local' },
    { id: 'mc', name: 'Mastercard', fee: 1.6, active: true, logo: '/images/payments/mastercard.svg', scope: 'international' },
  ]);
  const [newMethod, setNewMethod] = useState({ id: '', name: '', fee: '', active: true, logo: '', scope: 'local' });

  // Local copy of payments so we can display available/pending and add withdrawal requests
  const [localPayments, setLocalPayments] = useState(() => ({
    balance: payments?.balance ?? 0,
    pending: payments?.pending ?? 0,
    history: payments?.history ? [...payments.history] : []
  }));

  // load payments prop into localPayments and compute pending from withdrawal entries if needed
  useEffect(() => {
    const baseHistory = payments?.history ? [...payments.history] : [];
    const pendingFromHistory = baseHistory
      .filter(h => h.type === 'withdrawal' && h.status && h.status.toLowerCase() !== 'payé')
      .reduce((s, x) => s + (Number(x.amount) || 0), 0);
    setLocalPayments({
      balance: payments?.balance ?? 0,
      pending: payments?.pending ?? pendingFromHistory,
      history: baseHistory
    });
  }, [payments]);

  // If no payments prop provided, try to fetch from local mock server (dev)
  useEffect(() => {
    if (payments || !sellerId) return;
  const baseUrl = window.__IBX_PAYMENTS_API__ || 'http://localhost:4001';
    (async () => {
      try {
        const bRes = await fetch(`${baseUrl}/sellers/${encodeURIComponent(sellerId)}/balances`);
        if (bRes.ok) {
          const b = await bRes.json();
          setLocalPayments(prev => ({ ...prev, balance: b.available ?? prev.balance, pending: b.pending ?? prev.pending }));
        }
        const tRes = await fetch(`${baseUrl}/sellers/${encodeURIComponent(sellerId)}/transactions`);
        if (tRes.ok) {
          const txs = await tRes.json();
          // adapt format for UI (date, amount, type, method, status)
          const history = (txs || []).map(t => ({ date: t.createdAt ? t.createdAt.split('T')[0] : new Date().toISOString().split('T')[0], amount: t.amount, type: t.type, method: t.method, status: t.status, details: t.meta }));
          setLocalPayments(prev => ({ ...prev, history }));
        }
      } catch (e) {
        // ignore fetch errors in dev
        // console.warn('Payments fetch failed', e);
      }
    })();
  }, [payments, sellerId]);

  // Dev tools: buttons to simulate payment flows (create payment, complete last payment, create withdrawal)
  const [devMessage, setDevMessage] = useState(null);

  const apiBase = window.__IBX_PAYMENTS_API__ || 'http://localhost:4001';

  const createPaymentApi = async (amount = 1000, method = 'Local') => {
    if (!sellerId) return setDevMessage('Passer la prop sellerId au composant pour utiliser les outils dev.');
    try {
      const res = await fetch(`${apiBase}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sellerId, method, amount }),
      });
      const tx = await res.json();
      if (tx && tx.error) throw new Error(tx.error);
      // mettre à jour l'UI locale (include tx.id so we can operate on it)
      setLocalPayments(prev => ({
        ...prev,
        pending: Number(prev.pending || 0) + Number(amount),
        history: [{ id: tx.id, date: (new Date()).toISOString().split('T')[0], amount, type: 'payment', method, status: 'pending', details: tx.meta || {} }, ...(prev.history || [])]
      }));
      setDevMessage(`Paiement créé (${tx.id}) pour ${amount}`);
    } catch (err) {
      setDevMessage('Erreur création paiement: ' + (err.message || err));
    }
    setTimeout(() => setDevMessage(null), 4000);
  };

  const completeLastPaymentApi = async () => {
    try {
      const lastPending = (localPayments.history || []).find(h => h.type === 'payment' && (h.status || '').toLowerCase() === 'pending');
      if (!lastPending) return setDevMessage('Aucun paiement en attente trouvé.');
      // try to extract provider id from details if present
      const txs = await fetch(`${apiBase}/sellers/${encodeURIComponent(sellerId)}/transactions`).then(r => r.json()).catch(() => []);
      const serverTx = txs.find(t => Number(t.amount) === Number(lastPending.amount) && t.status === 'pending');
      if (!serverTx) return setDevMessage('Transaction serveur introuvable pour complétion.');
      const res = await fetch(`${apiBase}/payments/${serverTx.id}/status`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'completed' })
      });
      const out = await res.json();
      if (out && out.error) throw new Error(out.error || JSON.stringify(out));
      // update local UI: move amount from pending to balance
      setLocalPayments(prev => {
        const history = (prev.history || []).map(h => {
          if (h.type === 'payment' && (h.status || '').toLowerCase() === 'pending' && Number(h.amount) === Number(lastPending.amount)) {
            return { ...h, status: 'completed', id: serverTx.id };
          }
          return h;
        });
        const amount = Number(lastPending.amount || 0);
        return { ...prev, pending: Math.max(0, (prev.pending || 0) - amount), balance: Number(prev.balance || 0) + amount, history };
      });
      setDevMessage(`Paiement ${serverTx.id} complété.`);
    } catch (err) {
      setDevMessage('Erreur complétion paiement: ' + (err.message || err));
    }
    setTimeout(() => setDevMessage(null), 4000);
  };

  const createWithdrawalApi = async (amount = 500, method = 'Local') => {
    if (!sellerId) return setDevMessage('Passer la prop sellerId au composant pour utiliser les outils dev.');
    try {
      const res = await fetch(`${apiBase}/withdrawals`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sellerId, method, amount })
      });
      const tx = await res.json();
      if (tx && tx.error) throw new Error(tx.error);
      // update local UI: decrease balance, increase pending, add to history
      setLocalPayments(prev => ({
        ...prev,
        balance: Math.max(0, Number(prev.balance || 0) - Number(amount)),
        pending: Number(prev.pending || 0) + Number(amount),
        history: [{ date: (new Date()).toISOString().split('T')[0], amount, commission: 0, status: 'En attente', method: method, type: 'withdrawal', details: '' }, ...(prev.history || [])]
      }));
      setDevMessage(`Demande de retrait créée (${tx.id}) pour ${amount}`);
    } catch (err) {
      setDevMessage('Erreur création retrait: ' + (err.message || err));
    }
    setTimeout(() => setDevMessage(null), 4000);
  };

  // Withdrawal form state
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawMethod, setWithdrawMethod] = useState('mtn');
  const [withdrawDetails, setWithdrawDetails] = useState('');
  const [withdrawMessage, setWithdrawMessage] = useState(null);
  // Saved withdrawal destinations (MTN/Moov/Bank)
  const WITHDRAW_METHODS_KEY = 'ibx_withdrawal_methods_v1';
  const WITHDRAWALS_STATE_KEY = 'ibx_withdrawals_v1';
  const [savedWithdrawMethods, setSavedWithdrawMethods] = useState(() => {
    try {
      const raw = localStorage.getItem(WITHDRAW_METHODS_KEY);
      return raw ? JSON.parse(raw) : [
        { id: 'mtn_primary', type: 'mtn', label: 'MTN Mobile Money', details: '' },
        { id: 'moov_primary', type: 'moov', label: 'Moov Money', details: '' },
        { id: 'bank_primary', type: 'bank', label: 'Compte bancaire local', details: '' }
      ];
    } catch (e) { return []; }
  });

  // Load persisted withdrawals state if present
  useEffect(() => {
    try {
      const raw = localStorage.getItem(WITHDRAWALS_STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        setLocalPayments(prev => ({ ...prev, ...parsed }));
      }
    } catch (e) {}
  }, []);

  // Persist saved withdraw methods when changed
  useEffect(() => {
    try { localStorage.setItem(WITHDRAW_METHODS_KEY, JSON.stringify(savedWithdrawMethods)); } catch (e) {}
  }, [savedWithdrawMethods]);

  // Persist localPayments (balance/pending/history) to localStorage
  useEffect(() => {
    try { localStorage.setItem(WITHDRAWALS_STATE_KEY, JSON.stringify({ balance: localPayments.balance, pending: localPayments.pending, history: localPayments.history })); } catch (e) {}
  }, [localPayments]);

  const addSavedWithdrawMethod = (m) => {
    const id = (m.type + '_' + Date.now()).toLowerCase();
    setSavedWithdrawMethods(prev => [{ ...m, id }, ...prev]);
  };
  const removeSavedWithdrawMethod = (id) => setSavedWithdrawMethods(prev => prev.filter(x => x.id !== id));


  const handleLogoUpload = e => {
    const f = e.target.files?.[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    setNewMethod(m => ({ ...m, logo: url }));
  };

  const addMethod = () => {
    if (!newMethod.name) return;
    const id = newMethod.id || newMethod.name.toLowerCase().replace(/\s+/g, '_');
    setMethods(prev => [{ ...newMethod, id }, ...prev]);
    setNewMethod({ id: '', name: '', fee: '', active: true, logo: '' });
  };

  const removeMethod = (id) => {
    setMethods(prev => prev.filter(m => m.id !== id));
  };

  // Persist methods to localStorage
  const METHODS_KEY = 'ibx_payment_methods_v1';
  React.useEffect(() => {
    try { localStorage.setItem(METHODS_KEY, JSON.stringify(methods)); } catch (e) {}
  }, [methods]);

  // Load persisted methods on mount (if any)
  React.useEffect(() => {
    try {
      const raw = localStorage.getItem(METHODS_KEY);
      if (raw) setMethods(JSON.parse(raw));
    } catch (e) {}
  }, []);

  // Helper pour formater les montants
  const fmt = (v) => (Number(v) || 0).toLocaleString();

  // Demander un retrait
  const handleRequestWithdrawal = () => {
    const amount = Number(withdrawAmount);
    if (!amount || amount <= 0) {
      setWithdrawMessage({ type: 'error', text: 'Veuillez saisir un montant valide.' });
      return;
    }
    if (amount > localPayments.balance) {
      setWithdrawMessage({ type: 'error', text: "Le montant demandé dépasse le solde disponible." });
      return;
    }
    // validation: for bank require IBAN-like in details, for mobile require numeric
    if (withdrawMethod === 'bank') {
      if (!withdrawDetails || !/^[A-Z0-9]{6,}$/i.test(withdrawDetails)) {
        setWithdrawMessage({ type: 'error', text: 'Veuillez fournir un IBAN/numéro de compte valide dans les détails.' });
        return;
      }
    } else {
      if (!withdrawDetails || !/^[0-9+]{6,15}$/.test(withdrawDetails)) {
        setWithdrawMessage({ type: 'error', text: 'Veuillez fournir un numéro mobile valide (chiffres, 6-15 caractères).' });
        return;
      }
    }
    // créer transaction en attente
    const tx = {
      date: new Date().toISOString().split('T')[0],
      amount: amount,
      commission: 0,
      status: 'En attente',
      method: withdrawMethod,
      type: 'withdrawal',
      details: withdrawDetails || ''
    };
    setLocalPayments(prev => ({
      ...prev,
      balance: Number(prev.balance) - amount,
      pending: Number(prev.pending || 0) + amount,
      history: [tx, ...(prev.history || [])]
    }));
    setShowWithdraw(false);
    setWithdrawAmount('');
    setWithdrawDetails('');
    setWithdrawMessage({ type: 'success', text: "Demande de retrait envoyée — elle apparaît en attente dans l'historique." });
    setTimeout(() => setWithdrawMessage(null), 4000);
  };

  // Admin controls: approve or reject withdrawal
  const [showAdmin, setShowAdmin] = useState(false);
  const handleApproveWithdrawal = (idx) => {
    setLocalPayments(prev => {
      const history = [...(prev.history || [])];
      const tx = history[idx];
      if (!tx || tx.type !== 'withdrawal' || tx.status === 'Payé') return prev;
      tx.status = 'Payé';
      const pending = Math.max(0, (prev.pending || 0) - (Number(tx.amount) || 0));
      return { ...prev, pending, history };
    });
  };
  const handleRejectWithdrawal = (idx, reason) => {
    setLocalPayments(prev => {
      const history = [...(prev.history || [])];
      const tx = history[idx];
      if (!tx || tx.type !== 'withdrawal' || tx.status === 'Rejeté') return prev;
      tx.status = 'Rejeté';
      tx.reason = reason || '';
      const amount = Number(tx.amount) || 0;
      const pending = Math.max(0, (prev.pending || 0) - amount);
      const balance = Number(prev.balance || 0) + amount; // refund
      return { ...prev, pending, balance, history };
    });
  };

  return (
    <div className="space-y-8">
      {/* Connecter Stripe */}
      <section className="bg-white rounded-xl shadow p-6 mb-4 max-w-lg">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Paiements / Stripe</h2>
        <button className="bg-purple-600 text-white font-bold py-2 px-6 rounded-full shadow-lg mb-4" onClick={onConnectStripe}>Connecter mon compte Stripe</button>
        <div className="flex items-center gap-6">
          <div className="bg-green-50 p-4 rounded-xl">
            <div className="text-sm text-gray-600">Solde disponible</div>
            <div className="text-2xl font-bold text-green-600">{fmt(localPayments.balance)} FCFA</div>
          </div>
          <div className="bg-yellow-50 p-4 rounded-xl">
            <div className="text-sm text-gray-600">Solde en attente</div>
            <div className="text-2xl font-bold text-yellow-700">{fmt(localPayments.pending)} FCFA</div>
          </div>
          <div className="ml-auto flex flex-col gap-2">
            <button onClick={() => setShowWithdraw(true)} className="bg-orange-500 text-white font-bold py-2 px-4 rounded-full shadow">Demander un retrait</button>
            <button onClick={() => setLocalPayments({ ...localPayments, balance: 0, pending: 0, history: [] })} className="text-sm text-gray-500 underline">Vider historique (dev)</button>
          </div>
        </div>
      </section>

      {/* Outils de développement — simuler paiements et retraits */}
      <section className="bg-white rounded-xl shadow p-6 mb-4 max-w-lg">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-semibold text-gray-700">Outils dev (simuler)</h3>
          <div className="text-sm text-gray-500">Actions rapides pour tester les endpoints</div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => createPaymentApi(1000)} className="bg-indigo-600 text-white px-3 py-2 rounded">Créer paiement 1000</button>
          <button onClick={completeLastPaymentApi} className="bg-green-600 text-white px-3 py-2 rounded">Compléter dernier paiement</button>
          <button onClick={() => createWithdrawalApi(500)} className="bg-yellow-600 text-white px-3 py-2 rounded">Créer retrait 500</button>
        </div>
        {devMessage && <div className="mt-3 text-sm text-gray-700">{devMessage}</div>}
      </section>

      {/* Méthodes de paiement personnalisables */}
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-orange-700">Méthodes de paiement</h2>
          <div className="text-sm text-gray-500">Gérez les moyens de paiement acceptés</div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {/* Existing methods list */}
          <div>
            <div className="grid gap-3">
              {methods.map(m => (
                <div key={m.id} className="flex items-center justify-between gap-3 p-3 border rounded-lg">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-8 bg-gray-100 rounded overflow-hidden flex items-center justify-center">
                      {m.logo ? <img src={m.logo} alt={m.name} className="object-contain h-full" /> : <span className="text-sm text-gray-400">Logo</span>}
                    </div>
                    <div>
                      <div className="font-semibold">{m.name}</div>
                      <div className="text-xs text-gray-500">Frais: {m.fee}% • <span className="capitalize">{m.scope || 'local'}</span></div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={m.active} onChange={() => setMethods(prev => prev.map(x => x.id === m.id ? { ...x, active: !x.active } : x))} />
                      <span className="text-xs">Actif</span>
                    </label>
                    <button className="text-sm text-red-500" onClick={() => removeMethod(m.id)}>Supprimer</button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Add new method */}
          <div className="border rounded-lg p-4">
            <div className="text-sm text-gray-600 mb-2">Ajouter une nouvelle méthode</div>
            <input type="text" placeholder="Identifiant (ex: paypal)" value={newMethod.id} onChange={e => setNewMethod({...newMethod, id: e.target.value})} className="border rounded px-3 py-2 w-full mb-2" />
            <input type="text" placeholder="Nom (ex: PayPal)" value={newMethod.name} onChange={e => setNewMethod({...newMethod, name: e.target.value})} className="border rounded px-3 py-2 w-full mb-2" />
            <input type="number" placeholder="Frais (%)" value={newMethod.fee} onChange={e => setNewMethod({...newMethod, fee: e.target.value})} className="border rounded px-3 py-2 w-full mb-2" />
            <div className="mb-2">
              <label className="text-sm text-gray-600 mr-2">Portée :</label>
              <select value={newMethod.scope} onChange={e => setNewMethod({...newMethod, scope: e.target.value})} className="border rounded px-2 py-1 text-sm">
                <option value="local">Local</option>
                <option value="international">International</option>
              </select>
            </div>
            <div className="flex items-center gap-2 mb-2">
              <input type="file" accept="image/*" onChange={handleLogoUpload} />
              {newMethod.logo && <div className="w-12 h-8 bg-gray-100 rounded overflow-hidden"><img src={newMethod.logo} className="object-contain w-full h-full" alt="logo" /></div>}
            </div>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={newMethod.active} onChange={e => setNewMethod({...newMethod, active: e.target.checked})} />
                <span className="text-sm">Actif</span>
              </label>
              <button onClick={addMethod} className="ml-auto bg-green-600 text-white px-3 py-2 rounded-md text-sm font-semibold">Ajouter</button>
            </div>
          </div>
        </div>
      </section>

      {/* Politique de sécurité / Escrow */}
      <section className="bg-white rounded-xl shadow p-6 mb-4 max-w-2xl">
        <h3 className="text-lg font-semibold text-orange-700 mb-2">Politique de sécurité des paiements (Escrow)</h3>
        <p className="text-sm text-gray-700">IBXpress gère les paiements via un système d'entiercement (escrow) : les fonds payés par l'acheteur sont conservés en sécurité par la plateforme et ne sont libérés au vendeur qu'après confirmation de livraison ou passage en statut « Livré ». Cela protège à la fois l'acheteur et le vendeur contre les litiges.</p>
        <ul className="text-sm text-gray-600 list-disc pl-5 mt-3">
          <li>Les paiements sont retenus jusqu'à confirmation de livraison.</li>
          <li>En cas de litige, IBXpress enquêtera et pourra temporiser la libération des fonds.</li>
          <li>Assurez-vous de fournir des informations de suivi valides pour accélérer la libération.</li>
        </ul>
      </section>

      {/* Historique des paiements */}
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Historique des paiements</h2>
        <div className="space-y-3">
          {localPayments.history && localPayments.history.length === 0 && (
            <div className="text-sm text-gray-500">Aucune transaction pour le moment.</div>
          )}
          {localPayments.history && localPayments.history.map((p, i) => (
            <div key={i} className="flex items-center justify-between p-3 border rounded-lg">
              <div>
                <div className="text-sm text-gray-500">{p.date}</div>
                <div className="font-semibold text-base text-gray-800">{p.type === 'withdrawal' ? 'Retrait' : 'Paiement'} - {p.method ? p.method.toUpperCase() : ''}</div>
                {p.details && (
                  <div className="text-xs text-gray-500">
                    {typeof p.details === 'string' ? p.details : (
                      <div className="space-y-1 text-xs">
                        {p.details.providerId && <div>Provider: {p.details.providerId}</div>}
                        {p.details.transferId && <div className="text-green-700">Transfert ID: {p.details.transferId}</div>}
                        {p.details.released && <div className="text-orange-600">Demande de libération: {p.details.releasedBy || 'vendeur'}</div>}
                      </div>
                    )}
                  </div>
                )}
                {p.reason && <div className="text-xs text-red-600">Motif rejet: {p.reason}</div>}
                {/* Seller actions: request release or mark delivery */}
                {p.type === 'payment' && p.id && (
                  <div className="mt-2 flex items-center gap-2">
                    <button className="text-sm bg-blue-600 text-white px-2 py-1 rounded" onClick={async () => {
                      // try API first, fallback to local service
                      try {
                        const res = await fetch(`${apiBase}/payments/${encodeURIComponent(p.id)}/release`, { method: 'POST' });
                        if (res.ok) {
                          setDevMessage('Demande de libération envoyée (API).');
                        } else {
                          // fallback to local service
                          await requestReleaseBySeller({ transactionId: p.id });
                          setDevMessage('Demande de libération traitée (local).');
                        }
                      } catch (e) {
                        await requestReleaseBySeller({ transactionId: p.id });
                        setDevMessage('Demande de libération traitée (local).');
                      }
                      setTimeout(() => setDevMessage(null), 3000);
                    }}>Demander libération</button>
                    <button className="text-sm bg-green-600 text-white px-2 py-1 rounded" onClick={async () => {
                      try {
                        const res = await fetch(`${apiBase}/payments/${encodeURIComponent(p.id)}/confirm-delivery`, { method: 'POST' });
                        if (res.ok) {
                          setDevMessage('Livraison confirmée (API).');
                        } else {
                          await markDeliveryAndTryProcess({ transactionId: p.id });
                          setDevMessage('Livraison confirmée (local).');
                        }
                      } catch (e) {
                        await markDeliveryAndTryProcess({ transactionId: p.id });
                        setDevMessage('Livraison confirmée (local).');
                      }
                      // update local UI: mark as available if applicable
                      setLocalPayments(prev => {
                        const history = (prev.history || []).map(h => h.id === p.id ? { ...h, status: 'completed' } : h);
                        return { ...prev, balance: Number(prev.balance || 0) + Number(p.amount || 0), pending: Math.max(0, (prev.pending || 0) - Number(p.amount || 0)), history };
                      });
                      setTimeout(() => setDevMessage(null), 3000);
                    }}>Confirmer livraison</button>
                  </div>
                )}
              </div>
              <div className="text-right flex flex-col items-end gap-2">
                <div className={`font-bold ${p.type === 'withdrawal' ? 'text-yellow-700' : 'text-orange-700'}`}>{fmt(p.amount)} FCFA</div>
                <div className="text-sm text-gray-600">{p.status}</div>
                {showAdmin && p.type === 'withdrawal' && p.status !== 'Payé' && (
                  <div className="flex items-center gap-2">
                    <button onClick={() => handleApproveWithdrawal(i)} className="text-sm bg-green-600 text-white px-2 py-1 rounded">Approuver</button>
                    <button onClick={() => handleRejectWithdrawal(i, 'Informations invalides')} className="text-sm bg-red-600 text-white px-2 py-1 rounded">Rejeter</button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Modal simple pour demander un retrait */}
      {showWithdraw && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-lg p-6 w-[90%] max-w-md">
            <h3 className="text-lg font-bold mb-2">Demande de retrait</h3>
            <div className="text-sm text-gray-600 mb-3">Choisissez la méthode de retrait et indiquez le montant.</div>
            <div className="space-y-3">
              <input type="number" className="w-full border rounded px-3 py-2" placeholder="Montant en FCFA" value={withdrawAmount} onChange={e => setWithdrawAmount(e.target.value)} />
              <div>
                <label className="text-sm text-gray-600 mr-2">Méthode :</label>
                <select value={withdrawMethod} onChange={e => setWithdrawMethod(e.target.value)} className="border rounded px-2 py-1">
                  <option value="mtn">MTN Mobile Money</option>
                  <option value="moov">Moov Money</option>
                  <option value="bank">Virement bancaire (local)</option>
                </select>
              </div>
              <input type="text" className="w-full border rounded px-3 py-2" placeholder="Détails (numéro mobile ou motif)" value={withdrawDetails} onChange={e => setWithdrawDetails(e.target.value)} />
            </div>
            <div className="mt-4 flex items-center gap-2">
              <button onClick={handleRequestWithdrawal} className="bg-orange-500 text-white px-4 py-2 rounded-full">Envoyer la demande</button>
              <button onClick={() => setShowWithdraw(false)} className="text-sm text-gray-600">Annuler</button>
            </div>
            {withdrawMessage && <div className={`mt-3 text-sm ${withdrawMessage.type === 'error' ? 'text-red-600' : 'text-green-600'}`}>{withdrawMessage.text}</div>}
          </div>
        </div>
      )}

      {/* Modifier infos bancaires */}
      <section className="bg-white rounded-xl shadow p-6 mb-4 max-w-lg">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Modifier mes infos bancaires</h2>
        <div className="flex flex-col gap-2">
          <input type="text" placeholder="IBAN" value={bankInfo.iban} onChange={e => setBankInfo({ ...bankInfo, iban: e.target.value })} className="border rounded px-3 py-2" />
          <input type="text" placeholder="BIC" value={bankInfo.bic} onChange={e => setBankInfo({ ...bankInfo, bic: e.target.value })} className="border rounded px-3 py-2" />
          <button className="bg-orange-500 text-white font-bold py-2 px-6 rounded-full shadow-lg mt-2" onClick={() => onUpdateBank(bankInfo)}>Enregistrer</button>
        </div>
      </section>

      {/* Méthodes de retrait enregistrées */}
      <section className="bg-white rounded-xl shadow p-6 mb-4 max-w-2xl">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-semibold text-orange-700">Méthodes de retrait enregistrées</h3>
          <div className="text-sm text-gray-500">Enregistrez vos numéros MTN/Moov ou compte bancaire</div>
        </div>
        <div className="space-y-3">
          {savedWithdrawMethods.map(m => (
            <div key={m.id} className="flex items-center justify-between p-3 border rounded-lg">
              <div>
                <div className="font-semibold">{m.label}</div>
                <div className="text-xs text-gray-500">{m.details || <em>Non renseigné</em>}</div>
              </div>
              <div className="flex items-center gap-2">
                <button className="text-sm text-blue-600" onClick={() => { setWithdrawMethod(m.type); setWithdrawDetails(m.details || ''); setShowWithdraw(true); }}>Utiliser</button>
                <button className="text-sm text-red-500" onClick={() => removeSavedWithdrawMethod(m.id)}>Supprimer</button>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 border-t pt-3">
          <h4 className="text-sm font-semibold mb-2">Ajouter une méthode de retrait</h4>
          <AddWithdrawMethodForm onAdd={addSavedWithdrawMethod} />
        </div>
      </section>
    </div>
  );
}

// Petit formulaire embarqué pour ajouter une méthode de retrait
function AddWithdrawMethodForm({ onAdd }) {
  const [type, setType] = useState('mtn');
  const [label, setLabel] = useState('');
  const [details, setDetails] = useState('');

  const submit = () => {
    if (!label) return;
    onAdd({ type, label: label || (type === 'bank' ? 'Compte bancaire' : (type === 'mtn' ? 'MTN' : 'Moov')), details });
    setLabel(''); setDetails(''); setType('mtn');
  };

  return (
    <div className="grid gap-2 md:grid-cols-3 md:items-center">
      <select value={type} onChange={e => setType(e.target.value)} className="border rounded px-2 py-1">
        <option value="mtn">MTN Mobile Money</option>
        <option value="moov">Moov Money</option>
        <option value="bank">Virement bancaire</option>
      </select>
      <input value={label} onChange={e=>setLabel(e.target.value)} placeholder="Libellé (ex: Compte principal)" className="border rounded px-3 py-2" />
      <div className="flex items-center gap-2">
        <input value={details} onChange={e=>setDetails(e.target.value)} placeholder="Détails (numéro IBAN ou mobile)" className="border rounded px-3 py-2 w-full" />
        <button onClick={submit} className="bg-green-600 text-white px-3 py-2 rounded-md">Ajouter</button>
      </div>
    </div>
  );
}
