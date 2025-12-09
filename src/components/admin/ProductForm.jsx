import React, { useState, useEffect } from 'react';

export default function ProductForm({ initial = {}, onCancel, onSave }) {
  const [form, setForm] = useState({
    name: '',
    description: '',
    price: '',
    promoPrice: '',
    discountPercent: '',
    stock: '',
    images: [],
    videos: [],
    image: '',
    category: '',
    colors: [],
    sizes: [],
    shipping: '',
    options: '',
    active: true,
    ...initial,
  });

  const [colorInput, setColorInput] = useState('');
  const [sizeInput, setSizeInput] = useState('');
  const [preview, setPreview] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);

  useEffect(() => setForm((f) => ({ ...f, ...initial })), [initial]);

  // computed values
  const numericPrice = parseFloat(form.price) || 0;
  const numericDiscount = parseFloat(form.discountPercent) || 0;
  const discountPrice = (numericPrice > 0 && numericDiscount > 0) ? Math.round(numericPrice * (1 - numericDiscount / 100)) : null;

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') setPreview(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => { if (preview) setPreviewIndex(0); }, [preview]);

  function handleImageUpload(e) {
    const files = Array.from(e.target.files || []);
    const urls = files.map(f => URL.createObjectURL(f));
    setForm(p => ({ ...p, images: [...(p.images || []), ...urls] }));
  }

  function handleVideoUpload(e) {
    const files = Array.from(e.target.files || []);
    const urls = files.map(f => URL.createObjectURL(f));
    setForm(p => ({ ...p, videos: [...(p.videos || []), ...urls] }));
  }

  function removeImage(idx) {
    setForm(p => ({ ...p, images: p.images.filter((_, i) => i !== idx) }));
  }

  function removeVideo(idx) {
    setForm(p => ({ ...p, videos: p.videos.filter((_, i) => i !== idx) }));
  }

  function submit(e) {
    e.preventDefault();
    if (!form.name) return alert('Nom du produit requis');
    // normalize: include title for compatibility with existing admin products
    const out = {
      ...form,
      title: form.name,
      price: Number(form.price || 0),
      promoPrice: form.promoPrice ? Number(form.promoPrice) : undefined,
      stock: Number(form.stock || 0),
    };
    onSave(out);
  }

  const media = [ ...(form.images || []).map(src => ({ type: 'image', src })), ...(form.videos || []).map(src => ({ type: 'video', src })) ];

  return (
    <div>
      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-4" onClick={() => setPreview(false)}>
          <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full overflow-hidden" onClick={e => e.stopPropagation()}>
            <button className="absolute top-4 right-4 text-gray-500 hover:text-orange-600 text-2xl z-30" onClick={() => setPreview(false)} aria-label="Fermer la prévisualisation">×</button>
            <div className="flex flex-col">
              <div className="w-full bg-gray-50 flex flex-col items-center justify-center">
                <div className="w-full flex items-center justify-center relative">
                  {media.length > 0 ? (
                    <>
                      <div className="w-full flex items-center justify-center p-4">
                        {media[previewIndex].type === 'image' ? (
                          <img src={media[previewIndex].src} alt={`Aperçu ${previewIndex+1}`} className="object-contain w-full max-h-64 rounded" />
                        ) : (
                          <video src={media[previewIndex].src} controls className="object-contain w-full max-h-64 rounded" />
                        )}
                      </div>
                      {media.length > 1 && (
                        <>
                          <button onClick={() => setPreviewIndex((previewIndex - 1 + media.length) % media.length)} className="absolute left-2 top-1/2 -translate-y-1/2 bg-white/80 hover:bg-white text-gray-700 rounded-full p-1 shadow">‹</button>
                          <button onClick={() => setPreviewIndex((previewIndex + 1) % media.length)} className="absolute right-2 top-1/2 -translate-y-1/2 bg-white/80 hover:bg-white text-gray-700 rounded-full p-1 shadow">›</button>
                        </>
                      )}
                    </>
                  ) : (
                    <div className="p-8 text-gray-400">Aucune image/vidéo</div>
                  )}
                </div>
                {media.length > 0 && (
                  <div className="mt-2 w-full overflow-x-auto flex gap-2 px-2 pb-2">
                    {media.map((m, idx) => (
                      <button key={idx} onClick={() => setPreviewIndex(idx)} className={`h-16 w-16 flex-shrink-0 rounded overflow-hidden border ${idx === previewIndex ? 'ring-2 ring-orange-500' : 'border-gray-200'}`}>
                        {m.type === 'image' ? (
                          <img src={m.src} alt={`mini-${idx}`} className="h-full w-full object-cover" />
                        ) : (
                          <video src={m.src} className="h-full w-full object-cover" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="p-4">
                <h3 className="text-lg font-bold text-orange-700">{form.name || 'Nom du produit'}</h3>
                <div className="mt-2 flex items-center gap-3">
                  {(numericPrice > 0 && numericDiscount > 0) ? (
                    <>
                      <span className="line-through text-gray-400 text-sm">{numericPrice} </span>
                      <span className="text-orange-700 font-bold text-lg">{discountPrice}</span>
                      <span className="text-green-600 text-xs bg-green-50 px-2 py-1 rounded">-{numericDiscount}%</span>
                    </>
                  ) : (
                    <span className="text-orange-700 font-bold text-lg">{numericPrice > 0 ? `${numericPrice}` : 'Prix'}</span>
                  )}
                  {form.promoPrice && <span className="ml-2 text-green-600 text-sm bg-green-50 px-2 py-1 rounded">Promo : {form.promoPrice}</span>}
                </div>
                <p className="text-gray-600 mt-3 text-sm">{form.description || 'Description du produit'}</p>
                <div className="mt-3 flex flex-wrap gap-2 text-sm text-gray-500">
                  <div>Stock : <span className="font-semibold text-gray-800">{form.stock || '—'}</span></div>
                  <div>• Catégorie : <span className="font-semibold text-gray-800">{form.category || '—'}</span></div>
                  <div>• Couleurs : <span className="font-semibold text-gray-800">{form.colors && form.colors.length ? form.colors.join(', ') : '—'}</span></div>
                  <div>• Tailles : <span className="font-semibold text-gray-800">{form.sizes && form.sizes.length ? form.sizes.join(', ') : '—'}</span></div>
                </div>
                <div className="mt-4 text-xs text-gray-500">Aperçu : ce rendu montre comment le produit apparaîtra une fois publié.</div>
              </div>
            </div>
          </div>
        </div>
      )}
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="font-semibold text-sm">Nom du produit</label>
            <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="border p-2 w-full" />
          </div>
          <div>
            <label className="font-semibold text-sm">Catégorie</label>
            <input value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} className="border p-2 w-full" />
          </div>
        </div>
        <label className="font-semibold text-sm">Description</label>
        <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className="border p-2 w-full" rows={4} />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input type="number" placeholder="Prix" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} className="border p-2 w-full" />
          <input type="number" placeholder="Remise (%)" value={form.discountPercent} onChange={e => setForm({ ...form, discountPercent: e.target.value })} className="border p-2 w-full" />
          <input type="number" placeholder="Prix promo" value={form.promoPrice} onChange={e => setForm({ ...form, promoPrice: e.target.value })} className="border p-2 w-full" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input type="number" placeholder="Stock" value={form.stock} onChange={e => setForm({ ...form, stock: e.target.value })} className="border p-2 w-full" />
          <input placeholder="Shipping" value={form.shipping} onChange={e => setForm({ ...form, shipping: e.target.value })} className="border p-2 w-full" />
        </div>
        <label className="font-semibold text-sm">Couleurs</label>
        <div className="flex gap-2 mb-2">
          <input type="text" placeholder="Ajouter une couleur" value={colorInput} onChange={e => setColorInput(e.target.value)} className="border rounded px-2 py-1" />
          <button type="button" className="bg-blue-500 text-white px-3 py-1 rounded" onClick={() => { if (colorInput) { setForm(p => ({ ...p, colors: [...(p.colors||[]), colorInput] })); setColorInput(''); } }}>Ajouter</button>
        </div>
        <div className="flex gap-2 flex-wrap mb-2">
          {form.colors && form.colors.length ? form.colors.map((c, i) => (
            <span key={i} className="flex items-center gap-1 bg-gray-100 px-2 py-1 rounded text-sm">{c}<button type="button" className="text-red-500" onClick={() => setForm(p => ({ ...p, colors: p.colors.filter((_, idx) => idx !== i) }))}>×</button></span>
          )) : <span className="text-gray-400">Aucune couleur</span>}
        </div>
        <label className="font-semibold text-sm">Tailles</label>
        <div className="flex gap-2 mb-2">
          <input type="text" placeholder="Ajouter une taille" value={sizeInput} onChange={e => setSizeInput(e.target.value)} className="border rounded px-2 py-1" />
          <button type="button" className="bg-blue-500 text-white px-3 py-1 rounded" onClick={() => { if (sizeInput) { setForm(p => ({ ...p, sizes: [...(p.sizes||[]), sizeInput] })); setSizeInput(''); } }}>Ajouter</button>
        </div>
        <div className="flex gap-2 flex-wrap mb-2">
          {form.sizes && form.sizes.length ? form.sizes.map((s, i) => (
            <span key={i} className="flex items-center gap-1 bg-gray-100 px-2 py-1 rounded text-sm">{s}<button type="button" className="text-red-500" onClick={() => setForm(p => ({ ...p, sizes: p.sizes.filter((_, idx) => idx !== i) }))}>×</button></span>
          )) : <span className="text-gray-400">Aucune taille</span>}
        </div>
        <label className="font-semibold text-sm">Images</label>
        <input type="file" multiple accept="image/*" onChange={handleImageUpload} className="border p-2 rounded w-full" />
        <div className="flex gap-2 flex-wrap mt-2">
          {form.images && form.images.map((img, idx) => (
            <div key={idx} className="relative group">
              <img src={img} alt="Aperçu" className="h-16 w-16 object-cover rounded border" />
              <button type="button" className="absolute top-0 right-0 bg-red-600 text-white rounded-full p-1 text-xs opacity-80 group-hover:opacity-100" onClick={() => removeImage(idx)}>×</button>
            </div>
          ))}
        </div>
        <label className="font-semibold text-sm">Vidéos</label>
        <input type="file" multiple accept="video/*" onChange={handleVideoUpload} className="border p-2 rounded w-full" />
        <div className="flex gap-2 flex-wrap mt-2">
          {form.videos && form.videos.map((v, idx) => (
            <div key={idx} className="relative group">
              <video src={v} controls className="h-16 w-16 rounded border" style={{objectFit: 'cover'}} />
              <button type="button" className="absolute top-0 right-0 bg-red-600 text-white rounded-full p-1 text-xs opacity-80 group-hover:opacity-100" onClick={() => removeVideo(idx)}>×</button>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setPreview(true)} className="bg-orange-500 text-white px-4 py-2 rounded">Prévisualiser</button>
          <button type="submit" className="bg-green-600 text-white px-4 py-2 rounded">Enregistrer</button>
          <button type="button" onClick={onCancel} className="px-4 py-2 bg-gray-300 rounded">Annuler</button>
        </div>
      </form>
    </div>
  );
}
