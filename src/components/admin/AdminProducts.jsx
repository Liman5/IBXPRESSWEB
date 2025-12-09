import React, { useEffect, useState } from 'react';
import ProductForm from './ProductForm';

const LS_KEY = 'ibx_mock_products';

function genId() { return `${Date.now()}-${Math.floor(Math.random()*10000)}`; }

const DEFAULT_PRODUCTS = [
  { id: 'p1', title: 'Montre Connectée X', sku: 'MW-X-01', price: 129.99, stock: 10, category: 'Montres', imageUrl: '', description: 'Montre connectée mock', active: true, createdAt: new Date().toISOString() },
  { id: 'p2', title: 'Casque Audio Y', sku: 'HP-Y-02', price: 59.99, stock: 25, category: 'Audio', imageUrl: '', description: 'Casque mock', active: true, createdAt: new Date().toISOString() }
];

export default function AdminProducts() {
  const [all, setAll] = useState([]);
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [perPage] = useState(10);
  const [listCount, setListCount] = useState(0);

  useEffect(() => {
    const raw = localStorage.getItem(LS_KEY);
    try { const parsed = raw ? JSON.parse(raw) : null; setAll(Array.isArray(parsed) && parsed.length ? parsed : DEFAULT_PRODUCTS); }
    catch (e) { setAll(DEFAULT_PRODUCTS); }
  }, []);

  useEffect(() => { fetchList(); }, [all, q, categoryFilter, page]);

  function saveToStorage(arr) { try { localStorage.setItem(LS_KEY, JSON.stringify(arr)); } catch (e) { console.error(e); } }

  function fetchList() {
    setLoading(true);
    try {
      const ql = (q || '').toLowerCase();
      let l = all.slice();
      if (categoryFilter !== 'all') l = l.filter(p => (p.category || '') === categoryFilter);
      if (ql) l = l.filter(p => (p.title||'').toLowerCase().includes(ql) || (p.sku||'').toLowerCase().includes(ql));
      const total = l.length;
      setListCount(total);
      const start = (page - 1) * perPage;
      const paged = l.slice(start, start + perPage);
      setList(paged);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }

  function handleCreate() { setEditing(null); setShowForm(true); }

  function handleSave(product) {
    try {
      if (product.id) {
        const next = all.map(p => p.id === product.id ? { ...p, ...product, updatedAt: new Date().toISOString() } : p);
        setAll(next); saveToStorage(next);
      } else {
        const p = { ...product, id: genId(), createdAt: new Date().toISOString() };
        const next = [p, ...all]; setAll(next); saveToStorage(next);
      }
      setShowForm(false);
    } catch (e) { console.error('save product', e); }
  }

  function startEdit(p) { setEditing(p); setShowForm(true); }

  function handleDelete(id) { if (!confirm('Supprimer ce produit ?')) return; const next = all.filter(p => p.id !== id); setAll(next); saveToStorage(next); }

  function getCategories() { const s = new Set(all.map(p => p.category).filter(Boolean)); return Array.from(s); }

  function exportCSV() {
    try {
      // compute full filtered array (not only current page)
      const arr = (() => {
        const ql = (q || '').toLowerCase();
        let l = all.slice();
        if (categoryFilter !== 'all') l = l.filter(p => (p.category || '') === categoryFilter);
        if (ql) l = l.filter(p => (p.title||'').toLowerCase().includes(ql) || (p.sku||'').toLowerCase().includes(ql));
        return l;
      })();
      if (!arr.length) return alert('Aucun produit à exporter.');
      const headers = ['id','title','sku','price','stock','category','active','imageUrl','createdAt','updatedAt'];
      const rows = arr.map(u => headers.map(h => {
        const v = u[h]; if (v === undefined || v === null) return ''; return String(v).replace(/"/g, '""');
      }).map(cell => `"${cell}"`).join(','));
      const csv = [headers.join(','), ...rows].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `products_export_${Date.now()}.csv`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    } catch (e) { console.error('export', e); alert('Erreur export'); }
  }

  function handleImportFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(ev) {
      try {
        const text = ev.target.result;
        const lines = text.split(/\r?\n/).filter(Boolean);
        if (!lines.length) return alert('Fichier vide');
        const headers = lines[0].split(',').map(h => h.replace(/\"/g,'').trim());
        const items = lines.slice(1).map(line => {
          const cols = line.split(',').map(c => c.replace(/^\"|\"$/g, ''));
          const obj = {};
          headers.forEach((h, i) => { obj[h] = cols[i] || ''; });
          return obj;
        }).map(raw => ({ id: raw.id || genId(), title: raw.title, sku: raw.sku, price: Number(raw.price||0), stock: Number(raw.stock||0), category: raw.category, imageUrl: raw.imageUrl, active: raw.active === 'true' || raw.active === true, createdAt: raw.createdAt || new Date().toISOString() }));
        const next = [...items, ...all];
        setAll(next); saveToStorage(next);
        alert(`Importé ${items.length} produits`);
      } catch (err) { console.error('import csv', err); alert('Erreur lors de l\'import'); }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  return (
    <div>
      <h2 className="text-2xl font-bold mb-4">Produits</h2>
      <div className="mb-4 flex gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher par titre ou SKU..." className="border p-2 rounded flex-1" />
        <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="border p-2 rounded">
          <option value="all">Toutes catégories</option>
          {getCategories().map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <button onClick={handleCreate} className="px-4 py-2 bg-green-600 text-white rounded">Créer</button>
        <button onClick={exportCSV} className="px-4 py-2 bg-gray-800 text-white rounded">Exporter CSV</button>
      </div>
      {/* pagination */}
      <div className="mt-4 flex items-center justify-between">
        <div className="text-sm text-gray-600">Total produits (filtré): {listCount}</div>
        <div className="flex items-center gap-2">
          <button disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p-1))} className="px-3 py-1 bg-gray-100 rounded">Préc</button>
          <div className="px-3 py-1">Page {page} / {Math.max(1, Math.ceil(listCount / perPage))}</div>
          <button disabled={page >= Math.ceil(listCount / perPage)} onClick={() => setPage(p => p+1)} className="px-3 py-1 bg-gray-100 rounded">Suiv</button>
        </div>
      </div>
      {/* import file input */}
      <div className="mt-3">
        <label className="text-sm">Importer CSV (format exporté)</label>
        <input type="file" accept=".csv,text/csv" onChange={handleImportFile} className="ml-3" />
      </div>

      <div className="bg-white p-4 rounded border">
        {showForm && <div className="mb-4 p-3 border rounded bg-gray-50"><ProductForm initial={editing || {}} onCancel={() => setShowForm(false)} onSave={handleSave} /></div>}
        {loading ? <div>Chargement...</div> : (
          <ul className="space-y-3">
            {list.map(p => {
              const thumb = (p.images && p.images.length && p.images[0]) || p.imageUrl || p.image || '';
              const price = Number(p.price || 0);
              const promo = p.promoPrice !== undefined && p.promoPrice !== null ? Number(p.promoPrice) : (p.discountPercent ? Math.round(price * (1 - Number(p.discountPercent) / 100)) : null);
              return (
                <li key={p.id} className="border p-3 rounded flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    {thumb ? (
                      <img src={thumb} alt={p.title || p.name || 'thumb'} className="h-16 w-16 object-cover rounded border" />
                    ) : (
                      <div className="h-16 w-16 bg-gray-100 rounded border flex items-center justify-center text-xs text-gray-500">No image</div>
                    )}
                    <div>
                      <div className="font-semibold flex items-center gap-3">
                        <div>{p.title || p.name}</div>
                        <div className="text-sm text-gray-600">{p.sku}</div>
                        {!p.active && <span className="text-xs px-2 py-0.5 rounded bg-gray-200">Inactif</span>}
                      </div>
                      <div className="text-sm text-gray-600 mt-1">
                        <span className="mr-3">{p.category}</span>
                        <span className="mr-3">Stock: <span className="font-semibold text-gray-800">{p.stock ?? '—'}</span></span>
                        <span>
                          {promo ? (
                            <>
                              <span className="line-through text-gray-400 mr-2">{price.toLocaleString()} €</span>
                              <span className="text-orange-700 font-bold">{promo.toLocaleString()} €</span>
                            </>
                          ) : (
                            <span className="text-gray-800 font-semibold">{price.toLocaleString()} €</span>
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => startEdit(p)} className="px-3 py-1 bg-yellow-400 rounded">Modifier</button>
                    <button onClick={() => handleDelete(p.id)} className="px-3 py-1 bg-red-600 text-white rounded">Supprimer</button>
                  </div>
                </li>
              );
            })}
            {list.length === 0 && <li className="p-4 text-gray-600">Aucun produit trouvé.</li>}
          </ul>
        )}
      </div>
    </div>
  );
}
