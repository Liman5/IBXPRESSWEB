import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';

export default function VendorStore() {
  const { vendorId } = useParams();
  const [vendor, setVendor] = useState(null);
  const [products, setProducts] = useState([]);
  const [sort, setSort] = useState('popular');
  const [followed, setFollowed] = useState(false);
  const [followMessage, setFollowMessage] = useState(false);

  useEffect(() => {
    // MOCK vendor info
    setVendor({
      id: vendorId || 'lometech',
      name: 'Lomé Tech Shop',
      banner: '/images/banner.jpg',
      logo: '/images/logo.png',
      description: 'Vente d’accessoires tech et téléphones. Garantie 12 mois, retours sous 14 jours.',
      location: 'Lomé, Togo',
      verified: true,
      contactEmail: 'contact@lometec.tg'
    });

    // Fetch products from fakestoreapi
    fetch('https://fakestoreapi.com/products')
      .then(res => res.json())
      .then(data => {
        setProducts(data.map(p => ({
          id: p.id,
          name: p.title,
          price: p.price,
          image: p.image,
          popularity: Math.floor(Math.random() * 100),
          createdAt: '2025-10-01'
        })));
      });

    // load follow state from localStorage
    try {
      const f = localStorage.getItem(`follow_vendor_${vendorId || 'lometech'}`) === '1';
      setFollowed(f);
    } catch(e) {}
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
      default: // popular
        return copy.sort((a,b)=> b.popularity - a.popularity);
    }
  };

  if (!vendor) return <div className="p-6">Chargement de la boutique...</div>;
  const toggleFollow = () => {
    const next = !followed;
    setFollowed(next);
    try { localStorage.setItem(`follow_vendor_${vendor.id}`, next ? '1' : '0'); } catch(e){}
  // feedback message
  setFollowMessage(true);
  setTimeout(() => setFollowMessage(false), 2000);
  }

  return (
    <div className="w-full bg-gradient-to-br from-orange-50 via-white to-blue-50 min-h-screen">
      {/* Banner */}
      <div className="relative mb-16">
        <img src={vendor.banner} alt="banner" className="w-full h-56 md:h-72 object-cover rounded-b-3xl shadow-lg" />
        <div className="absolute -bottom-14 left-8 flex items-center gap-6">
          <div className="bg-white rounded-full shadow-xl p-2 border-4 border-orange-200">
            <img src={vendor.logo} alt="logo" className="w-24 h-24 rounded-full object-cover" />
          </div>
          <div className="bg-white/90 p-5 rounded-2xl shadow-lg border border-orange-100 min-w-[220px]">
            <div className="flex items-center gap-2 mb-1">
              <h2 className="text-2xl font-bold text-orange-700">{vendor.name}</h2>
              {vendor.verified && <span className="text-base text-green-600 font-semibold">✔ Vérifié</span>}
            </div>
            <div className="text-sm text-gray-600 mb-1">{vendor.location}</div>
            <div className="text-xs text-gray-500">{vendor.contactEmail}</div>
          </div>
        </div>
      </div>

      <main className="p-6 max-w-7xl mx-auto pt-10">
        {/* actions */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6 mb-8">
          <div>
            <p className="text-gray-700 mb-3 text-lg font-medium">{vendor.description}</p>
            <div className="flex items-center gap-4">
              <a href={`mailto:${vendor.contactEmail}`} className="inline-block px-5 py-2 bg-blue-600 text-white rounded-full shadow hover:bg-blue-700 transition">Contacter</a>
              <button onClick={toggleFollow} aria-pressed={followed} className={`${followed ? 'bg-gray-200 text-gray-800 border' : 'bg-orange-500 text-white'} px-5 py-2 rounded-full shadow font-semibold hover:bg-orange-600 transition`}>{followed ? 'Suivi' : 'Suivre la boutique'}</button>
              {followMessage && <span className="text-sm text-green-600 ml-2">{followed ? 'Vous suivez cette boutique' : 'Vous ne suivez plus'}</span>}
            </div>
          </div>

          <div className="flex items-center gap-4">
            <nav className="text-base text-gray-600 flex gap-6 font-semibold">
              <a href="#products" className="hover:underline">Produits</a>
              <a href="#about" className="hover:underline">À propos</a>
              <a href="#policies" className="hover:underline">Politiques</a>
            </nav>
            <div className="flex items-center gap-2">
              <label className="text-sm text-gray-600">Trier :</label>
              <select value={sort} onChange={(e)=>setSort(e.target.value)} className="p-2 border rounded-full shadow">
                <option value="popular">Populaire</option>
                <option value="new">Nouveaux</option>
                <option value="price_asc">Prix croissant</option>
                <option value="price_desc">Prix décroissant</option>
              </select>
            </div>
          </div>
        </div>

        {/* Products grid */}
        <section id="products" className="mb-12">
          <h3 className="text-xl font-bold mb-6 text-orange-700">Produits</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-8">
            {sorted().map(p=> (
              <div key={p.id} className="border rounded-2xl p-4 shadow-lg hover:shadow-2xl transition bg-white flex flex-col">
                <Link to={`/product/${p.id}`} className="block">
                  <div className="w-full h-48 bg-gray-100 rounded-xl overflow-hidden flex items-center justify-center mb-3">
                    <img src={p.image} alt={p.name} className="object-contain h-full w-full" />
                  </div>
                  <h4 className="mt-2 font-semibold text-base text-gray-800">{p.name}</h4>
                </Link>
                <div className="mt-3 flex items-center justify-between">
                  <div className="text-lg text-orange-700 font-bold">{p.price.toLocaleString()} FCFA</div>
                  <button className="px-4 py-2 bg-black text-white rounded-full text-sm font-semibold shadow hover:bg-gray-800 transition">Ajouter</button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* About & Policies */}
        <section id="about" className="mb-10">
          <h3 className="text-xl font-bold mb-3 text-orange-700">À propos</h3>
          <div className="text-gray-700 text-base bg-white rounded-xl p-4 shadow border border-orange-100">{vendor.description}</div>
        </section>

        <section id="policies" className="mb-10">
          <h3 className="text-xl font-bold mb-3 text-orange-700">Politiques</h3>
          <ul className="text-gray-700 list-disc pl-5 bg-white rounded-xl p-4 shadow border border-orange-100">
            <li>Livraison : 3-7 jours</li>
            <li>Retour : 14 jours</li>
            <li>Contact : <a href={`mailto:${vendor.contactEmail}`} className="text-blue-600 underline">{vendor.contactEmail}</a></li>
          </ul>
        </section>

        {/* Footer store */}
        <footer className="mt-8 py-8 border-t">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6">
            <div>
              <div className="font-semibold text-lg">Coordonnées</div>
              <div className="text-base text-gray-600">{vendor.location}</div>
              <div className="text-base text-gray-600">Email: <a href={`mailto:${vendor.contactEmail}`} className="text-blue-600 underline">{vendor.contactEmail}</a></div>
            </div>
            <div className="text-base text-gray-600">Visitez notre site officiel</div>
          </div>
        </footer>
      </main>
    </div>
  );
}
