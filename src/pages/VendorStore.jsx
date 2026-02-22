// src/pages/VendorStore.jsx
import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import { loadVendorProducts } from '../services/vendorStore';

function loadPaymentMethods() {
  try {
    const raw = localStorage.getItem('ibx_payment_methods_v1');
    return raw ? JSON.parse(raw) : [];
  } catch (e) { return []; }
}

export default function VendorStore() {
  const { vendorId } = useParams();
  const [vendor, setVendor] = useState(null);
  const [products, setProducts] = useState([]);
  const [sort, setSort] = useState('popular');
  const [followed, setFollowed] = useState(false);
  const [followMessage, setFollowMessage] = useState(false);
  const [paymentMethodsFiltered, setPaymentMethodsFiltered] = useState([]);

  useEffect(() => {
    setVendor({
      id: vendorId || 'lometech',
      name: 'Lomé Tech Shop',
      banner: '/images/banner.jpg',
      logo: '/images/logo.png',
      description: 'Vente d\'accessoires tech et téléphones. Garantie 12 mois, retours sous 14 jours.',
      location: 'Lomé, Togo',
      rating: 4.7,
      reviews: 128,
      verified: true,
      contactEmail: 'contact@lometec.tg'
    });

    const vendorProducts = loadVendorProducts();
    const vMapped = vendorProducts.map(p => ({
      id: p.id,
      name: p.title || p.name,
      price: p.price,
      image: (p.images && p.images[0]) || p.image || '/images/placeholder.png',
      popularity: Math.floor(Math.random() * 100),
      createdAt: p.createdAt || new Date().toISOString()
    }));

    fetch('https://fakestoreapi.com/products')
      .then(res => res.json())
      .then(data => {
        const remote = data.map(p => ({
          id: p.id,
          name: p.title,
          price: p.price,
          image: p.image,
          popularity: Math.floor(Math.random() * 100),
          createdAt: '2025-10-01'
        }));
        setProducts([...vMapped, ...remote]);
      });

    try {
      const f = localStorage.getItem(`follow_vendor_${vendorId || 'lometech'}`) === '1';
      setFollowed(f);
    } catch(e) {}

    const allMethods = loadPaymentMethods() || [];
    let clientCountry = null;
    try {
      const lang = (navigator && navigator.language) ? navigator.language : null;
      if (lang && lang.includes('-')) clientCountry = lang.split('-')[1].toLowerCase();
    } catch(e) { clientCountry = null; }
    
    let vendorCountry = null;
    try {
      const profileRaw = localStorage.getItem('ibx_vendor_profile_v1');
      if (profileRaw) {
        const prof = JSON.parse(profileRaw);
        vendorCountry = prof && prof.country ? prof.country.toLowerCase() : null;
      }
    } catch(e) { vendorCountry = null; }
    
    if (!vendorCountry && vendorId && vendorId.length >= 2) vendorCountry = vendorId.slice(-2).toLowerCase();

    const filtered = allMethods.filter(m => {
      if (!m || !m.scope) return true;
      if (m.scope === 'international') return true;
      if (m.scope === 'local') {
        if (!vendorCountry) return true;
        return clientCountry ? clientCountry === vendorCountry : true;
      }
      return true;
    });
    setPaymentMethodsFiltered(filtered);
  }, [vendorId]);

  const sorted = () => {
    const copy = [...products];
    switch (sort) {
      case 'new':
        return copy.sort((a,b)=> new Date(b.createdAt) - new Date(a.createdAt));
      case 'price_asc':
        return copy.sort((a,b)=> a.price - b.price);
      case 'price_desc':
        return copy.sort((a,b)=> b.price - a.price);
      default:
        return copy.sort((a,b)=> b.popularity - a.popularity);
    }
  };

  if (!vendor) return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100 flex items-center justify-center">
      <div className="text-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-orange-500 mx-auto mb-4"></div>
        <p className="text-gray-600 font-semibold">Chargement de la boutique...</p>
      </div>
    </div>
  );

  const toggleFollow = () => {
    const next = !followed;
    setFollowed(next);
    try { localStorage.setItem(`follow_vendor_${vendor.id}`, next ? '1' : '0'); } catch(e){}
    setFollowMessage(true);
    setTimeout(() => setFollowMessage(false), 2000);
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100">
      <Navbar showSearchBar={true} />

      {/* Banner Section */}
      <div className="relative bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 py-12">
          <div className="flex flex-col md:flex-row gap-8 items-start">
            {/* Logo */}
            <div className="flex-shrink-0">
              <div className="w-32 h-32 rounded-2xl overflow-hidden border-4 border-orange-200 shadow-lg bg-white flex items-center justify-center">
                <img src={vendor.logo} alt={vendor.name} className="w-full h-full object-cover" />
              </div>
            </div>

            {/* Info */}
            <div className="flex-1">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 mb-4">
                <h1 className="text-2xl md:text-4xl font-bold text-gray-900">{vendor.name}</h1>
                {vendor.verified && (
                  <span className="inline-flex items-center gap-1 bg-green-100 text-green-700 px-2 py-1 sm:px-3 sm:py-1 rounded-full text-xs sm:text-sm font-semibold w-fit">
                    <span className="material-icons text-base">verified</span> <span className="hidden sm:inline">Vérifié</span><span className="sm:hidden">Ok</span>
                  </span>
                )}
              </div>
              
              <div className="flex flex-col sm:flex-row flex-wrap items-start sm:items-center gap-2 sm:gap-4 text-gray-600 mb-4">
                <div className="flex items-center gap-2">
                  <span className="material-icons text-base sm:text-lg text-orange-600">location_on</span>
                  <span className="text-sm sm:text-base">{vendor.location}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="material-icons text-base sm:text-lg text-orange-600">star</span>
                  <span className="font-semibold text-gray-900">{vendor.rating}</span>
                  <span className="text-xs sm:text-sm">({vendor.reviews} avis)</span>
                </div>
              </div>

              <p className="text-gray-700 text-sm md:text-base mb-6">{vendor.description}</p>

              {/* Payment Methods */}
              {paymentMethodsFiltered.length > 0 && (
                <div className="flex items-center gap-3 mb-6">
                  <span className="text-sm font-semibold text-gray-700">Moyens de paiement:</span>
                  <div className="flex flex-wrap gap-2">
                    {paymentMethodsFiltered.map(m => (
                      <div key={m.id} className="w-12 h-8 bg-gray-100 rounded-lg overflow-hidden border border-gray-200 flex items-center justify-center hover:bg-gray-50 transition">
                        {m.logo ? <img src={m.logo} alt={m.name} className="object-contain h-full px-1" /> : <span className="text-xs text-gray-600 text-center px-1">{m.name}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row gap-2 sm:gap-3">
                <a 
                  href={`mailto:${vendor.contactEmail}`}
                  className="inline-flex items-center justify-center sm:justify-start gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 sm:px-6 py-2 sm:py-3 rounded-lg transition shadow-md text-sm sm:text-base"
                >
                  <span className="material-icons">email</span>
                  <span className="hidden sm:inline">Contacter</span><span className="sm:hidden">Email</span>
                </a>
                <button 
                  onClick={toggleFollow}
                  className={`inline-flex items-center justify-center sm:justify-start gap-2 font-semibold px-4 sm:px-6 py-2 sm:py-3 rounded-lg transition shadow-md text-sm sm:text-base ${
                    followed 
                      ? 'bg-gray-200 text-gray-800 hover:bg-gray-300' 
                      : 'bg-orange-500 text-white hover:bg-orange-600'
                  }`}
                >
                  <span className="material-icons">{followed ? 'favorite' : 'favorite_border'}</span>
                  <span className="hidden sm:inline">{followed ? 'Boutique suivie' : 'Suivre'}</span>
                </button>
                {followMessage && (
                  <div className="flex items-center gap-2 text-green-600 font-semibold">
                    <span className="material-icons text-base">check_circle</span>
                    <span className="text-xs sm:text-sm">{followed ? 'Suivi' : 'Non suivi'}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4 py-12">
        {/* Filters & Sort */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6 mb-10">
          <div className="flex gap-3">
            <a href="#products" className="p-3 bg-white rounded-lg border border-gray-200 hover:border-orange-500 text-gray-700 hover:text-orange-600 font-semibold transition flex items-center gap-2">
              <span className="material-icons">inventory_2</span> Produits
            </a>
            <a href="#about" className="p-3 bg-white rounded-lg border border-gray-200 hover:border-orange-500 text-gray-700 hover:text-orange-600 font-semibold transition flex items-center gap-2">
              <span className="material-icons">info</span> À propos
            </a>
            <a href="#policies" className="p-3 bg-white rounded-lg border border-gray-200 hover:border-orange-500 text-gray-700 hover:text-orange-600 font-semibold transition flex items-center gap-2">
              <span className="material-icons">description</span> Politiques
            </a>
          </div>

          <div className="flex items-center gap-3">
            <label className="font-semibold text-gray-700">Trier par:</label>
            <select 
              value={sort} 
              onChange={(e)=>setSort(e.target.value)}
              className="p-2 border-2 border-gray-200 rounded-lg focus:border-orange-500 focus:outline-none font-medium"
            >
              <option value="popular">Populaire</option>
              <option value="new">Nouveaux</option>
              <option value="price_asc">Prix croissant</option>
              <option value="price_desc">Prix décroissant</option>
            </select>
          </div>
        </div>

        {/* Products */}
        <section id="products" className="mb-16">
          <h2 className="text-3xl font-bold text-gray-900 mb-8 flex items-center gap-3">
            <span className="material-icons text-4xl text-orange-600">inventory_2</span>
            Nos Produits
          </h2>
          
          {sorted().length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-12 text-center">
              <span className="material-icons text-6xl text-gray-300 inline-block mb-4">shopping_bag</span>
              <h3 className="text-xl font-bold text-gray-900 mb-2">Aucun produit disponible</h3>
              <p className="text-gray-600">Cette boutique n'a pas encore de produits.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 md:gap-6">
              {sorted().map(p=> (
                <Link key={p.id} to={`/product/${p.id}`}>
                  <div className="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-lg transition-all overflow-hidden group">
                    {/* Image */}
                    <div className="relative w-full h-32 md:h-48 bg-gray-100 overflow-hidden flex items-center justify-center group-hover:bg-gray-200 transition">
                      <img src={p.image} alt={p.name} className="object-contain h-full w-full p-2 md:p-4 group-hover:scale-105 transition" />
                      <div className="absolute top-3 right-3 bg-orange-500 text-white px-3 py-1 rounded-full text-xs font-bold">
                        {p.popularity > 70 ? 'Tendance' : 'Nouveau'}
                      </div>
                    </div>

                    {/* Details */}
                    <div className="p-2 md:p-4">
                      <h3 className="font-bold text-gray-800 text-xs md:text-sm line-clamp-2 mb-1 md:mb-2 group-hover:text-orange-600 transition">{p.name}</h3>
                      
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-base md:text-2xl font-bold text-orange-600">{Math.round(p.price).toLocaleString()}</p>
                          <p className="text-xs text-gray-500">FCFA</p>
                        </div>
                        <button className="bg-orange-500 hover:bg-orange-600 text-white p-1 md:p-2 rounded-full transition shadow-md group-hover:scale-110 transition">
                          <span className="material-icons text-sm md:text-base">add_shopping_cart</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* About */}
        <section id="about" className="mb-16">
          <h2 className="text-3xl font-bold text-gray-900 mb-6 flex items-center gap-3">
            <span className="material-icons text-4xl text-orange-600">info</span>
            À propos de cette boutique
          </h2>
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-8">
            <p className="text-gray-700 text-lg leading-relaxed">{vendor.description}</p>
          </div>
        </section>

        {/* Policies */}
        <section id="policies" className="mb-16">
          <h2 className="text-3xl font-bold text-gray-900 mb-6 flex items-center gap-3">
            <span className="material-icons text-4xl text-orange-600">description</span>
            Politiques
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
              <div className="flex items-center gap-3 mb-4">
                <span className="material-icons text-orange-600 text-2xl">local_shipping</span>
                <h3 className="text-lg font-bold text-gray-900">Livraison</h3>
              </div>
              <p className="text-gray-700">Livraison standard en 3 à 7 jours ouvrables partout.</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
              <div className="flex items-center gap-3 mb-4">
                <span className="material-icons text-orange-600 text-2xl">assignment_return</span>
                <h3 className="text-lg font-bold text-gray-900">Retour</h3>
              </div>
              <p className="text-gray-700">Retour gratuit sous 14 jours si le produit ne convient pas.</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
              <div className="flex items-center gap-3 mb-4">
                <span className="material-icons text-orange-600 text-2xl">help_center</span>
                <h3 className="text-lg font-bold text-gray-900">Support</h3>
              </div>
              <p className="text-gray-700">Contactez-nous par email à <a href={`mailto:${vendor.contactEmail}`} className="text-blue-600 hover:underline font-semibold">{vendor.contactEmail}</a></p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
