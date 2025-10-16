import { useCart } from "../context/CartContext";
import { Link } from "react-router-dom";
import { convertPrice, formatPrice } from '../utils/currency';

export default function Cart({ preferences }) {
  const { items, updateQty, removeItem, clearCart } = useCart();
  const userCurrency = preferences?.currency || 'USD';

  if (!items.length) {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <h1 className="text-2xl font-bold mb-2">Votre panier</h1>
        <p className="text-gray-600">Le panier est vide.</p>
        <Link to="/" className="mt-4 inline-block text-indigo-600">
          ← Continuer mes achats
        </Link>
      </div>
    );
  }

  const affiliateItems = items.filter((i) => i.source === "affiliate");
  const dropshipItems  = items.filter((i) => i.source !== "affiliate");

  const dropshipSubtotal = dropshipItems.reduce(
    (s, it) => s + convertPrice(it.priceSnapshot, it.currency || 'USD', userCurrency) * it.qty,
    0
  );
  const shipping = 0;           // mock
  const grandTotal = dropshipSubtotal + shipping;

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Votre panier</h1>
        <button onClick={clearCart} className="text-sm text-gray-600 hover:underline">
          Vider le panier
        </button>
      </div>

      {/* SECTION AFFILIATION */}
      {affiliateItems.length > 0 && (
        <div className="rounded-xl border bg-yellow-50">
          <div className="px-4 py-3 border-b bg-yellow-100 rounded-t-xl">
            <h2 className="font-semibold">Produits d’affiliation</h2>
            <p className="text-xs text-yellow-800">
              Ces produits se paient directement sur le site partenaire.
            </p>
          </div>

          <ul className="divide-y">
            {affiliateItems.map((it) => (
              <li key={it.productId} className="p-4 flex gap-3 items-center">
                <img src={it.image || (it.images && it.images[0]) || '/images/placeholder.png'} alt={it.title} className="w-16 h-16 rounded object-cover" />
                <div className="flex-1">
                  <div className="font-medium">{it.title}</div>
                  <div className="text-sm text-gray-600">
                    {it.qty} × {formatPrice(convertPrice(it.priceSnapshot, it.currency || 'USD', userCurrency), userCurrency)} (affiliation)
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={it.affiliateUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded bg-indigo-600 text-white px-3 py-2 text-sm"
                  >
                    Voir l’offre
                  </a>
                  <button
                    onClick={() => removeItem(it.productId)}
                    className="text-sm text-red-600"
                  >
                    Supprimer
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* SECTION DROPSHIP */}
      {dropshipItems.length > 0 && (
        <div className="rounded-xl border overflow-x-auto bg-white shadow">
          <div className="px-4 py-3 border-b bg-gray-50 rounded-t-xl">
            <h2 className="font-semibold">Produits IBXpress (panier)</h2>
          </div>
          <div className="w-full">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="bg-gray-100 text-gray-700">
                  <th className="p-2 text-left">Produit</th>
                  <th className="p-2 text-center">Prix</th>
                  <th className="p-2 text-center">Quantité</th>
                  <th className="p-2 text-center">Total</th>
                  <th className="p-2 text-center">Action</th>
                </tr>
              </thead>
              <tbody>
                {dropshipItems.map((it, idx) => (
                  <tr key={it.productId} className={idx % 2 === 0 ? "bg-white" : "bg-gray-50"}>
                    <td className="p-2 flex items-center gap-3 min-w-[180px]">
                      <img src={it.image || (it.images && it.images[0]) || '/images/placeholder.png'} alt={it.title} className="w-12 h-12 rounded object-cover border" />
                      <span className="font-medium line-clamp-2">{it.title}</span>
                    </td>
                    <td className="p-2 text-center text-orange-600 font-bold">{formatPrice(convertPrice(it.priceSnapshot, it.currency || 'USD', userCurrency), userCurrency)}</td>
                    <td className="p-2 text-center">
                      <input
                        type="number"
                        min={1}
                        value={it.qty}
                        onChange={(e) => updateQty(it.productId, e.target.value)}
                        className="w-16 rounded border px-2 py-1 text-center"
                      />
                    </td>
                    <td className="p-2 text-center font-semibold">{formatPrice(convertPrice(it.priceSnapshot, it.currency || 'USD', userCurrency) * it.qty, userCurrency)}</td>
                    <td className="p-2 text-center">
                      <button
                        onClick={() => removeItem(it.productId)}
                        className="inline-flex items-center gap-1 text-red-600 hover:text-red-800 px-2 py-1 rounded hover:bg-red-50 transition"
                        title="Supprimer"
                      >
                        <span className="material-icons text-base">delete</span>
                        <span className="hidden sm:inline">Supprimer</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* RÉCAP */}
          <div className="p-4 flex justify-end">
            <div className="w-full sm:w-80 space-y-1">
              <div className="flex justify-between text-sm">
                <span>Sous-total</span>
                <span>{formatPrice(dropshipSubtotal, userCurrency)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span>Livraison</span>
                <span>{formatPrice(shipping, userCurrency)}</span>
              </div>
              <div className="border-t pt-2 font-semibold flex justify-between">
                <span>Total</span>
                <span>{formatPrice(grandTotal, userCurrency)}</span>
              </div>

              <Link
                to={affiliateItems.length ? "#" : "/checkout"}
                className={`mt-3 block text-center rounded px-4 py-2 text-white ${
                  affiliateItems.length ? "bg-gray-400 cursor-not-allowed" : "bg-blue-600 hover:bg-blue-700"
                }`}
                onClick={(e) => {
                  if (affiliateItems.length) e.preventDefault();
                }}
              >
                Passer au paiement
              </Link>

              {affiliateItems.length > 0 && (
                <p className="text-xs text-amber-700">
                  ⚠️ Le panier contient des produits d’affiliation : finalisez ces achats via “Voir l’offre”.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* LIEN RETOUR */}
      <div className="text-sm">
        <Link to="/" className="text-indigo-600">← Continuer mes achats</Link>
      </div>
    </div>
  );
}


