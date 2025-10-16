import React from "react";

export default function DashboardOrders({ orders, onUpdateStatus }) {
  return (
    <div className="space-y-8">
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Commandes reçues</h2>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-orange-50">
              <th className="p-2">Commande</th>
              <th className="p-2">Produit</th>
              <th className="p-2">Quantité</th>
              <th className="p-2">Prix total</th>
              <th className="p-2">Client</th>
              <th className="p-2">Statut</th>
              <th className="p-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {orders.map(o => (
              <tr key={o.id} className="border-b">
                <td className="p-2 font-semibold">#{o.id}</td>
                <td className="p-2">{o.product}</td>
                <td className="p-2">{o.quantity ?? 1}</td>
                <td className="p-2 text-orange-700 font-bold">{o.amount} FCFA</td>
                <td className="p-2">{o.customer}</td>
                <td className="p-2">
                  <span className={`px-2 py-1 rounded text-xs font-bold ${o.status === 'Livré' ? 'bg-green-100 text-green-700' : o.status === 'En traitement' ? 'bg-yellow-100 text-yellow-700' : o.status === 'En attente' ? 'bg-gray-100 text-gray-700' : 'bg-blue-100 text-blue-700'}`}>{o.status}</span>
                </td>
                <td className="p-2">
                  {o.status !== 'Livré' && (
                    <div className="flex gap-2">
                      {o.status === 'En attente' && <button className="bg-blue-500 text-white px-2 py-1 rounded text-xs" onClick={() => onUpdateStatus(o.id, 'En traitement')}>Confirmer</button>}
                      {o.status === 'En traitement' && <button className="bg-orange-500 text-white px-2 py-1 rounded text-xs" onClick={() => onUpdateStatus(o.id, 'Expédié')}>Ajouter suivi</button>}
                      {o.status === 'Expédié' && <button className="bg-green-500 text-white px-2 py-1 rounded text-xs" onClick={() => onUpdateStatus(o.id, 'Livré')}>Marquer comme livré</button>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
