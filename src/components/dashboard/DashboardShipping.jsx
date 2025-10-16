import React, { useState } from "react";

export default function DashboardShipping({ shippingOptions, onCreate, onUpdate, onDelete }) {
  const [newOption, setNewOption] = useState({ type: "", price: "", carrier: "", tracking: "" });
  const [editingOption, setEditingOption] = useState(null);

  return (
    <div className="space-y-8">
      {/* Ajouter une option de livraison */}
      <section className="bg-white rounded-xl shadow p-6 mb-4 max-w-lg">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Ajouter une option de livraison</h2>
        <div className="flex flex-col gap-2">
          <input type="text" placeholder="Type (Standard, Express, Local...)" value={newOption.type} onChange={e => setNewOption({ ...newOption, type: e.target.value })} className="border rounded px-3 py-2" />
          <input type="number" placeholder="Tarif (FCFA)" value={newOption.price} onChange={e => setNewOption({ ...newOption, price: e.target.value })} className="border rounded px-3 py-2" />
          <input type="text" placeholder="Transporteur" value={newOption.carrier} onChange={e => setNewOption({ ...newOption, carrier: e.target.value })} className="border rounded px-3 py-2" />
          <input type="text" placeholder="Lien de suivi" value={newOption.tracking} onChange={e => setNewOption({ ...newOption, tracking: e.target.value })} className="border rounded px-3 py-2" />
          <button className="bg-orange-500 text-white font-bold py-2 px-6 rounded-full shadow-lg mt-2" onClick={() => { onCreate(newOption); setNewOption({ type: "", price: "", carrier: "", tracking: "" }); }}>Ajouter</button>
        </div>
      </section>

      {/* Liste des options */}
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Options de livraison</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {shippingOptions.map(opt => (
            <div key={opt.id} className="border rounded-xl p-4 shadow flex flex-col">
              {editingOption && editingOption.id === opt.id ? (
                <div>
                  <input type="text" value={editingOption.type} onChange={e => setEditingOption({ ...editingOption, type: e.target.value })} className="border rounded px-2 py-1 mb-1" />
                  <input type="number" value={editingOption.price} onChange={e => setEditingOption({ ...editingOption, price: e.target.value })} className="border rounded px-2 py-1 mb-1" />
                  <input type="text" value={editingOption.carrier} onChange={e => setEditingOption({ ...editingOption, carrier: e.target.value })} className="border rounded px-2 py-1 mb-1" />
                  <input type="text" value={editingOption.tracking} onChange={e => setEditingOption({ ...editingOption, tracking: e.target.value })} className="border rounded px-2 py-1 mb-1" />
                  <div className="flex gap-2 mt-2">
                    <button className="bg-green-500 text-white px-3 py-1 rounded" onClick={() => { onUpdate(editingOption); setEditingOption(null); }}>Valider</button>
                    <button className="bg-gray-300 px-3 py-1 rounded" onClick={() => setEditingOption(null)}>Annuler</button>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="font-semibold text-base mb-1">{opt.type}</div>
                  <div className="text-orange-700 font-bold mb-1">{opt.price} FCFA</div>
                  <div className="text-gray-500 text-sm mb-1">Transporteur : {opt.carrier}</div>
                  <div className="text-gray-500 text-sm mb-1">Suivi : <a href={opt.tracking} className="text-blue-600 underline" target="_blank" rel="noopener noreferrer">Lien</a></div>
                  <div className="flex gap-2 mt-2">
                    <button className="bg-blue-500 text-white px-3 py-1 rounded" onClick={() => setEditingOption(opt)}>Modifier</button>
                    <button className="bg-red-500 text-white px-3 py-1 rounded" onClick={() => onDelete(opt.id)}>Supprimer</button>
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
