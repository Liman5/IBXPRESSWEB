// src/pages/MyOrders.jsx
import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';

export default function MyOrders() {
  const [orders, setOrders] = useState([]);

  const MOCK_ORDERS = [
    {
      id: 'ORDER001',
      date: '2025-10-15T14:30:00Z',
      total: 59.99,
      currency: 'USD',
      status: 'in_transit',
      items: [
        {
          title: 'Montre connectée intelligente',
          image: 'https://fakestoreapi.com/img/71li-ujtlUL._AC_UX679_.jpg',
          quantity: 1,
          price: 59.99,
        },
      ],
    },
    {
      id: 'ORDER002',
      date: '2025-10-10T10:00:00Z',
      total: 39.95,
      currency: 'USD',
      status: 'delivered',
      items: [
        {
          title: 'Casque sans fil Bluetooth',
          image: 'https://fakestoreapi.com/img/81Zt42ioCgL._AC_SX679_.jpg',
          quantity: 1,
          price: 39.95,
        },
      ],
    },
    {
      id: 'ORDER003',
      date: '2025-09-25T09:45:00Z',
      total: 24.99,
      currency: 'USD',
      status: 'processing',
      items: [
        {
          title: 'Lunettes de soleil homme',
          image: 'https://fakestoreapi.com/img/71Yk7y3F8HL._AC_SX679_.jpg',
          quantity: 1,
          price: 24.99,
        },
      ],
    },
  ];

  useEffect(() => {
    console.debug('MyOrders mounted');
    setOrders(MOCK_ORDERS);
  }, []);

  const getStatusColor = (status) => {
    switch (status) {
      case 'pending': return 'bg-yellow-100 text-yellow-800';
      case 'paid': return 'bg-blue-100 text-blue-800';
      case 'processing': return 'bg-orange-100 text-orange-800';
      case 'shipped': return 'bg-purple-100 text-purple-800';
      case 'in_transit': return 'bg-cyan-100 text-cyan-800';
      case 'delivered': return 'bg-green-100 text-green-800';
      case 'cancelled': return 'bg-red-100 text-red-800';
      default: return 'bg-gray-100 text-gray-800';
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
  };

  const formatCurrency = (amount, currency) => {
    try {
      return new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).format(amount);
    } catch (e) {
      return `$${amount.toFixed(2)} ${currency}`;
    }
  };

  const formatDate = (iso) =>
    new Date(iso).toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100">
      <Navbar showSearchBar={false} />
      
      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between mb-8 gap-4">
          <div>
            <h1 className="text-3xl md:text-4xl font-bold text-gray-900 flex items-center gap-3">
              <span className="material-icons text-4xl">receipt_long</span>
              Mes Commandes
            </h1>
            <p className="text-gray-600 mt-1">{orders.length} commande{orders.length !== 1 ? 's' : ''}</p>
          </div>
          <Link 
            to="/profile"
            className="flex items-center gap-2 bg-white border-2 border-gray-200 hover:bg-gray-50 text-gray-700 font-semibold px-4 py-2 rounded-lg transition"
          >
            <span className="material-icons">arrow_back</span>
            Retour au profil
          </Link>
        </div>

        {orders.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-12 text-center">
            <span className="material-icons text-6xl text-gray-300 inline-block mb-4">shopping_bag</span>
            <h3 className="text-xl font-bold text-gray-900 mb-2">Aucune commande</h3>
            <p className="text-gray-600 mb-6">Vous n'avez encore passé aucune commande. Commencez vos achats dès maintenant!</p>
            <Link 
              to="/"
              className="inline-flex items-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-semibold px-6 py-3 rounded-lg transition"
            >
              <span className="material-icons">shopping_cart</span>
              Découvrir les produits
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => (
              <div
                key={order.id}
                className="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all overflow-hidden"
              >
                <div className="p-6">
                  <div className="flex flex-col lg:flex-row gap-6">
                    {/* Left: Image */}
                    <div className="relative flex-shrink-0">
                      <img
                        src={order.items[0].image}
                        alt={order.items[0].title}
                        className="w-24 h-24 rounded-lg object-cover border border-gray-200"
                      />
                      {order.items.length > 1 && (
                        <div className="absolute -top-2 -right-2 bg-orange-500 text-white px-2 py-1 rounded-full text-xs font-bold">
                          +{order.items.length - 1}
                        </div>
                      )}
                    </div>

                    {/* Middle: Details */}
                    <div className="flex-1 min-w-0">
                      <h2 className="text-lg font-bold text-gray-900 mb-2 line-clamp-2">{order.items[0].title}</h2>
                      <div className="space-y-1 text-sm">
                        <p className="text-gray-600">
                          <span className="font-semibold">Commande:</span> {order.id}
                        </p>
                        <p className="text-gray-600">
                          <span className="font-semibold">Date:</span> {formatDate(order.date)}
                        </p>
                        {order.items.length > 0 && (
                          <p className="text-gray-600">
                            <span className="font-semibold">Quantité:</span> {order.items.reduce((sum, item) => sum + item.quantity, 0)}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Right: Status & Total & Action */}
                    <div className="flex flex-col gap-3 lg:items-end lg:text-right">
                      <span className={`inline-block px-4 py-2 rounded-full text-sm font-bold ${getStatusColor(order.status)}`}>
                        {statusLabel(order.status)}
                      </span>
                      <div>
                        <p className="text-sm text-gray-600">Total</p>
                        <p className="text-2xl font-bold text-orange-600">{formatCurrency(order.total, order.currency)}</p>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <Link 
                          to={`/orders/${order.id}`}
                          className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2 rounded-lg transition"
                        >
                          <span className="material-icons text-base">visibility</span>
                          <span className="hidden sm:inline">Détails</span>
                        </Link>
                        <Link 
                          to={`/orders/${order.id}`}
                          className="flex items-center justify-center gap-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold px-4 py-2 rounded-lg transition"
                        >
                          <span className="material-icons text-base">local_shipping</span>
                          <span className="hidden sm:inline">Suivi</span>
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
