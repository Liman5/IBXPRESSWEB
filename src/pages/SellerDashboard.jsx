import React, { useState, useEffect } from "react";
import { addVendorProduct, loadVendorProducts } from "../services/vendorStore";
import { Link } from "react-router-dom";
import DashboardOverview from "../components/dashboard/DashboardOverview";
import DashboardProducts from "../components/dashboard/DashboardProducts";
import DashboardOrders from "../components/dashboard/DashboardOrders";
import DashboardShipping from "../components/dashboard/DashboardShipping";
import DashboardPayments from "../components/dashboard/DashboardPayments";
import DashboardTheme from "../components/dashboard/DashboardTheme";
import DashboardSupport from "../components/dashboard/DashboardSupport";

// Mock API for products and orders
const fetchProducts = async () => {
  const res = await fetch("https://fakestoreapi.com/products");
  return await res.json();
};
const fetchOrders = async () => {
  // Fake orders for demo
  return [
    { id: "o1", customer: "Alice", product: "Casque Bluetooth", amount: 8500, status: "En attente" },
    { id: "o2", customer: "Bob", product: "Clavier sans fil", amount: 12000, status: "Livré" },
  ];
};

export default function SellerDashboard() {
  const [profile, setProfile] = useState({
    name: "Lomé Tech Shop",
    logo: "/images/logo.png",
    description: "Vente d’accessoires tech et téléphones. Garantie 12 mois, retours sous 14 jours.",
    rating: 4.7,
    reviews: 128,
    // ISO country code for the vendor (used for payment filtering & locality)
    country: 'tg',
  });
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [editingProduct, setEditingProduct] = useState(null);
  const [newProduct, setNewProduct] = useState({ name: "", price: "", image: "" });
  // Gestion des étapes
  const [step, setStep] = useState(1); // 1: Accueil, 2: Produits, 3: Commandes, 4: Livraison, 5: Paiements, 6: Thèmes, 7: Support
  const [shippingOptions, setShippingOptions] = useState([
    { id: 1, type: "Standard", price: 2000, carrier: "DHL", tracking: "https://dhl.com/track/123" },
    { id: 2, type: "Express", price: 4000, carrier: "FedEx", tracking: "https://fedex.com/track/456" },
  ]);
  // Paiements
  const [payments, setPayments] = useState({
    balance: 45000,
    history: [
      { date: "2025-10-01", amount: 20000, commission: 500, status: "Payé" },
      { date: "2025-09-20", amount: 25000, commission: 600, status: "Payé" },
    ],
  });
  // Thème & personnalisation
  const [currentTheme, setCurrentTheme] = useState(1);

  // Vendor slug used for store link (basic slugify)
    // Vendor slug used for store link (improved slugify: remove accents, keep alphanum and hyphens)
    const vendorSlug = profile && profile.name
      ? profile.name
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '') // remove diacritics
          .replace(/[^\w\s-]/g, '') // remove punctuation except hyphen/space
          .trim()
          .replace(/\s+/g, '-') // spaces -> hyphens
          .replace(/-+/g, '-') // collapse multiple hyphens
      : 'vendor';

  useEffect(() => {
  // Load public + vendor products
  fetchProducts().then(setProducts);
  // Ensure local vendor products are loaded into state as well (if any)
  const local = loadVendorProducts();
  if (local && local.length) setProducts(prev => [...local, ...prev]);
    fetchOrders().then(setOrders);
  }, []);

  // Load persisted vendor profile (if any) so we keep country and other settings
  useEffect(() => {
    try {
      const raw = localStorage.getItem('ibx_vendor_profile_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        setProfile(p => ({ ...p, ...parsed }));
      }
    } catch (e) { /* ignore */ }
  }, []);

  // Persist profile whenever it changes (debounced-ish by effect frequency)
  useEffect(() => {
    try {
      localStorage.setItem('ibx_vendor_profile_v1', JSON.stringify(profile));
    } catch (e) { /* ignore */ }
  }, [profile]);

  // Mock data for overview
  const stats = {
    totalSales: 120000,
    orders: 34,
    rating: 4.7,
    lowStock: 2,
  };
  const popularProducts = products.slice(0, 4);
  const recentOrders = orders.slice(0, 4);
  const notifications = [
    "Stock faible sur Casque Bluetooth",
    "Nouvelle commande de Alice",
    "Paiement reçu de Bob",
  ];

  // CRUD produits
  const handleCreateProduct = (prod) => {
  // persist in vendor store and update local state
  const saved = addVendorProduct(prod);
  setProducts(prev => [saved, ...prev]);
  };
  const handleUpdateProduct = (prod) => {
    setProducts(products.map(p => p.id === prod.id ? prod : p));
  };
  const handleDeleteProduct = (id) => {
    setProducts(products.filter(p => p.id !== id));
  };

  // Update order status
  const handleUpdateOrderStatus = (id, status) => {
    setOrders(orders.map(o => o.id === id ? { ...o, status } : o));
  };

  // Shipping options
  const handleCreateShipping = (opt) => {
    setShippingOptions([...shippingOptions, { ...opt, id: Date.now() }]);
  };
  const handleUpdateShipping = (opt) => {
    setShippingOptions(shippingOptions.map(o => o.id === opt.id ? opt : o));
  };
  const handleDeleteShipping = (id) => {
    setShippingOptions(shippingOptions.filter(o => o.id !== id));
  };

  // Paiements
  const handleConnectStripe = () => {
    alert("Connexion Stripe simulée");
  };
  const handleUpdateBank = (bankInfo) => {
    alert("Infos bancaires enregistrées : " + JSON.stringify(bankInfo));
  };
  const handleChangeTheme = (themeId) => {
    setCurrentTheme(themeId);
  };
  const handleCustomize = (custom) => {
    alert("Personnalisation enregistrée : " + JSON.stringify(custom));
  };

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-orange-50 via-white to-blue-50 flex flex-col items-center py-0 px-2">
      {/* Navbar Dashboard */}
      <nav className="w-full bg-white shadow-lg border-b border-orange-200 py-3 flex flex-wrap items-center justify-between sticky top-0 z-30 px-3 md:px-6">
        <span className="text-xl md:text-2xl font-bold text-orange-600 tracking-wide">My Dashboard</span>
        <div className="flex items-center gap-2 md:gap-3">
          <img src={profile.logo} alt="logo" className="w-8 h-8 md:w-10 md:h-10 rounded-full border-2 border-orange-300 shadow" />
          <span className="font-semibold text-orange-700 text-base md:text-lg">{profile.name}</span>
        </div>
      </nav>
      {/* Bouton accéder à la boutique du vendeur */}
      <div className="w-full max-w-7xl mx-auto px-2 md:px-6 mt-4 flex justify-end">
        <Link to={`/store/${vendorSlug}`} className="inline-flex items-center gap-2 bg-indigo-600 text-white px-4 py-2 rounded-full shadow hover:bg-indigo-700 transition">
          <span className="material-icons">store</span>
          Accéder à ma boutique
        </Link>
      </div>
  <div className="w-full mt-8 px-1 md:px-2 lg:px-4">
        <div className="flex overflow-x-auto no-scrollbar gap-1 mb-6 bg-white rounded-xl shadow border border-orange-100 px-1 py-2 w-full max-w-3xl mx-auto sticky top-16 z-20"
          style={{ WebkitOverflowScrolling: 'touch' }}>
          {/* Panel responsive, scroll horizontal sur mobile */}
          <button
            className={`flex flex-col items-center justify-center px-1 py-2 rounded-lg transition-all duration-150 min-w-[56px] md:min-w-[60px] ${step === 1 ? 'bg-orange-100 shadow text-orange-600' : 'hover:bg-gray-100 text-gray-700'}`}
            onClick={() => setStep(1)}
          >
            <span className="material-icons text-xl md:text-2xl text-black mb-1">dashboard</span>
            <span className="text-[10px] md:text-xs font-semibold">Accueil</span>
          </button>
          <button
            className={`flex flex-col items-center justify-center px-1 py-2 rounded-lg transition-all duration-150 min-w-[56px] md:min-w-[60px] ${step === 2 ? 'bg-orange-100 shadow text-orange-600' : 'hover:bg-gray-100 text-gray-700'}`}
            onClick={() => setStep(2)}
          >
            <span className="material-icons text-xl md:text-2xl text-black mb-1">inventory_2</span>
            <span className="text-[10px] md:text-xs font-semibold">Produits</span>
          </button>
          <button
            className={`flex flex-col items-center justify-center px-1 py-2 rounded-lg transition-all duration-150 min-w-[56px] md:min-w-[60px] ${step === 3 ? 'bg-orange-100 shadow text-orange-600' : 'hover:bg-gray-100 text-gray-700'}`}
            onClick={() => setStep(3)}
          >
            <span className="material-icons text-xl md:text-2xl text-black mb-1">receipt_long</span>
            <span className="text-[10px] md:text-xs font-semibold">Commandes</span>
          </button>
          <button
            className={`flex flex-col items-center justify-center px-1 py-2 rounded-lg transition-all duration-150 min-w-[56px] md:min-w-[60px] ${step === 4 ? 'bg-orange-100 shadow text-orange-600' : 'hover:bg-gray-100 text-gray-700'}`}
            onClick={() => setStep(4)}
          >
            <span className="material-icons text-xl md:text-2xl text-black mb-1">local_shipping</span>
            <span className="text-[10px] md:text-xs font-semibold">Livraison</span>
          </button>
          <button
            className={`flex flex-col items-center justify-center px-1 py-2 rounded-lg transition-all duration-150 min-w-[56px] md:min-w-[60px] ${step === 5 ? 'bg-orange-100 shadow text-orange-600' : 'hover:bg-gray-100 text-gray-700'}`}
            onClick={() => setStep(5)}
          >
            <span className="material-icons text-xl md:text-2xl text-black mb-1">payments</span>
            <span className="text-[10px] md:text-xs font-semibold">Paiements</span>
          </button>
          <button
            className={`flex flex-col items-center justify-center px-1 py-2 rounded-lg transition-all duration-150 min-w-[56px] md:min-w-[60px] ${step === 6 ? 'bg-orange-100 shadow text-orange-600' : 'hover:bg-gray-100 text-gray-700'}`}
            onClick={() => setStep(6)}
          >
            <span className="material-icons text-xl md:text-2xl text-black mb-1">palette</span>
            <span className="text-[10px] md:text-xs font-semibold">Thèmes</span>
          </button>
          <button
            className={`flex flex-col items-center justify-center px-1 py-2 rounded-lg transition-all duration-150 min-w-[56px] md:min-w-[60px] ${step === 7 ? 'bg-orange-100 shadow text-orange-600' : 'hover:bg-gray-100 text-gray-700'}`}
            onClick={() => setStep(7)}
          >
            <span className="material-icons text-xl md:text-2xl text-black mb-1">help_center</span>
            <span className="text-[10px] md:text-xs font-semibold">Support</span>
          </button>
        </div>
        <div className="mt-2">
          {step === 1 && (
            <DashboardOverview
              stats={stats}
              popularProducts={popularProducts}
              recentOrders={recentOrders}
              notifications={notifications}
            />
          )}
          {step === 2 && (
            <DashboardProducts
              products={products}
              onCreate={handleCreateProduct}
              onUpdate={handleUpdateProduct}
              onDelete={handleDeleteProduct}
            />
          )}
          {step === 3 && (
            <DashboardOrders
              orders={orders}
              onUpdateStatus={handleUpdateOrderStatus}
            />
          )}
          {step === 4 && (
            <DashboardShipping
              shippingOptions={shippingOptions}
              onCreate={handleCreateShipping}
              onUpdate={handleUpdateShipping}
              onDelete={handleDeleteShipping}
            />
          )}
          {step === 5 && (
            <DashboardPayments
              payments={payments}
              onConnectStripe={handleConnectStripe}
              onUpdateBank={handleUpdateBank}
            />
          )}
          {step === 6 && (
            <DashboardTheme
              currentTheme={currentTheme}
              onChangeTheme={handleChangeTheme}
              onCustomize={handleCustomize}
            />
          )}
          {step === 7 && (
            <DashboardSupport />
          )}
        </div>
      </div>
    </div>
  );
}
