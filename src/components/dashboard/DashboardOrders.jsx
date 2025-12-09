import React from "react";

export default function DashboardOrders({ orders = [], onUpdateStatus }) {
  const statusStyles = (s) => {
    switch (s) {
      case 'Livré': return 'bg-green-100 text-green-800';
      case 'Expédié': return 'bg-blue-100 text-blue-800';
      case 'En traitement': return 'bg-yellow-100 text-yellow-800';
      case 'En attente': return 'bg-gray-100 text-gray-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-orange-700">Commandes reçues</h2>
          <div className="text-sm text-gray-500">Total : <span className="font-semibold text-gray-700">{orders.length}</span></div>
        </div>

        <div className="grid gap-4">
          {orders.length === 0 && (
            <div className="text-center text-gray-500 py-8">Aucune commande pour le moment.</div>
          )}

          {orders.map(o => (
            <div key={o.id} className="flex flex-col md:flex-row items-start md:items-center gap-4 p-4 border rounded-lg hover:shadow-md transition bg-white">
              {/* Left: product thumbnail + basic info */}
              <div className="flex items-center gap-4 w-full md:w-2/5">
                <div className="w-20 h-20 bg-gray-100 rounded-lg flex items-center justify-center overflow-hidden border">
                  {/* If product image exists use it, else placeholder */}
                  {o.image ? (
                    <img src={o.image} alt={o.product || o.name || 'produit'} className="object-contain w-full h-full" />
                  ) : (
                    <div className="text-gray-400">No image</div>
                  )}
                </div>
                <div className="flex-1">
                  <div className="text-sm text-gray-500">Commande <span className="font-mono text-xs text-gray-700">#{o.id}</span></div>
                  <div className="font-semibold text-gray-800">{o.product || o.name || 'Produit'}</div>
                  <div className="text-sm text-gray-500">{o.quantity ?? 1} × <span className="text-orange-700 font-bold">{o.amount} FCFA</span></div>
                </div>
              </div>

              {/* Right: status, customer and actions */}
              <div className="flex-1 w-full md:w-3/5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                  <div className={`px-3 py-1 rounded-full text-sm font-semibold ${statusStyles(o.status)}`}>{o.status}</div>
                  <div className="text-sm text-gray-600">Client : <span className="font-semibold text-gray-800">{o.customer}</span></div>
                  <div className="text-sm text-gray-500">{o.date || ''}</div>
                </div>

                <div className="flex items-center gap-2">
                  {o.status === 'En attente' && (
                    <button onClick={() => onUpdateStatus(o.id, 'En traitement')} className="px-3 py-2 bg-blue-600 text-white rounded-md text-sm font-semibold hover:bg-blue-700 transition">Confirmer</button>
                  )}
                  {o.status === 'En traitement' && (
                    <button onClick={() => onUpdateStatus(o.id, 'Expédié')} className="px-3 py-2 bg-orange-500 text-white rounded-md text-sm font-semibold hover:bg-orange-600 transition">Ajouter suivi</button>
                  )}
                  {o.status === 'Expédié' && (
                    <button onClick={() => onUpdateStatus(o.id, 'Livré')} className="px-3 py-2 bg-green-600 text-white rounded-md text-sm font-semibold hover:bg-green-700 transition">Marquer comme livré</button>
                  )}
                  <button className="px-3 py-2 border rounded-md text-sm text-gray-600 hover:bg-gray-50">Voir</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
