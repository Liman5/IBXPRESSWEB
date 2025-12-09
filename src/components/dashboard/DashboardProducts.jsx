import React, { useState, useEffect } from "react";
import { Link } from 'react-router-dom';
export default function DashboardProducts({ products, onCreate, onUpdate, onDelete }) {
  const [newProduct, setNewProduct] = useState({
    name: "",
    description: "",
    price: "",
    promoPrice: "",
    discountPercent: "",
    stock: "",
    images: [],
    videos: [],
    image: "",
    category: "",
    colors: [],
    sizes: [],
    shipping: "",
    options: ""
  });
  const [colorInput, setColorInput] = useState("");
  const [sizeInput, setSizeInput] = useState("");
  const [preview, setPreview] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [editingProduct, setEditingProduct] = useState(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const handleImageUpload = e => {
    const files = Array.from(e.target.files);
    setNewProduct(p => ({ ...p, images: [...p.images, ...files.map(f => URL.createObjectURL(f))] }));
  };
  const handleVideoUpload = e => {
    const files = Array.from(e.target.files);
    setNewProduct(p => ({ ...p, videos: [...p.videos, ...files.map(f => URL.createObjectURL(f))] }));
  };

  // Calcul du prix remisé (utilise des nombres pour éviter les problèmes de chaînes)
  const numericPrice = parseFloat(newProduct.price) || 0;
  const numericDiscount = parseFloat(newProduct.discountPercent) || 0;
  const discountPrice = (numericPrice > 0 && numericDiscount > 0)
    ? Math.round(numericPrice * (1 - numericDiscount / 100))
    : null;

  // Formatte les nombres (séparateur d'espaces)
  const formatNumber = n => {
    if (n == null || n === "") return '';
    return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  };

  // Fermer le modal avec la touche Escape
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') setPreview(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setPreview]);

  // Reset preview index when opening preview
  useEffect(() => {
    if (preview) setPreviewIndex(0);
  }, [preview]);

  // Combined media list for preview carousel
  const media = [
    ...(newProduct.images || []).map(src => ({ type: 'image', src })),
    ...(newProduct.videos || []).map(src => ({ type: 'video', src }))
  ];

  return (
  <>
    {preview && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-4" onClick={() => setPreview(false)}>
        <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full overflow-hidden" onClick={e => e.stopPropagation()}>
          <button className="absolute top-4 right-4 text-gray-500 hover:text-orange-600 text-2xl z-30" onClick={() => setPreview(false)} aria-label="Fermer la prévisualisation">
            <span className="material-icons">close</span>
          </button>
          <div className="flex flex-col">
            {/* Image en haut - carousel */}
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
              {/* Thumbnails */}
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
            {/* Détails en bas */}
            <div className="p-4">
              <h3 className="text-lg font-bold text-orange-700">{newProduct.name || 'Nom du produit'}</h3>
              <div className="mt-2 flex items-center gap-3">
                {(numericPrice > 0 && numericDiscount > 0) ? (
                  <>
                    <span className="line-through text-gray-400 text-sm">{formatNumber(numericPrice)} FCFA</span>
                    <span className="text-orange-700 font-bold text-lg">{formatNumber(discountPrice)} FCFA</span>
                    <span className="text-green-600 text-xs bg-green-50 px-2 py-1 rounded">-{numericDiscount}%</span>
                  </>
                ) : (
                  <span className="text-orange-700 font-bold text-lg">{numericPrice > 0 ? `${formatNumber(numericPrice)} FCFA` : 'Prix'}</span>
                )}
                {newProduct.promoPrice && <span className="ml-2 text-green-600 text-sm bg-green-50 px-2 py-1 rounded">Promo : {formatNumber(newProduct.promoPrice)} FCFA</span>}
              </div>
              <p className="text-gray-600 mt-3 text-sm">{newProduct.description || 'Description du produit'}</p>
              <div className="mt-3 flex flex-wrap gap-2 text-sm text-gray-500">
                <div>Stock : <span className="font-semibold text-gray-800">{newProduct.stock || '—'}</span></div>
                <div>• Catégorie : <span className="font-semibold text-gray-800">{newProduct.category || '—'}</span></div>
                <div>• Couleurs : <span className="font-semibold text-gray-800">{newProduct.colors && newProduct.colors.length ? newProduct.colors.join(', ') : '—'}</span></div>
                <div>• Tailles : <span className="font-semibold text-gray-800">{newProduct.sizes && newProduct.sizes.length ? newProduct.sizes.join(', ') : '—'}</span></div>
              </div>
              {/* Footer: juste un rappel visuel, pas d'actions */}
              <div className="mt-4 text-xs text-gray-500">Aperçu : ce rendu montre comment le produit apparaîtra une fois publié.</div>
            </div>
          </div>
        </div>
      </div>
    )}
    <div className="space-y-8">
      {/* Ajouter un produit */}
      <section className="bg-white rounded-xl shadow-lg p-6 mb-4 max-w-2xl">
        <h2 className="text-xl font-bold text-orange-700 mb-4 flex items-center gap-2">
          <span className="material-icons text-orange-500">add_box</span>
          Ajouter un produit
        </h2>
        <div className="flex flex-col md:flex-row gap-6">
          <div className="flex-1 flex flex-col gap-3">
            <label className="font-semibold text-sm">Nom du produit</label>
            <input type="text" placeholder="Ex: Montre connectée" value={newProduct.name} onChange={e => setNewProduct({ ...newProduct, name: e.target.value })} className="border rounded px-3 py-2" />
            <label className="font-semibold text-sm">Description</label>
            <textarea placeholder="Décrivez le produit, ses avantages..." value={newProduct.description} onChange={e => setNewProduct({ ...newProduct, description: e.target.value })} className="border rounded px-3 py-2" />
            <label className="font-semibold text-sm">Catégorie</label>
            <select value={newProduct.category} onChange={e => setNewProduct({ ...newProduct, category: e.target.value })} className="border rounded px-3 py-2">
              <option value="">Sélectionner une catégorie</option>
              <option value="Électronique">Électronique</option>
              <option value="Accessoires">Accessoires</option>
              <option value="Maison">Maison</option>
              <option value="Beauté">Beauté</option>
              <option value="Vêtements">Vêtements</option>
              <option value="Chaussures">Chaussures</option>
              <option value="Montres">Montres</option>
              <option value="Sport">Sport</option>
              <option value="Enfants">Enfants</option>
              <option value="Auto">Auto</option>
              <option value="Autres">Autres</option>
            </select>
            <div className="flex gap-3">
              <div className="flex-1">
                <label className="font-semibold text-sm">Prix</label>
                <input type="number" placeholder="Prix normal" value={newProduct.price} onChange={e => setNewProduct({ ...newProduct, price: e.target.value })} className="border rounded px-3 py-2" />
              </div>
              <div className="flex-1">
                <label className="font-semibold text-sm">Remise (%)</label>
                  <input type="number" min="0" max="100" placeholder="Remise en %" value={newProduct.discountPercent} onChange={e => setNewProduct({ ...newProduct, discountPercent: e.target.value })} className="border rounded px-3 py-2" />
                  {/* Encadré petit montrant le prix après remise en temps réel */}
                  {(numericPrice > 0 && numericDiscount > 0) && (
                    <div className="mt-2 text-sm bg-gray-50 border border-gray-200 text-gray-800 px-3 py-1 rounded">
                      Prix après remise : <span className="font-bold">{discountPrice} FCFA</span>
                    </div>
                  )}
              </div>
              <div className="flex-1">
                <label className="font-semibold text-sm">Prix promo</label>
                <input type="number" placeholder="Prix promotionnel" value={newProduct.promoPrice} onChange={e => setNewProduct({ ...newProduct, promoPrice: e.target.value })} className="border rounded px-3 py-2" />
              </div>
            </div>
            <label className="font-semibold text-sm">Stock disponible</label>
            <input type="number" placeholder="Quantité en stock" value={newProduct.stock} onChange={e => setNewProduct({ ...newProduct, stock: e.target.value })} className="border rounded px-3 py-2" />
            <label className="font-semibold text-sm">Couleurs</label>
            <div className="flex gap-2 mb-2">
              <input type="text" placeholder="Ajouter une couleur (ex: Rouge)" value={colorInput} onChange={e => setColorInput(e.target.value)} className="border rounded px-2 py-1" />
              <button type="button" className="bg-blue-500 text-white px-3 py-1 rounded" onClick={() => {
                if (colorInput) {
                  setNewProduct(p => ({ ...p, colors: [...p.colors, colorInput] }));
                  setColorInput("");
                }
              }}>Ajouter</button>
            </div>
            <div className="flex gap-2 flex-wrap mb-2">
              {newProduct.colors.length > 0 ? newProduct.colors.map((color, idx) => (
                <span key={idx} className="flex items-center gap-1 bg-gray-100 px-2 py-1 rounded text-sm">
                  {color}
                  <button type="button" className="text-red-500" onClick={() => {
                    setNewProduct(p => ({ ...p, colors: p.colors.filter((_, i) => i !== idx) }));
                  }}>×</button>
                </span>
              )) : <span className="text-gray-400">Aucune couleur</span>}
            </div>
            <label className="font-semibold text-sm">Tailles</label>
            <div className="flex gap-2 mb-2">
              <input type="text" placeholder="Ajouter une taille (ex: M, 42)" value={sizeInput} onChange={e => setSizeInput(e.target.value)} className="border rounded px-2 py-1" />
              <button type="button" className="bg-blue-500 text-white px-3 py-1 rounded" onClick={() => {
                if (sizeInput) {
                  setNewProduct(p => ({ ...p, sizes: [...p.sizes, sizeInput] }));
                  setSizeInput("");
                }
              }}>Ajouter</button>
            </div>
            <div className="flex gap-2 flex-wrap mb-2">
              {newProduct.sizes.length > 0 ? newProduct.sizes.map((size, idx) => (
                <span key={idx} className="flex items-center gap-1 bg-gray-100 px-2 py-1 rounded text-sm">
                  {size}
                  <button type="button" className="text-red-500" onClick={() => {
                    setNewProduct(p => ({ ...p, sizes: p.sizes.filter((_, i) => i !== idx) }));
                  }}>×</button>
                </span>
              )) : <span className="text-gray-400">Aucune taille</span>}
            </div>
            <label className="font-semibold text-sm">Livraison</label>
            <input type="text" placeholder="Ex: Gratuite, Express, etc." value={newProduct.shipping} onChange={e => setNewProduct({ ...newProduct, shipping: e.target.value })} className="border rounded px-3 py-2" />
            <label className="font-semibold text-sm">Images du produit</label>
            <input type="file" multiple accept="image/*" onChange={handleImageUpload} className="border rounded px-3 py-2" />
            <div className="flex gap-2 flex-wrap mt-2">
              {newProduct.images.map((img, idx) => (
                <div key={idx} className="relative group">
                  <img src={img} alt="Aperçu" className="h-16 w-16 object-cover rounded border" />
                  <button type="button" className="absolute top-0 right-0 bg-red-600 text-white rounded-full p-1 text-xs opacity-80 group-hover:opacity-100" title="Supprimer" onClick={() => setNewProduct(p => {
                    // revoke object URL if it's a blob URL
                    try { if (typeof img === 'string' && img.startsWith('blob:')) URL.revokeObjectURL(img); } catch(e){}
                    return { ...p, images: p.images.filter((_, i) => i !== idx) };
                  })}>×</button>
                </div>
              ))}
            </div>
            <label className="font-semibold text-sm">Vidéos de démonstration (15-30s)</label>
            <input type="file" multiple accept="video/*" onChange={handleVideoUpload} className="border rounded px-3 py-2" />
            <div className="flex gap-2 flex-wrap mt-2">
              {newProduct.videos.map((vid, idx) => (
                <div key={idx} className="relative group">
                  <video src={vid} controls className="h-16 w-16 rounded border" style={{objectFit:'cover'}} />
                  <button type="button" className="absolute top-0 right-0 bg-red-600 text-white rounded-full p-1 text-xs opacity-80 group-hover:opacity-100" title="Supprimer" onClick={() => setNewProduct(p => {
                    try { if (typeof vid === 'string' && vid.startsWith('blob:')) URL.revokeObjectURL(vid); } catch(e){}
                    return { ...p, videos: p.videos.filter((_, i) => i !== idx) };
                  })}>×</button>
                </div>
              ))}
            </div>
            <button className="bg-orange-500 text-white font-bold py-2 px-6 rounded-full shadow-lg mt-2" onClick={() => setPreview(true)}>Prévisualiser</button>
            <button
              className="bg-green-600 text-white font-bold py-2 px-6 rounded-full shadow-lg mt-2"
              onClick={() => {
                // central handler to add product and show success toast
                onCreate(newProduct);
                setNewProduct({ name: "", description: "", price: "", promoPrice: "", discountPercent: "", stock: "", images: [], videos: [], image: "", category: "", colors: [], sizes: [], shipping: "", options: "" });
                setPreview(false);
                setShowSuccess(true);
                setTimeout(() => setShowSuccess(false), 4000);
              }}
            >
              Ajouter
            </button>
          </div>
        </div>
      </section>
      {/* Success toast */}
      {showSuccess && (
        <div className="fixed bottom-8 left-1/2 transform -translate-x-1/2 z-50">
          <div className="max-w-md w-full bg-white rounded-xl shadow-lg border border-green-100 p-4 flex items-start gap-3 animate-slide-up">
            <div className="flex-shrink-0 bg-green-50 p-2 rounded-full">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <div className="flex-1">
              <div className="font-semibold text-gray-800">Votre produit a été publié avec succès 🎉</div>
              <div className="text-sm text-gray-600 mt-1">Vous pouvez le consulter en accédant à votre boutique.</div>
              <div className="mt-3">
                <Link to="/store" className="inline-block bg-green-600 text-white px-3 py-1 rounded-full text-sm font-semibold hover:bg-green-700 transition">Accéder à ma boutique</Link>
                <button onClick={() => setShowSuccess(false)} className="ml-3 text-sm text-gray-500 hover:text-gray-700">Annuler</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Liste des produits */}
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        {/* ...existing code... */}
      </section>
    </div>
  </>
  );
}
