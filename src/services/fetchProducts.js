

import axios from 'axios';
import { mapFakeStoreProduct } from './mappers';

// Récupère les produits depuis Fake Store API
export async function getProducts() {
  try {
    const response = await axios.get('https://fakestoreapi.com/products');
    // On adapte le format pour correspondre au productModel
  return response.data.map(mapFakeStoreProduct);
  } catch (e) {
    return [];
  }
}
