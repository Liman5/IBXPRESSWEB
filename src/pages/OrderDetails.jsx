import React from 'react';
import { useParams, Link } from 'react-router-dom';

// Petit mock identique à MyOrders pour démo. Plus tard, on utilisera Firestore.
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

const getStatusLabel = (status) => {
  if (status === 'in_transit') return 'En transit';
  if (status === 'delivered') return 'Livré';
  if (status === 'processing') return 'En traitement';
  return status;
};

export default function OrderDetails() {
  const { orderId } = useParams();
  const order = MOCK_ORDERS.find(o => o.id === orderId);

  if (!order) {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <h1 className="text-2xl font-bold mb-4 text-orange-600">Détails de la commande</h1>
        <div className="text-gray-600 mb-4">Commande introuvable: <strong>{orderId}</strong></div>
        <Link to="/my-orders" className="inline-block px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700">Retour aux commandes</Link>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <header className="mb-4">
        <h1 className="text-2xl font-extrabold text-orange-600">Détails de la commande <span className="text-gray-700 font-medium">{order.id}</span></h1>
        <div className="text-sm text-gray-500">Passée le {new Date(order.date).toLocaleString('fr-FR')}</div>
      </header>

      <div className="mb-4">
        <span className="px-3 py-1 rounded-full bg-gray-50 text-gray-800 font-medium border">{getStatusLabel(order.status)}</span>
      </div>

      <div className="bg-white rounded-xl shadow p-4 mb-4 divide-y">
        {order.items.map((it, idx) => (
          <div key={idx} className="flex items-center gap-4 py-3">
            <img src={it.image} alt={it.title} className="w-24 h-24 object-cover rounded-lg border" />
            <div className="flex-1">
              <div className="font-semibold text-lg">{it.title}</div>
              <div className="text-sm text-gray-500 mt-1">Quantité: {it.quantity}</div>
            </div>
            <div className="text-right">
              <div className="font-semibold">{new Intl.NumberFormat('fr-FR', { style: 'currency', currency: order.currency }).format(it.price)}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="flex justify-between items-center mt-4 border-t pt-4">
        <div className="text-lg text-gray-700">Total</div>
        <div className="text-2xl font-extrabold text-orange-600">{new Intl.NumberFormat('fr-FR', { style: 'currency', currency: order.currency }).format(order.total)}</div>
      </div>

      <div className="mt-6 flex gap-3">
        <Link to="/my-orders" className="inline-block px-4 py-2 bg-gray-100 text-gray-700 rounded hover:bg-gray-200">Retour</Link>
        <button className="inline-block px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700">Contacter le support</button>
      </div>
    </div>
  );
}
