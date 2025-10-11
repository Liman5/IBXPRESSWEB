
import { useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { useTranslation } from 'react-i18next';
import ProductList from "../components/ProductList";
import { getProducts } from "../services/fetchProducts";


export default function Category() {
  const { t } = useTranslation();
  const { name } = useParams();
  const [filtered, setFiltered] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    getProducts().then(products => {
      // Génère la liste unique des catégories, filtre les vides, ajoute 'Tous' devant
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

  return (
    <div className="max-w-7xl mx-auto px-2">
      <h2 className="text-2xl font-bold my-4 text-center">{t('Category')}: {t(name)}</h2>
      <div className="flex flex-wrap gap-2 justify-center mb-4">
        {categories.map(cat => (
          <span key={cat} className={`px-3 py-1 rounded-full text-sm font-semibold ${cat.toLowerCase() === name.toLowerCase() ? 'bg-orange-500 text-white' : 'bg-gray-200 text-gray-700'}`}>{t(cat)}</span>
        ))}
      </div>
      {loading ? <div>{t('Loading...')}</div> : <ProductList products={filtered} />}
      {!loading && filtered.length === 0 && (
        <div className="text-center text-gray-500 mt-8">{t('No products found in this category.')}</div>
      )}
    </div>
  );
}
