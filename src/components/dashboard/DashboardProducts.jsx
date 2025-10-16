import React, { useState } from "react";

export default function DashboardProducts({ products, onCreate, onUpdate, onDelete }) {
  const [newProduct, setNewProduct] = useState({ name: "", description: "", price: "", stock: "", image: "", category: "", variants: "" });
  const [editingProduct, setEditingProduct] = useState(null);

  return (
    <div className="space-y-8">
      {/* Ajouter un produit */}
      <section className="bg-white rounded-xl shadow p-6 mb-4 max-w-lg">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Ajouter un produit</h2>
        <div className="flex flex-col gap-2">
          <input type="text" placeholder="Nom" value={newProduct.name} onChange={e => setNewProduct({ ...newProduct, name: e.target.value })} className="border rounded px-3 py-2" />
          <textarea placeholder="Description" value={newProduct.description} onChange={e => setNewProduct({ ...newProduct, description: e.target.value })} className="border rounded px-3 py-2" />
          <input type="text" placeholder="Catégorie / Tags" value={newProduct.category} onChange={e => setNewProduct({ ...newProduct, category: e.target.value })} className="border rounded px-3 py-2" />
          <input type="number" placeholder="Prix" value={newProduct.price} onChange={e => setNewProduct({ ...newProduct, price: e.target.value })} className="border rounded px-3 py-2" />
          <input type="number" placeholder="Stock" value={newProduct.stock} onChange={e => setNewProduct({ ...newProduct, stock: e.target.value })} className="border rounded px-3 py-2" />
          <input type="text" placeholder="Image URL" value={newProduct.image} onChange={e => setNewProduct({ ...newProduct, image: e.target.value })} className="border rounded px-3 py-2" />
          <input type="text" placeholder="Variantes (taille, couleur, etc.)" value={newProduct.variants} onChange={e => setNewProduct({ ...newProduct, variants: e.target.value })} className="border rounded px-3 py-2" />
          <button className="bg-orange-500 text-white font-bold py-2 px-6 rounded-full shadow-lg mt-2" onClick={() => { onCreate(newProduct); setNewProduct({ name: "", description: "", price: "", stock: "", image: "", category: "", variants: "" }); }}>Ajouter</button>
        </div>
      </section>

      {/* Liste des produits */}
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Mes produits</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
          {products.map(p => (
            <div key={p.id} className="border rounded-xl p-4 shadow flex flex-col">
              <img src={p.image} alt={p.name} className="h-32 w-full object-contain mb-2 rounded" />
              {editingProduct && editingProduct.id === p.id ? (
                <div>
                  <input type="text" value={editingProduct.name} onChange={e => setEditingProduct({ ...editingProduct, name: e.target.value })} className="border rounded px-2 py-1 mb-1" />
                  <textarea value={editingProduct.description} onChange={e => setEditingProduct({ ...editingProduct, description: e.target.value })} className="border rounded px-2 py-1 mb-1" />
                  <input type="text" value={editingProduct.category} onChange={e => setEditingProduct({ ...editingProduct, category: e.target.value })} className="border rounded px-2 py-1 mb-1" />
                  <input type="number" value={editingProduct.price} onChange={e => setEditingProduct({ ...editingProduct, price: e.target.value })} className="border rounded px-2 py-1 mb-1" />
                  <input type="number" value={editingProduct.stock} onChange={e => setEditingProduct({ ...editingProduct, stock: e.target.value })} className="border rounded px-2 py-1 mb-1" />
                  <input type="text" value={editingProduct.image} onChange={e => setEditingProduct({ ...editingProduct, image: e.target.value })} className="border rounded px-2 py-1 mb-1" />
                  <input type="text" value={editingProduct.variants} onChange={e => setEditingProduct({ ...editingProduct, variants: e.target.value })} className="border rounded px-2 py-1 mb-1" />
                  <div className="flex gap-2 mt-2">
                    <button className="bg-green-500 text-white px-3 py-1 rounded" onClick={() => { onUpdate(editingProduct); setEditingProduct(null); }}>Valider</button>
                    <button className="bg-gray-300 px-3 py-1 rounded" onClick={() => setEditingProduct(null)}>Annuler</button>
                  </div>
                </div>
              ) : (
                <div>
                  <h4 className="font-semibold text-base mb-1">{p.name}</h4>
                  <div className="text-orange-700 font-bold mb-1">{p.price} FCFA</div>
                  <div className="text-gray-500 text-sm mb-1">Stock : {p.stock}</div>
                  <div className="text-gray-500 text-sm mb-1">Catégorie : {p.category}</div>
                  <div className="text-gray-500 text-sm mb-1">Variantes : {p.variants}</div>
                  <div className="flex gap-2 mt-2">
                    <button className="bg-blue-500 text-white px-3 py-1 rounded" onClick={() => setEditingProduct(p)}>Modifier</button>
                    <button className="bg-red-500 text-white px-3 py-1 rounded" onClick={() => onDelete(p.id)}>Supprimer</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
