// src/pages/MyOrders.jsx
import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";

export default function MyOrders() {
  const [orders, setOrders] = useState([]);

  const MOCK_ORDERS = [
    {
      id: "ORDER001",
      date: "2025-10-15T14:30:00Z",
      total: 59.99,
      currency: "USD",
      status: "in_transit",
      items: [
        {
          title: "Montre connectée intelligente",
          image: "https://fakestoreapi.com/img/71li-ujtlUL._AC_UX679_.jpg",
          quantity: 1,
          price: 59.99,
        },
      ],
    },
    {
      id: "ORDER002",
      date: "2025-10-10T10:00:00Z",
      total: 39.95,
      currency: "USD",
      status: "delivered",
      items: [
        {
          title: "Casque sans fil Bluetooth",
          image: "https://fakestoreapi.com/img/81Zt42ioCgL._AC_SX679_.jpg",
          quantity: 1,
          price: 39.95,
        },
      ],
    },
    {
      id: "ORDER003",
      date: "2025-09-25T09:45:00Z",
      total: 24.99,
      currency: "USD",
      status: "processing",
      items: [
        {
          title: "Lunettes de soleil homme",
          image: "https://fakestoreapi.com/img/71Yk7y3F8HL._AC_SX679_.jpg",
          quantity: 1,
          price: 24.99,
        },
      ],
    },
  ];

  useEffect(() => {
    // ⚙️ MOCK — on simulera Firestore plus tard
    console.debug('MyOrders mounted — setting mock orders');
    setOrders(MOCK_ORDERS);
  }, []);

  const getStatusColor = (status) => {
    switch (status) {
      case "pending":
        return "bg-yellow-100 text-yellow-800";
      case "paid":
        return "bg-blue-100 text-blue-800";
      case "processing":
        return "bg-orange-100 text-orange-800";
      case "shipped":
        return "bg-purple-100 text-purple-800";
      case "in_transit":
        return "bg-cyan-100 text-cyan-800";
      case "delivered":
        return "bg-green-100 text-green-800";
      case "cancelled":
        return "bg-red-100 text-red-800";
      default:
        return "bg-gray-100 text-gray-800";
    }
  };

  const statusLabel = (s) => {
    switch (s) {
      case 'in_transit': return 'En transit';
      case 'delivered': return 'Livré';
      case 'processing': return 'En traitement';
      case 'paid': return 'Payé';
      case 'pending': return 'En attente';
      case 'cancelled': return 'Annulé';
      default: return s;
    }
  }

  const formatCurrency = (amount, currency) => {
    try {
      return new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).format(amount);
    } catch (e) {
      return `${amount.toFixed(2)} ${currency}`;
    }
  }

  const formatDate = (iso) =>
    new Date(iso).toLocaleDateString("fr-FR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <header className="mb-6 p-6 rounded-2xl bg-gradient-to-r from-blue-50 to-pink-50 dark:from-gray-800 dark:to-gray-900 shadow-md border border-orange-100">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-orange-600">Mes commandes</h1>
            <p className="text-sm text-gray-600">Historique de vos commandes récentes. Cliquez sur une commande pour voir les détails.</p>
          </div>
          <div className="flex items-center gap-3">
            <Link to="/profile" className="text-sm text-gray-500 hover:underline">← Retour au profil</Link>
            <span className="text-sm text-gray-600">•</span>
            <div className="text-sm text-gray-700">Total commandes : <strong>{orders.length}</strong></div>
          </div>
        </div>
      </header>

  {/* Debug helper: bouton pour (re)remplir les mocks si vide */}
      <div className="mb-4 flex items-center gap-3">
        <div className="text-sm text-gray-600">Commandes trouvées : <strong>{orders.length}</strong></div>
        <button
          onClick={() => setOrders(MOCK_ORDERS)}
          className="px-3 py-1 bg-green-100 text-green-800 rounded text-sm"
        >
          Remplir les commandes de démo
        </button>
        <button
          onClick={() => setOrders([])}
          className="px-3 py-1 bg-gray-100 text-gray-800 rounded text-sm"
        >
          Vider
        </button>
      </div>

      {orders.length === 0 ? (
        <div className="text-gray-500">Vous n’avez encore passé aucune commande.</div>
      ) : (
        <div className="grid gap-4">
          {orders.map((order) => (
            <div
              key={order.id}
              className="bg-white border rounded-xl shadow-sm hover:shadow-md transition-all p-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-center"
            >
              {/* gauche: images + titre */}
              <div className="flex items-center gap-4 md:col-span-2">
                <div className="relative">
                  <img
                    src={order.items[0].image}
                    alt={order.items[0].title}
                    className="w-20 h-20 rounded-lg object-cover border"
                  />
                  {order.items.length > 1 && (
                    <div className="absolute -bottom-2 -right-2 bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full text-xs font-medium border border-white">+{order.items.length - 1}</div>
                  )}
                </div>

                <div>
                  <h2 className="font-semibold text-lg">{order.items[0].title}</h2>
                  <p className="text-sm text-gray-500">Commande n° {order.id}</p>
                  <p className="text-sm text-gray-500">Passée le {formatDate(order.date)}</p>
                </div>
              </div>

              {/* droite: statut / total / actions */}
              <div className="flex flex-col items-start md:items-end gap-3 md:col-span-1">
                <span className={`px-3 py-1 text-sm rounded-full font-medium ${getStatusColor(order.status)}`}>{statusLabel(order.status)}</span>

                <p className="text-sm mt-1 md:mt-0">Total : <strong>{formatCurrency(order.total, order.currency)}</strong></p>

                <div className="flex items-center gap-2">
                  <Link to={`/orders/${order.id}`} className="inline-block bg-blue-600 text-white px-4 py-1.5 rounded-lg text-sm hover:bg-blue-700 transition">Voir les détails</Link>
                  <Link to={`/orders/${order.id}`} className="inline-block text-sm text-gray-500 hover:underline">Suivre</Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
