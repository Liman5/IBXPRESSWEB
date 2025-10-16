import React from "react";

export default function DashboardOverview({ stats, popularProducts, recentOrders, notifications }) {
  return (
    <div className="space-y-8">
      {/* Statistiques de ventes */}
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <h2 className="text-xl font-bold text-orange-700 mb-4">Statistiques de ventes</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
          <div className="flex flex-col items-center">
            <span className="material-icons text-4xl text-blue-600 mb-2">trending_up</span>
            <div className="text-2xl font-bold">{stats?.totalSales ?? 0} FCFA</div>
            <div className="text-gray-500">Ventes totales</div>
          </div>
          <div className="flex flex-col items-center">
            <span className="material-icons text-4xl text-green-600 mb-2">shopping_cart</span>
            <div className="text-2xl font-bold">{stats?.orders ?? 0}</div>
            <div className="text-gray-500">Commandes</div>
          </div>
          <div className="flex flex-col items-center">
            <span className="material-icons text-4xl text-yellow-500 mb-2">star</span>
            <div className="text-2xl font-bold">{stats?.rating ?? 0}</div>
            <div className="text-gray-500">Note moyenne</div>
          </div>
          <div className="flex flex-col items-center">
            <span className="material-icons text-4xl text-red-500 mb-2">inventory_2</span>
            <div className="text-2xl font-bold">{stats?.lowStock ?? 0}</div>
            <div className="text-gray-500">Stock faible</div>
          </div>
        </div>
      </section>

      {/* Produits populaires */}
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Produits populaires</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {popularProducts?.map(p => (
            <div key={p.id} className="border rounded-lg p-3 shadow bg-white flex flex-col items-center">
              <img src={p.image} alt={p.name} className="h-20 w-20 object-contain mb-2 rounded" />
              <div className="font-semibold text-base mb-1">{p.name}</div>
              <div className="text-orange-700 font-bold">{p.price} FCFA</div>
            </div>
          ))}
        </div>
      </section>

      {/* Commandes récentes */}
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Commandes récentes</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {recentOrders?.map(o => (
            <div key={o.id} className="border rounded-lg p-3 shadow flex flex-col">
              <div className="font-semibold">Commande #{o.id}</div>
              <div className="text-gray-700">Client : {o.customer}</div>
              <div className="text-gray-700">Produit : {o.product}</div>
              <div className="text-orange-700 font-bold">Montant : {o.amount} FCFA</div>
              <div className="text-sm text-gray-500">Statut : {o.status}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Notifications */}
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Notifications</h2>
        <ul className="list-disc pl-5 text-gray-700">
          {notifications?.length ? notifications.map((n, i) => (
            <li key={i}>{n}</li>
          )) : <li>Aucune notification</li>}
        </ul>
      </section>
    </div>
  );
}
