
import { useParams, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { useTranslation } from 'react-i18next';
import ProductList from "../components/ProductList";
import { getProducts } from "../services/fetchProducts";
import Navbar from "../components/Navbar";

export default function Category() {
  const { t } = useTranslation();
  const { name } = useParams();
  const navigate = useNavigate();
  const [filtered, setFiltered] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    getProducts().then(products => {
      const cats = Array.from(new Set(products.map(p => p.category).filter(Boolean)));
      setCategories(["Tous", ...cats]);
      if (name.toLowerCase() === 'tous') {
        setFiltered(products);
      } else {
        setFiltered(products.filter(p => p.category && p.category.toLowerCase() === name.toLowerCase()));
      }
      setLoading(false);
    });
  }, [name]);

  const handleCategorySelect = (cat) => {
    navigate(`/category/${cat}`);
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100">
      <Navbar showSearchBar={false} />
      
      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-2">
            <span className="material-icons text-4xl text-orange-600">category</span>
            <h1 className="text-3xl md:text-4xl font-bold text-gray-900">
              {t(name) || name}
            </h1>
          </div>
          <p className="text-gray-600 ml-12">
            {filtered.length} produit{filtered.length !== 1 ? 's' : ''} disponible{filtered.length !== 1 ? 's' : ''}
          </p>
        </div>

        {/* Category Filter */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 mb-8">
          <h3 className="font-bold text-gray-900 mb-4 flex items-center gap-2">
            <span className="material-icons text-blue-600">filter_list</span>
            Filtrer par catégorie
          </h3>
          <div className="flex flex-wrap gap-2">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => handleCategorySelect(cat)}
                className={`px-4 py-2 rounded-lg font-semibold transition transform hover:scale-105 ${
                  cat.toLowerCase() === name.toLowerCase()
                    ? 'bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-md'
                    : 'bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-200'
                }`}
              >
                <span className="flex items-center gap-2">
                  {cat === 'Tous' && <span className="material-icons text-base">apps</span>}
                  {t(cat) !== cat ? t(cat) : cat}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Products */}
        {loading ? (
          <div className="flex justify-center items-center py-16">
            <div className="text-center">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-orange-500 mx-auto mb-4"></div>
              <p className="text-gray-600 font-semibold">{t('Loading...')}</p>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-12 text-center">
            <span className="material-icons text-6xl text-gray-300 inline-block mb-4">shopping_bag</span>
            <p className="text-lg text-gray-600">{t('No products found in this category.')}</p>
            <button
              onClick={() => navigate('/')}
              className="mt-6 flex items-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-semibold px-6 py-3 rounded-lg transition mx-auto"
            >
              <span className="material-icons">home</span>
              Retour à l'accueil
            </button>
          </div>
        ) : (
          <ProductList products={filtered} />
        )}
      </div>
    </div>
  );
}
