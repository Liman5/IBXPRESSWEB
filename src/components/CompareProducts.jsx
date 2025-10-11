import React from "react";

export default function CompareProducts({ products }) {
  if (!products || products.length < 2) return <div>Sélectionnez au moins 2 produits à comparer.</div>;

  return (
    <div className="overflow-x-auto mt-6">
      <table className="min-w-full border">
        <thead>
          <tr>
            <th className="border px-4 py-2">Produit</th>
            {products.map(p => (
              <th key={p.id} className="border px-4 py-2">{p.title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="border px-4 py-2 font-semibold">Prix</td>
            {products.map(p => <td key={p.id} className="border px-4 py-2">{p.price} €</td>)}
          </tr>
          <tr>
            <td className="border px-4 py-2 font-semibold">Note moyenne</td>
            {products.map(p => <td key={p.id} className="border px-4 py-2">{p.ratingAverage}</td>)}
          </tr>
          <tr>
            <td className="border px-4 py-2 font-semibold">Garantie</td>
            {products.map(p => <td key={p.id} className="border px-4 py-2">{p.guarantee}</td>)}
          </tr>
          <tr>
            <td className="border px-4 py-2 font-semibold">Description courte</td>
            {products.map(p => <td key={p.id} className="border px-4 py-2">{p.description}</td>)}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
