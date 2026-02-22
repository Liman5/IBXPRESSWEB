// src/pages/SellerDashboard.jsx
import React, { useState, useEffect } from 'react';
import { addVendorProduct, loadVendorProducts } from '../services/vendorStore';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import DashboardOverview from '../components/dashboard/DashboardOverview';
import DashboardProducts from '../components/dashboard/DashboardProducts';
import DashboardOrders from '../components/dashboard/DashboardOrders';
import DashboardShipping from '../components/dashboard/DashboardShipping';
import DashboardPayments from '../components/dashboard/DashboardPayments';
import DashboardTheme from '../components/dashboard/DashboardTheme';
import DashboardSupport from '../components/dashboard/DashboardSupport';

// Mock API for products and orders
const fetchProducts = async () => {
  const res = await fetch('https://fakestoreapi.com/products');
  return await res.json();
};
const fetchOrders = async () => {
  // Fake orders for demo
  return [
    { id: 'o1', customer: 'Alice', product: 'Casque Bluetooth', amount: 8500, status: 'En attente' },
    { id: 'o2', customer: 'Bob', product: 'Clavier sans fil', amount: 12000, status: 'Livré' },
  ];
};

export default function SellerDashboard() {
  const [profile, setProfile] = useState({
    name: 'Lomé Tech Shop',
    logo: '/images/logo.png',
    description: 'Vente d\'accessoires tech et téléphones. Garantie 12 mois, retours sous 14 jours.',
    rating: 4.7,
    reviews: 128,
    country: 'tg',
  });
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [editingProduct, setEditingProduct] = useState(null);
  const [newProduct, setNewProduct] = useState({ name: '', price: '', image: '' });
  const [step, setStep] = useState(1);
  const [shippingOptions, setShippingOptions] = useState([
    { id: 1, type: 'Standard', price: 2000, carrier: 'DHL', tracking: 'https://dhl.com/track/123' },
    { id: 2, type: 'Express', price: 4000, carrier: 'FedEx', tracking: 'https://fedex.com/track/456' },
  ]);
  const [payments, setPayments] = useState({
    balance: 45000,
    history: [
      { date: '2025-10-01', amount: 20000, commission: 500, status: 'Payé' },
      { date: '2025-09-20', amount: 25000, commission: 600, status: 'Payé' },
    ],
  });
  const [currentTheme, setCurrentTheme] = useState(1);

  const vendorSlug = profile && profile.name
    ? profile.name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\w\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
    : 'vendor';

  useEffect(() => {
    fetchProducts().then(setProducts);
    const local = loadVendorProducts();
    if (local && local.length) setProducts((prev) => [...local, ...prev]);
    fetchOrders().then(setOrders);
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('ibx_vendor_profile_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        setProfile((p) => ({ ...p, ...parsed }));
      }
    } catch (e) { }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('ibx_vendor_profile_v1', JSON.stringify(profile));
    } catch (e) { }
  }, [profile]);

  const stats = {
    totalSales: 120000,
    orders: 34,
    rating: 4.7,
    lowStock: 2,
  };
  const popularProducts = products.slice(0, 4);
  const recentOrders = orders.slice(0, 4);
  const notifications = [
    'Stock faible sur Casque Bluetooth',
    'Nouvelle commande de Alice',
    'Paiement reçu de Bob',
  ];

  const handleCreateProduct = (prod) => {
    const saved = addVendorProduct(prod);
    setProducts((prev) => [saved, ...prev]);
  };
  const handleUpdateProduct = (prod) => {
    setProducts(products.map((p) => (p.id === prod.id ? prod : p)));
  };
  const handleDeleteProduct = (id) => {
    setProducts(products.filter((p) => p.id !== id));
  };

  const handleUpdateOrderStatus = (id, status) => {
    setOrders(orders.map((o) => (o.id === id ? { ...o, status } : o)));
  };

  const handleCreateShipping = (opt) => {
    setShippingOptions([...shippingOptions, { ...opt, id: Date.now() }]);
  };
  const handleUpdateShipping = (opt) => {
    setShippingOptions(shippingOptions.map((o) => (o.id === opt.id ? opt : o)));
  };
  const handleDeleteShipping = (id) => {
    setShippingOptions(shippingOptions.filter((o) => o.id !== id));
  };

  const handleConnectStripe = () => {
    alert('Connexion Stripe simulée');
  };
  const handleUpdateBank = (bankInfo) => {
    alert('Infos bancaires enregistrées : ' + JSON.stringify(bankInfo));
  };
  const handleChangeTheme = (themeId) => {
    setCurrentTheme(themeId);
  };
  const handleCustomize = (custom) => {
    alert('Personnalisation enregistrée : ' + JSON.stringify(custom));
  };

  const tabs = [
    { id: 1, label: 'Accueil', icon: 'dashboard' },
    { id: 2, label: 'Produits', icon: 'inventory_2' },
    { id: 3, label: 'Commandes', icon: 'receipt_long' },
    { id: 4, label: 'Livraison', icon: 'local_shipping' },
    { id: 5, label: 'Paiements', icon: 'payments' },
    { id: 6, label: 'Thèmes', icon: 'palette' },
    { id: 7, label: 'Support', icon: 'help_center' },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100">
      <Navbar showSearchBar={false} />

      {/* Header Section with Stats */}
      <div className="bg-white border-b border-gray-200 shadow-sm sticky top-16 z-30">
        <div className="max-w-7xl mx-auto px-4 py-6">
          {/* Top Header */}
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mb-6 pb-6 border-b border-gray-200">
            <div className="flex items-center gap-4 w-full md:w-auto">
              <img
                src={profile.logo}
                alt="logo"
                className="w-12 h-12 md:w-14 md:h-14 rounded-full border-4 border-orange-300 shadow"
              />
              <div className="flex-1">
                <h1 className="text-2xl md:text-3xl font-bold text-gray-900 flex items-center gap-2">
                  <span className="material-icons">dashboard</span>
                  <span className="line-clamp-1">{profile.name}</span>
                </h1>
                <p className="text-sm text-gray-600">Gestion de votre boutique</p>
              </div>
            </div>
            <Link
              to={`/store/${vendorSlug}`}
              className="inline-flex items-center justify-center md:justify-start gap-2 bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white font-bold px-4 md:px-6 py-2 rounded-lg shadow-md transition whitespace-nowrap text-sm md:text-base w-full md:w-auto"
            >
              <span className="material-icons">storefront</span>
              <span>Voir ma boutique</span>
            </Link>
          </div>

          {/* Quick Stats */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 mb-6">
            <div className="bg-gradient-to-br from-orange-50 to-orange-100 rounded-lg p-3 md:p-4">
              <div className="flex items-center gap-3">
                <div className="bg-orange-500 rounded-full p-2 md:p-3">
                  <span className="material-icons text-white text-lg md:text-2xl">trending_up</span>
                </div>
                <div>
                  <p className="text-xs text-gray-600">Ventes totales</p>
                  <p className="text-lg md:text-xl font-bold text-gray-900">{Math.round(stats.totalSales / 1000)}K</p>
                </div>
              </div>
            </div>
            <div className="bg-gradient-to-br from-blue-50 to-blue-100 rounded-lg p-3 md:p-4">
              <div className="flex items-center gap-3">
                <div className="bg-blue-500 rounded-full p-2 md:p-3">
                  <span className="material-icons text-white text-lg md:text-2xl">shopping_bag</span>
                </div>
                <div>
                  <p className="text-xs text-gray-600">Commandes</p>
                  <p className="text-lg md:text-xl font-bold text-gray-900">{stats.orders}</p>
                </div>
              </div>
            </div>
            <div className="bg-gradient-to-br from-yellow-50 to-yellow-100 rounded-lg p-3 md:p-4">
              <div className="flex items-center gap-3">
                <div className="bg-yellow-500 rounded-full p-2 md:p-3">
                  <span className="material-icons text-white text-lg md:text-2xl">star</span>
                </div>
                <div>
                  <p className="text-xs text-gray-600">Note</p>
                  <p className="text-lg md:text-xl font-bold text-gray-900">{stats.rating}</p>
                </div>
              </div>
            </div>
            <div className="bg-gradient-to-br from-red-50 to-red-100 rounded-lg p-3 md:p-4">
              <div className="flex items-center gap-3">
                <div className="bg-red-500 rounded-full p-2 md:p-3">
                  <span className="material-icons text-white text-lg md:text-2xl">warning</span>
                </div>
                <div>
                  <p className="text-xs text-gray-600">Stock faible</p>
                  <p className="text-lg md:text-xl font-bold text-gray-900">{stats.lowStock}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Tabs Navigation */}
          <div className="overflow-x-auto no-scrollbar -mx-4 px-4">
            <div className="flex gap-1 min-w-full">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setStep(tab.id)}
                  className={`flex items-center gap-2 px-3 md:px-4 py-3 font-medium text-xs md:text-sm border-b-2 transition whitespace-nowrap ${
                    step === tab.id
                      ? 'border-orange-500 text-orange-600 bg-orange-50'
                      : 'border-transparent text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                  }`}
                >
                  <span className="material-icons text-base md:text-lg">{tab.icon}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Content Section */}
      <div className="max-w-7xl mx-auto px-4 py-8">
        {step === 1 && (
          <div>
            <DashboardOverview
              stats={stats}
              popularProducts={popularProducts}
              recentOrders={recentOrders}
              notifications={notifications}
            />
          </div>
        )}
        {step === 2 && (
          <div>
            <DashboardProducts
              products={products}
              onCreate={handleCreateProduct}
              onUpdate={handleUpdateProduct}
              onDelete={handleDeleteProduct}
            />
          </div>
        )}
        {step === 3 && (
          <div>
            <DashboardOrders
              orders={orders}
              onUpdateStatus={handleUpdateOrderStatus}
            />
          </div>
        )}
        {step === 4 && (
          <div>
            <DashboardShipping
              shippingOptions={shippingOptions}
              onCreate={handleCreateShipping}
              onUpdate={handleUpdateShipping}
              onDelete={handleDeleteShipping}
            />
          </div>
        )}
        {step === 5 && (
          <div>
            <DashboardPayments
              payments={payments}
              onConnectStripe={handleConnectStripe}
              onUpdateBank={handleUpdateBank}
            />
          </div>
        )}
        {step === 6 && (
          <div>
            <DashboardTheme
              currentTheme={currentTheme}
              onChangeTheme={handleChangeTheme}
              onCustomize={handleCustomize}
            />
          </div>
        )}
        {step === 7 && (
          <div>
            <DashboardSupport />
          </div>
        )}
      </div>
    </div>
  );
}
