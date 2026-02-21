import axios from 'axios';
import { mapFakeStoreProduct } from './mappers';
import { loadVendorProducts } from './vendorStore';

// Produits de fallback en cas d'erreur API
const fallbackProducts = [
  {
    id: 1,
    title: "Wireless Bluetooth Headphones",
    price: 129.99,
    description: "High-quality wireless headphones with noise cancellation",
    image: "https://via.placeholder.com/300x300?text=Headphones",
    category: "electronics",
    rating: { rate: 4.5, count: 87 }
  },
  {
    id: 2,
    title: "USB-C Fast Charger",
    price: 25.99,
    description: "65W USB-C charger for laptops and phones",
    image: "https://via.placeholder.com/300x300?text=Charger",
    category: "electronics",
    rating: { rate: 4.7, count: 156 }
  },
  {
    id: 3,
    title: "Premium Backpack",
    price: 89.99,
    description: "Water-resistant travel backpack with laptop compartment",
    image: "https://via.placeholder.com/300x300?text=Backpack",
    category: "men's clothing",
    rating: { rate: 4.6, count: 234 }
  },
  {
    id: 4,
    title: "Smartwatch Pro",
    price: 299.99,
    description: "Advanced fitness tracking and notifications",
    image: "https://via.placeholder.com/300x300?text=Smartwatch",
    category: "electronics",
    rating: { rate: 4.8, count: 445 }
  },
  {
    id: 5,
    title: "Wireless Mouse",
    price: 39.99,
    description: "Ergonomic wireless mouse with precision tracking",
    image: "https://via.placeholder.com/300x300?text=Mouse",
    category: "electronics",
    rating: { rate: 4.3, count: 312 }
  },
  {
    id: 6,
    title: "Mechanical Keyboard",
    price: 149.99,
    description: "RGB mechanical keyboard with Cherry MX switches",
    image: "https://via.placeholder.com/300x300?text=Keyboard",
    category: "electronics",
    rating: { rate: 4.7, count: 567 }
  },
  {
    id: 7,
    title: "Premium Bedding Set",
    price: 129.99,
    description: "Luxury Egyptian cotton 600 thread count bedding",
    image: "https://via.placeholder.com/300x300?text=Bedding",
    category: "home",
    rating: { rate: 4.4, count: 189 }
  },
  {
    id: 8,
    title: "Desk Lamp LED",
    price: 59.99,
    description: "Adjustable LED desk lamp with USB charging",
    image: "https://via.placeholder.com/300x300?text=Lamp",
    category: "home",
    rating: { rate: 4.6, count: 278 }
  },
  {
    id: 9,
    title: "Office Chair Pro",
    price: 349.99,
    description: "Ergonomic office chair with lumbar support",
    image: "https://via.placeholder.com/300x300?text=Chair",
    category: "furniture",
    rating: { rate: 4.5, count: 423 }
  },
  {
    id: 10,
    title: "Gold Bracelet",
    price: 199.99,
    description: "18K gold plated stainless steel bracelet",
    image: "https://via.placeholder.com/300x300?text=Bracelet",
    category: "jewelery",
    rating: { rate: 4.6, count: 156 }
  },
  {
    id: 11,
    title: "Designer Sunglasses",
    price: 179.99,
    description: "UV protection designer sunglasses",
    image: "https://via.placeholder.com/300x300?text=Sunglasses",
    category: "accessories",
    rating: { rate: 4.4, count: 234 }
  },
  {
    id: 12,
    title: "Premium Handbag",
    price: 249.99,
    description: "Genuine leather luxury handbag",
    image: "https://via.placeholder.com/300x300?text=Handbag",
    category: "clothing",
    rating: { rate: 4.7, count: 345 }
  }
];

// Récupère les produits depuis Fake Store API et y ajoute les produits vendors sauvegardés
export async function getProducts() {
  try {
    const response = await axios.get('https://fakestoreapi.com/products', {
      timeout: 5000
    });
    const remote = response.data.map(mapFakeStoreProduct);
    const vendors = loadVendorProducts();
    return [...vendors, ...remote];
  } catch (e) {
    console.warn('API Error, using fallback products:', e.message);
    // Retourne d'abord les produits vendors, puis les produits fallback
    const vendors = loadVendorProducts();
    return [...vendors, ...fallbackProducts];
  }
}
