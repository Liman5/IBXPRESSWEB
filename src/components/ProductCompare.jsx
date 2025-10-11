
function getBestProductWithReason(products) {
  // Score amélioré : note * 3 + (5 - prix/10) + bonus si prix < 20
  let best = null;
  let bestScore = -Infinity;
  let reason = "";
  for (const p of products) {
    const note = typeof p.rating === 'object' && p.rating !== null ? p.rating.rate : p.rating;
    let score = (note || 0) * 3 + (5 - (p.price || 0) / 10);
    if (p.price < 20) score += 1; // bonus petit prix
    if (score > bestScore) {
      best = p;
      bestScore = score;
    }
  }
  if (!best) return { best: null, reason: "" };
  // Explication simple
  const bestNote = typeof best.rating === 'object' && best.rating !== null ? best.rating.rate : best.rating;
  if (bestNote >= 4.5 && best.price < 20) {
    reason = `Ce produit a une excellente note (${bestNote}) et un prix très abordable (${best.price}€).`;
  } else if (bestNote >= 4.5) {
    reason = `Ce produit a la meilleure note (${bestNote}).`;
  } else if (best.price < 20) {
    reason = `Ce produit est le moins cher (${best.price}€) parmi ceux proposés.`;
  } else {
    reason = `Ce produit a le meilleur rapport qualité/prix/note.`;
  }
  return { best, reason };
}

import { useTranslation } from 'react-i18next';

export default function ProductCompare({ products }) {
  const { t } = useTranslation();
  if (!products || products.length < 2) {
    return (
      <div className="text-center text-gray-500 my-6">
        {t('Select at least two products to compare.')}
      </div>
    );
  }
  const { best, reason } = getBestProductWithReason(products);
  return (
    <div className="overflow-x-auto my-6">
      <table className="min-w-full border text-sm">
        <thead>
          <tr className="bg-gray-100">
            <th className="p-2">Produit</th>
            <th className="p-2">Prix</th>
            <th className="p-2">Note</th>
            <th className="p-2">Catégorie</th>
          </tr>
        </thead>
        <tbody>
          {products.map((p) => (
            <tr key={p.id} className={`border-t ${best && best.id === p.id ? 'bg-green-50' : ''}`}>
              <td className="p-2 flex items-center gap-2">
                <img
                  src={p.image || `https://placehold.co/64x64?text=${encodeURIComponent(p.title)}`}
                  alt={p.title}
                  className="h-8 w-8 object-contain rounded bg-orange-50"
                  onError={e => { e.target.onerror = null; e.target.src = `https://placehold.co/64x64?text=Produit`; }}
                />
                {p.title}
                {best && best.id === p.id && (
                  <span className="ml-2 px-2 py-0.5 bg-green-500 text-white text-xs rounded-full">Recommandé</span>
                )}
              </td>
              <td className="p-2 font-bold text-blue-600">${p.price}</td>
              <td className="p-2 text-yellow-500">★ {p.rating && (p.rating.rate || p.rating)}</td>
              <td className="p-2">{p.category}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {best && (
        <div className="mt-4 text-center text-green-700 font-bold text-base">
          IBXpress recommande : <span className="underline">{best.title}</span><br />
          <span className="text-green-800 font-normal">{reason}</span>
        </div>
      )}
    </div>
  );
}
