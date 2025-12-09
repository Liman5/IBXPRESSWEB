// Simple vendor store using localStorage to persist vendor products per browser
// This is a lightweight stand-in for a real backend.

const VENDOR_KEY = 'ibx_vendor_products_v1';

export function loadVendorProducts() {
  try {
    const raw = localStorage.getItem(VENDOR_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    // normalize shape for frontend (provide `title` and `image` fields expected by ProductList/Home)
    return arr.map(p => ({
      id: p.id,
      title: p.title || p.name || p.name || '',
      name: p.name || p.title || '',
      description: p.description || '',
      images: p.images || (p.image ? [p.image] : []),
      image: (p.images && p.images[0]) || p.image || '',
      price: typeof p.price === 'number' ? p.price : parseFloat(p.price) || 0,
      category: p.category || 'Autres',
      stock: p.stock || 0,
      vendor: p.vendor || null,
      createdAt: p.createdAt || new Date().toISOString(),
      // keep original raw in case
      _raw: p,
    }));
  } catch (e) {
    return [];
  }
}

export function saveVendorProducts(products) {
  try {
    localStorage.setItem(VENDOR_KEY, JSON.stringify(products));
  } catch (e) {
    console.error('Failed to save vendor products', e);
  }
}

export function addVendorProduct(product) {
  // load raw storage, append normalized raw product then save
  const rawList = (() => {
    try {
      const raw = localStorage.getItem(VENDOR_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
  })();
  const newRaw = { ...product, id: Date.now() };
  rawList.push(newRaw);
  saveVendorProducts(rawList);
  // return normalized version (consistent with loadVendorProducts)
  return {
    id: newRaw.id,
    title: newRaw.title || newRaw.name || '',
    name: newRaw.name || newRaw.title || '',
    description: newRaw.description || '',
    images: newRaw.images || (newRaw.image ? [newRaw.image] : []),
    image: (newRaw.images && newRaw.images[0]) || newRaw.image || '',
    price: typeof newRaw.price === 'number' ? newRaw.price : parseFloat(newRaw.price) || 0,
    category: newRaw.category || 'Autres',
    stock: newRaw.stock || 0,
    vendor: newRaw.vendor || null,
    createdAt: newRaw.createdAt || new Date().toISOString(),
    _raw: newRaw,
  };
}

export function clearVendorProducts() {
  localStorage.removeItem(VENDOR_KEY);
}

export default { loadVendorProducts, saveVendorProducts, addVendorProduct, clearVendorProducts };
