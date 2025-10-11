
import React, { useEffect, useState } from "react";
import { getProducts } from "../services/fetchProducts";


export default function Compare() {
  const [compareIds, setCompareIds] = useState([]);
  const [products, setProducts] = useState([]);

  // Charger les IDs à comparer depuis localStorage et récupérer les produits depuis l'API
  useEffect(() => {
    const stored = localStorage.getItem("compare_products");
    let ids = stored ? JSON.parse(stored) : [];
    if (ids.length > 0 && typeof ids[0] === "object" && ids[0].id) {
      ids = ids.map(obj => obj.id);
    }
    setCompareIds(ids);
    getProducts().then(data => {
      setProducts(data.filter(p => ids.includes(p.id)));
    }).catch(() => setProducts([]));
  }, []);

  // Permettre de retirer un produit de la comparaison
  const removeFromCompare = (id) => {
    let newIds;
    if (compareIds.length > 0 && typeof compareIds[0] === "object" && compareIds[0].id) {
      newIds = compareIds.filter(obj => obj.id !== id);
      setCompareIds(newIds.map(obj => obj.id));
      localStorage.setItem("compare_products", JSON.stringify(newIds));
      getProducts().then(data => {
        setProducts(data.filter(p => newIds.map(obj => obj.id).includes(p.id)));
      }).catch(() => setProducts([]));
    } else {
      newIds = compareIds.filter(pid => pid !== id);
      setCompareIds(newIds);
      localStorage.setItem("compare_products", JSON.stringify(newIds));
      getProducts().then(data => {
        setProducts(data.filter(p => newIds.includes(p.id)));
      }).catch(() => setProducts([]));
    }
  };

  // IA : suggestion du meilleur produit selon plusieurs critères et conseil détaillé
  const getBestProduct = (products) => {
    if (products.length === 0) return null;
    // Catégorie populaire
    const categoryCount = {};
    products.forEach(p => {
      categoryCount[p.category] = (categoryCount[p.category] || 0) + 1;
    });
    const popularCategory = Object.entries(categoryCount).sort((a, b) => b[1] - a[1])[0]?.[0];

    // Normalisation des valeurs
    const maxRating = Math.max(...products.map(p => typeof p.rating === 'object' ? p.rating.rate : (p.rating || 0)));
    const minPrice = Math.min(...products.map(p => p.price));
    const maxPrice = Math.max(...products.map(p => p.price));

    // Score IA multi-critères : note 50%, prix 30%, popularité 10%, nombre d'avis 10%
    const scored = products.map(p => {
      const ratingValue = typeof p.rating === 'object' ? p.rating.rate : (p.rating || 0);
      const ratingScore = maxRating ? ratingValue / maxRating : 0;
      const priceScore = maxPrice !== minPrice ? 1 - ((p.price - minPrice) / (maxPrice - minPrice)) : 1;
      const categoryScore = p.category === popularCategory ? 1 : 0;
      const reviewCount = typeof p.rating === 'object' ? p.rating.count : 0;
      const maxReviewCount = Math.max(...products.map(p => typeof p.rating === 'object' ? p.rating.count : 0));
      const reviewScore = maxReviewCount ? reviewCount / maxReviewCount : 0;
      // Pondération : note 50%, prix 30%, catégorie 10%, avis 10%
      const score = ratingScore * 0.5 + priceScore * 0.3 + categoryScore * 0.1 + reviewScore * 0.1;
      return { ...p, score, ratingValue, reviewCount };
    });
    // Retourne le produit avec le meilleur score
    return scored.sort((a, b) => b.score - a.score)[0];
  };
  const bestProduct = getBestProduct(products);

  // Génère un conseil IA détaillé pour le meilleur produit
  const getAdvice = (product) => {
    if (!product) return "Aucun conseil disponible.";
    const lines = [];
    lines.push(`✔️ ${product.title} est le meilleur choix selon notre analyse IA.`);
    lines.push(`• Il offre une excellente efficacité avec une note de ${product.ratingValue} sur 5.`);
    lines.push(`• Son prix de ${product.price}€ est très compétitif par rapport aux autres produits similaires.`);
    if (product.reviewCount > 0) {
      lines.push(`• Ce produit est plébiscité par ${product.reviewCount} utilisateurs, ce qui garantit sa fiabilité.`);
    }
    lines.push(`• Catégorie populaire : ${product.category}.`);
    lines.push(`En résumé, ${product.title} combine performance, prix et satisfaction client. Vous pouvez choisir ce produit en toute confiance !`);
    return lines.slice(0, 5).join(' ');
  };

  // Fonction pour réinitialiser la sélection de comparaison
  const resetCompare = () => {
    localStorage.removeItem("compare_products");
    setCompareIds([]);
    setProducts([]);
  };

  return (
    <div className="max-w-6xl mx-auto p-6 bg-white rounded-xl shadow-lg border border-gray-200">
      <h2 className="text-3xl font-extrabold mb-6 text-orange-600 tracking-tight drop-shadow">🛒 Comparateur de produits</h2>
      <button onClick={resetCompare} className="mb-6 bg-gradient-to-r from-orange-400 to-orange-600 text-white px-4 py-2 rounded shadow hover:scale-105 transition font-semibold">Réinitialiser la sélection</button>
      {products.length === 0 && (
        <div className="bg-yellow-50 border-l-4 border-yellow-400 p-6 rounded-xl mb-6 shadow flex flex-col items-center">
          <span className="font-bold text-yellow-700 text-lg">Aucun produit à comparer.</span>
          <div className="text-sm mt-2 text-gray-600">Sélectionnez des produits sur la page d'accueil pour les comparer ici.</div>
        </div>
      )}
      {products.length > 0 && products.length < 2 && (
        <div className="bg-yellow-100 border-l-4 border-yellow-400 p-6 rounded-xl mb-6 shadow flex flex-col items-center">
          <span className="font-bold text-yellow-700 text-lg">Sélectionnez au moins 2 produits à comparer.</span>
          {/* ... */}
        </div>
      )}
      {products.length >= 2 && (
        <>
          {/* Suggestion IA */}
          <div className="mb-8 p-6 bg-gradient-to-r from-blue-50 to-blue-100 border-l-4 border-blue-400 rounded-xl shadow">
            <span className="font-bold text-blue-700 text-xl flex items-center gap-2"><span className="material-icons text-blue-400">auto_awesome</span> Suggestion IA</span>
            {bestProduct ? (
              <div className="ml-2 mt-2">
                <span className="text-lg font-semibold text-blue-800">{bestProduct.title}</span> <span className="text-blue-600">({bestProduct.price}€)</span><br />
                <span className="block mt-2 text-gray-700 text-base leading-relaxed bg-blue-50 rounded p-3 shadow-inner">{getAdvice(bestProduct)}</span>
              </div>
            ) : (
              <span className="ml-2">Aucune suggestion disponible.</span>
            )}
          </div>
          {/* Tableau comparatif vertical */}
          <div className="overflow-x-auto">
            <table className="min-w-full border border-gray-300 rounded-xl shadow text-base">
              <thead>
                <tr className="bg-gradient-to-r from-orange-100 to-orange-200">
                  <th className="p-4 border font-bold text-gray-700 text-lg">Caractéristiques</th>
                  {products.map(p => (
                    <th key={p.id} className={`p-4 border font-bold text-orange-700 text-lg ${bestProduct && bestProduct.id === p.id ? 'bg-green-100 border-green-400' : ''}`}>{p.title}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="bg-white">
                  <td className="p-4 border font-semibold text-gray-600">Image</td>
                  {products.map(p => (
                    <td key={p.id} className="p-4 border">
                      <img src={(p.images && p.images[0]) || p.image || '/images/placeholder.png'} alt={p.title} className="h-20 w-20 object-contain mx-auto rounded shadow" />
                    </td>
                  ))}
                </tr>
                <tr className="bg-gray-50">
                  <td className="p-4 border font-semibold text-gray-600">Prix</td>
                  {products.map(p => (
                    <td key={p.id} className="p-4 border text-orange-600 font-bold">{p.price}€</td>
                  ))}
                </tr>
                <tr className="bg-white">
                  <td className="p-4 border font-semibold text-gray-600">Catégorie</td>
                  {products.map(p => (
                    <td key={p.id} className="p-4 border text-gray-700">{p.category || '-'}</td>
                  ))}
                </tr>
                <tr className="bg-gray-50">
                  <td className="p-4 border font-semibold text-gray-600">Note</td>
                  {products.map(p => (
                    <td key={p.id} className="p-4 border text-yellow-600 font-semibold">
                      {typeof p.rating === 'object' && p.rating !== null
                        ? `${p.rating.rate} / 5 (${p.rating.count} avis)`
                        : (p.rating || '-')}
                    </td>
                  ))}
                </tr>
                <tr className="bg-white">
                  <td className="p-4 border font-semibold text-gray-600">Action</td>
                  {products.map(p => (
                    <td key={p.id} className="p-4 border">
                      <button onClick={() => removeFromCompare(p.id)} className="bg-gradient-to-r from-red-400 to-red-600 text-white px-4 py-2 rounded shadow hover:scale-105 transition font-semibold">Retirer</button>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
