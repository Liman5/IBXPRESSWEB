import React, { useState } from "react";

export default function DashboardPayments({ payments, onConnectStripe, onUpdateBank }) {
  const [bankInfo, setBankInfo] = useState({ iban: "", bic: "" });

  return (
    <div className="space-y-8">
      {/* Connecter Stripe */}
      <section className="bg-white rounded-xl shadow p-6 mb-4 max-w-lg">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Paiements / Stripe</h2>
        <button className="bg-purple-600 text-white font-bold py-2 px-6 rounded-full shadow-lg mb-4" onClick={onConnectStripe}>Connecter mon compte Stripe</button>
        <div className="text-gray-500 mb-2">Solde disponible : <span className="font-bold text-green-600">{payments?.balance ?? 0} FCFA</span></div>
      </section>

      {/* Historique des paiements */}
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Historique des paiements</h2>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-orange-50">
              <th className="p-2">Date</th>
              <th className="p-2">Montant</th>
              <th className="p-2">Commission</th>
              <th className="p-2">Statut</th>
            </tr>
          </thead>
          <tbody>
            {payments?.history?.map((p, i) => (
              <tr key={i} className="border-b">
                <td className="p-2">{p.date}</td>
                <td className="p-2 text-orange-700 font-bold">{p.amount} FCFA</td>
                <td className="p-2">{p.commission} FCFA</td>
                <td className="p-2">{p.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Modifier infos bancaires */}
      <section className="bg-white rounded-xl shadow p-6 mb-4 max-w-lg">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Modifier mes infos bancaires</h2>
        <div className="flex flex-col gap-2">
          <input type="text" placeholder="IBAN" value={bankInfo.iban} onChange={e => setBankInfo({ ...bankInfo, iban: e.target.value })} className="border rounded px-3 py-2" />
          <input type="text" placeholder="BIC" value={bankInfo.bic} onChange={e => setBankInfo({ ...bankInfo, bic: e.target.value })} className="border rounded px-3 py-2" />
          <button className="bg-orange-500 text-white font-bold py-2 px-6 rounded-full shadow-lg mt-2" onClick={() => onUpdateBank(bankInfo)}>Enregistrer</button>
        </div>
      </section>
    </div>
  );
}
