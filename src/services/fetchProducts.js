

import axios from 'axios';
import { mapFakeStoreProduct } from './mappers';
import { loadVendorProducts } from './vendorStore';

// Récupère les produits depuis Fake Store API et y ajoute les produits vendors sauvegardés
export async function getProducts() {
  try {
    const response = await axios.get('https://fakestoreapi.com/products');
    const remote = response.data.map(mapFakeStoreProduct);
    const vendors = loadVendorProducts();
    // Vendor products are assumed to already follow the internal model
    return [...vendors, ...remote];
  } catch (e) {
    return loadVendorProducts();
  }
}
