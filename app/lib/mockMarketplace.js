// ─── Categories ───────────────────────────────────────────────────────────────
export const CATEGORIES = [
  { value: "All",                label: "Tous",               slug: "all",               icon: "apps" },
  { value: "Electronics",        label: "Électronique",       slug: "electronics",       icon: "devices" },
  { value: "Fashion",            label: "Mode",               slug: "fashion",           icon: "checkroom" },
  { value: "Cosmetics",          label: "Cosmétiques",        slug: "cosmetics",         icon: "face_retouching_natural" },
  { value: "Food & Fast Food",   label: "Alimentation",       slug: "food",              icon: "restaurant" },
  { value: "Local Products",     label: "Produits locaux",    slug: "local-products",    icon: "storefront" },
  { value: "Home & Furniture",   label: "Maison & Meubles",   slug: "home-furniture",    icon: "chair" },
  { value: "Phones & Accessories", label: "Téléphones",       slug: "phones",            icon: "smartphone" },
  { value: "Beauty & Health",    label: "Beauté & Santé",     slug: "beauty-health",     icon: "spa" },
  { value: "Groceries",          label: "Épicerie",           slug: "groceries",         icon: "shopping_basket" },
  { value: "Sports",             label: "Sports",             slug: "sports",            icon: "fitness_center" },
  { value: "Home & Garden",      label: "Maison & Jardin",    slug: "home-garden",       icon: "home" },
  { value: "Accessories",        label: "Accessoires",        slug: "accessories",       icon: "watch" },
];

export const SORT_OPTIONS = [
  { value: "popular", label: "Most Popular" },
  { value: "newest", label: "Newest" },
  { value: "price-asc", label: "Price ↑" },
  { value: "price-desc", label: "Price ↓" },
  { value: "rating", label: "Top Rated" },
];

// ─── Sellers ──────────────────────────────────────────────────────────────────
export const mockSellers = [
  {
    id: "s1",
    name: "TechHub Pro",
    logo: "https://i.pravatar.cc/80?img=10",
    verified: true,
    sales: 14820,
    rating: 4.8,
    followers: 6240,
    description:
      "Your #1 destination for premium electronics and smart gadgets. Authorized reseller for top global brands.",
    isLive: true,
    liveUrl: "https://www.tiktok.com/@techhubpro/live",
    joinedDate: "2021-03-15",
    productCount: 84,
    country: "United States",
    responseTime: "< 1 hour",
  },
  {
    id: "s2",
    name: "Fashion Forward",
    logo: "https://i.pravatar.cc/80?img=5",
    verified: true,
    sales: 9340,
    rating: 4.6,
    followers: 4120,
    description:
      "Discover the latest trends in men's and women's fashion. New collections drop every week.",
    isLive: false,
    liveUrl: "",
    joinedDate: "2022-01-10",
    productCount: 156,
    country: "France",
    responseTime: "< 2 hours",
  },
  {
    id: "s3",
    name: "Beauty Essentials",
    logo: "https://i.pravatar.cc/80?img=25",
    verified: false,
    sales: 3210,
    rating: 4.3,
    followers: 1850,
    description:
      "Natural and organic beauty products for radiant skin. Cruelty-free and eco-certified.",
    isLive: false,
    liveUrl: "",
    joinedDate: "2023-06-20",
    productCount: 42,
    country: "Canada",
    responseTime: "< 4 hours",
  },
  {
    id: "s4",
    name: "SportZone",
    logo: "https://i.pravatar.cc/80?img=15",
    verified: true,
    sales: 7680,
    rating: 4.7,
    followers: 3540,
    description:
      "Professional sports equipment, activewear, and fitness gear for all levels.",
    isLive: false,
    liveUrl: "",
    joinedDate: "2021-09-05",
    productCount: 98,
    country: "Germany",
    responseTime: "< 1 hour",
  },
];

// ─── Products ─────────────────────────────────────────────────────────────────
const rawProducts = [
  {
    id: "p1",
    name: "Premium Wireless Noise-Cancelling Headphones",
    price: 89.99,
    originalPrice: 129.99,
    discount: 31,
    rating: 4.7,
    reviewCount: 2847,
    image: "https://fakestoreapi.com/img/61mtL65D4cL._AC_SX679_.jpg",
    images: [
      "https://fakestoreapi.com/img/61mtL65D4cL._AC_SX679_.jpg",
      "https://fakestoreapi.com/img/81Zt42inocL._AC_SX679_.jpg",
      "https://fakestoreapi.com/img/71kEqp3aZaL._AC_SX679_.jpg",
    ],
    category: "Electronics",
    stock: 15,
    sellerId: "s1",
    description:
      "Experience studio-quality sound anywhere with our premium wireless headphones. Features 40-hour battery life, multipoint connectivity, and class-leading Active Noise Cancellation.\n\n• 40-hour battery life\n• Active Noise Cancellation\n• Bluetooth 5.2\n• Foldable carry case included",
    highlights: [
      "🚚 Free delivery in 2–3 days",
      "🔥 31% discount today only",
      "⭐ #1 Top seller in Electronics",
      "⚡ Only 15 left in stock",
    ],
    tags: ["electronics", "audio", "wireless"],
    sold: 4200,
  },
  {
    id: "p2",
    name: "Smart Fitness Tracker with GPS & Heart Rate Monitor",
    price: 149.0,
    originalPrice: 199.99,
    discount: 25,
    rating: 4.5,
    reviewCount: 1423,
    image: "https://fakestoreapi.com/img/61IBBVJvSDL._AC_SY879_.jpg",
    images: ["https://fakestoreapi.com/img/61IBBVJvSDL._AC_SY879_.jpg"],
    category: "Electronics",
    stock: 8,
    sellerId: "s1",
    description:
      "Advanced fitness tracker with built-in GPS, 24/7 heart rate monitoring, sleep tracking, and 50+ workout modes. 10-day battery life.",
    highlights: [
      "💪 50+ workout modes",
      "🔋 10-day battery life",
      "🏆 Best GPS accuracy in class",
      "💧 5ATM waterproof rated",
    ],
    tags: ["electronics", "wearable", "fitness"],
    sold: 1800,
  },
  {
    id: "p3",
    name: "Men's Premium Slim Fit Casual Shirt",
    price: 34.99,
    originalPrice: 49.99,
    discount: 30,
    rating: 4.4,
    reviewCount: 867,
    image: "https://fakestoreapi.com/img/71-3HjGNDUL._AC_SY879._SX._UX._SY._UY_.jpg",
    images: ["https://fakestoreapi.com/img/71-3HjGNDUL._AC_SY879._SX._UX._SY._UY_.jpg"],
    category: "Fashion",
    stock: 50,
    sellerId: "s2",
    description:
      "Premium 100% cotton slim-fit casual shirt. Available in 8 colors. Machine washable, perfect for office or casual outings.",
    highlights: [
      "👕 8 colors available",
      "🌿 100% premium cotton",
      "🔥 Bestseller this week",
      "📦 Delivery in 1–2 days",
    ],
    tags: ["fashion", "men", "shirt"],
    sold: 3100,
  },
  {
    id: "p4",
    name: "Women's Floral Summer Dress – New 2026 Collection",
    price: 42.0,
    originalPrice: 65.0,
    discount: 35,
    rating: 4.6,
    reviewCount: 1204,
    image: "https://fakestoreapi.com/img/71z3kpMAYsL._AC_UY879_.jpg",
    images: ["https://fakestoreapi.com/img/71z3kpMAYsL._AC_UY879_.jpg"],
    category: "Fashion",
    stock: 23,
    sellerId: "s2",
    description:
      "Elegant floral summer dress with lightweight breathable fabric. Available in XS–2XL. Perfect for beach, brunch, or outdoor events.",
    highlights: [
      "🌸 New summer 2026 collection",
      "🔥 35% off this week",
      "💃 Sizes XS to 2XL",
      "♻️ Eco-friendly fabric",
    ],
    tags: ["fashion", "women", "dress"],
    sold: 2700,
  },
  {
    id: "p5",
    name: "Professional Non-Slip Yoga Mat with Alignment Lines",
    price: 29.99,
    originalPrice: 44.99,
    discount: 33,
    rating: 4.8,
    reviewCount: 3156,
    image: "https://fakestoreapi.com/img/81fAn66dRRL._AC_SX679_.jpg",
    images: ["https://fakestoreapi.com/img/81fAn66dRRL._AC_SX679_.jpg"],
    category: "Sports",
    stock: 40,
    sellerId: "s4",
    description:
      "6mm thick extra-wide professional yoga mat with superior non-slip grip and alignment lines. Includes carrying strap.",
    highlights: [
      "🧘 Professional grade quality",
      "🔒 Superior non-slip grip",
      "🎯 Printed alignment markers",
      "🌿 Eco-friendly TPE material",
    ],
    tags: ["sports", "yoga", "fitness"],
    sold: 6800,
  },
  {
    id: "p6",
    name: "18K Gold Crystal Pendant Necklace Set",
    price: 49.99,
    originalPrice: 79.99,
    discount: 37,
    rating: 4.5,
    reviewCount: 542,
    image: "https://fakestoreapi.com/img/71pWzhdJNwL._AC_UL640_FMwebp_QL65_.jpg",
    images: ["https://fakestoreapi.com/img/71pWzhdJNwL._AC_UL640_FMwebp_QL65_.jpg"],
    category: "Accessories",
    stock: 12,
    sellerId: "s3",
    description:
      "Elegant 18K gold-plated necklace set with genuine crystal pendant and matching earrings. Gift box included.",
    highlights: [
      "✨ 18K gold plated finish",
      "💎 Genuine crystal pendant",
      "🎁 Gift-ready box included",
      "⚡ Flash sale ends tonight",
    ],
    tags: ["jewelry", "accessories", "women"],
    sold: 950,
  },
  {
    id: "p7",
    name: "Portable Bluetooth Speaker – 360° Surround Sound",
    price: 54.99,
    originalPrice: 79.99,
    discount: 31,
    rating: 4.6,
    reviewCount: 1892,
    image: "https://fakestoreapi.com/img/61mtL65D4cL._AC_SX679_.jpg",
    images: ["https://fakestoreapi.com/img/61mtL65D4cL._AC_SX679_.jpg"],
    category: "Electronics",
    stock: 25,
    sellerId: "s1",
    description:
      "Immersive 360° sound with 20W output, 24-hour playtime, IPX7 waterproof, and built-in microphone.",
    highlights: [
      "🔊 360° surround sound",
      "⏱️ 24-hour battery life",
      "💧 IPX7 waterproof",
      "📱 Connect 2 devices",
    ],
    tags: ["electronics", "audio", "portable"],
    sold: 3400,
  },
  {
    id: "p8",
    name: "Vitamin C + Hyaluronic Acid Brightening Face Serum",
    price: 38.99,
    originalPrice: 54.99,
    discount: 29,
    rating: 4.7,
    reviewCount: 2134,
    image: "https://fakestoreapi.com/img/71pWzhdJNwL._AC_UL640_FMwebp_QL65_.jpg",
    images: ["https://fakestoreapi.com/img/71pWzhdJNwL._AC_UL640_FMwebp_QL65_.jpg"],
    category: "Beauty",
    stock: 35,
    sellerId: "s3",
    description:
      "Brightening serum with 15% Vitamin C, Hyaluronic Acid, and Niacinamide. Dermatologist-tested for all skin types.",
    highlights: [
      "✨ Visible results in 7 days",
      "🌿 100% natural ingredients",
      "👩‍⚕️ Dermatologist tested",
      "🔥 29% off for new customers",
    ],
    tags: ["beauty", "skincare", "serum"],
    sold: 4100,
  },
  {
    id: "p9",
    name: "Anti-Theft Laptop Backpack with USB Charging Port",
    price: 45.0,
    originalPrice: 65.0,
    discount: 31,
    rating: 4.5,
    reviewCount: 987,
    image: "https://fakestoreapi.com/img/81Zt42inocL._AC_SX679_.jpg",
    images: ["https://fakestoreapi.com/img/81Zt42inocL._AC_SX679_.jpg"],
    category: "Accessories",
    stock: 18,
    sellerId: "s4",
    description:
      "Anti-theft backpack with 15.6\" padded compartment, USB charging port, hidden pockets, and water-resistant Oxford fabric.",
    highlights: [
      "🔌 Built-in USB charging port",
      "🔒 Anti-theft zip design",
      "💼 Fits 15.6\" laptops",
      "💧 Water-resistant fabric",
    ],
    tags: ["accessories", "bags", "laptop"],
    sold: 2200,
  },
  {
    id: "p10",
    name: "Lightweight Responsive Foam Running Shoes",
    price: 79.99,
    originalPrice: 119.99,
    discount: 33,
    rating: 4.6,
    reviewCount: 1567,
    image: "https://fakestoreapi.com/img/71-3HjGNDUL._AC_SY879._SX._UX._SY._UY_.jpg",
    images: ["https://fakestoreapi.com/img/71-3HjGNDUL._AC_SY879._SX._UX._SY._UY_.jpg"],
    category: "Sports",
    stock: 30,
    sellerId: "s4",
    description:
      "Ultra-lightweight running shoes with responsive foam midsole. Available in 6 colors and full size range.",
    highlights: [
      "👟 Ultra-lightweight design",
      "⚡ Responsive foam tech",
      "🏃 All-terrain ready",
      "🌬️ Maximum breathability",
    ],
    tags: ["sports", "shoes", "running"],
    sold: 5100,
  },
  {
    id: "p11",
    name: "4K Smart Home Security Camera with AI Detection",
    price: 129.0,
    originalPrice: 179.0,
    discount: 28,
    rating: 4.4,
    reviewCount: 743,
    image: "https://fakestoreapi.com/img/51UDEzMJVpL._AC_UL640_QL65_ML3_.jpg",
    images: ["https://fakestoreapi.com/img/51UDEzMJVpL._AC_UL640_QL65_ML3_.jpg"],
    category: "Electronics",
    stock: 7,
    sellerId: "s1",
    description:
      "4K home security camera with AI motion detection, 30m night vision, two-way audio, and 30-day cloud storage.",
    highlights: [
      "📹 4K ultra HD recording",
      "🌙 30m night vision range",
      "🤖 AI motion detection",
      "☁️ 30-day cloud storage free",
    ],
    tags: ["electronics", "security", "smart-home"],
    sold: 1400,
  },
  {
    id: "p12",
    name: "Ultrasonic Aromatherapy Essential Oil Diffuser",
    price: 32.99,
    originalPrice: 49.99,
    discount: 34,
    rating: 4.7,
    reviewCount: 2891,
    image: "https://fakestoreapi.com/img/81fAn66dRRL._AC_SX679_.jpg",
    images: ["https://fakestoreapi.com/img/81fAn66dRRL._AC_SX679_.jpg"],
    category: "Home & Garden",
    stock: 45,
    sellerId: "s3",
    description:
      "500ml ultrasonic aromatherapy diffuser with 7 LED colors, programmable timer, and whisper-quiet operation. Starter oils set included.",
    highlights: [
      "🕯️ 7 LED color modes",
      "🌙 Auto-shutoff safety",
      "🔇 Ultra-quiet operation",
      "🌺 Starter oils set included",
    ],
    tags: ["home", "wellness", "aromatherapy"],
    sold: 5900,
  },
];

// Normalize: add `title` alias for `name` + delivery fields defaults
const DELIVERY_DEFAULTS = [
  { deliveryDays: 3,  freeShipping: true,  shippingCost: 0 },
  { deliveryDays: 5,  freeShipping: true,  shippingCost: 0 },
  { deliveryDays: 2,  freeShipping: false, shippingCost: 3.99 },
  { deliveryDays: 7,  freeShipping: true,  shippingCost: 0 },
  { deliveryDays: 4,  freeShipping: false, shippingCost: 2.99 },
  { deliveryDays: 3,  freeShipping: true,  shippingCost: 0 },
  { deliveryDays: 10, freeShipping: false, shippingCost: 5.99 },
  { deliveryDays: 2,  freeShipping: true,  shippingCost: 0 },
  { deliveryDays: 5,  freeShipping: false, shippingCost: 3.49 },
  { deliveryDays: 3,  freeShipping: true,  shippingCost: 0 },
  { deliveryDays: 4,  freeShipping: true,  shippingCost: 0 },
  { deliveryDays: 3,  freeShipping: true,  shippingCost: 0 },
];
export const mockProducts = rawProducts.map((p, i) => ({
  ...p,
  title: p.name,
  ...(DELIVERY_DEFAULTS[i] || { deliveryDays: 5, freeShipping: true, shippingCost: 0 }),
}));

// ─── Helpers ──────────────────────────────────────────────────────────────────
export function getProductById(id) {
  return mockProducts.find((p) => p.id === id) || null;
}

export function getSellerById(id) {
  return mockSellers.find((s) => s.id === id) || null;
}

export function getProductsBySeller(sellerId) {
  return mockProducts.filter((p) => p.sellerId === sellerId);
}

export function getSimilarProducts(productId, limit = 6) {
  const product = getProductById(productId);
  if (!product) return [];
  return mockProducts
    .filter((p) => p.id !== productId && p.category === product.category)
    .slice(0, limit);
}

export function getTrendingProducts(limit = 6) {
  return [...mockProducts]
    .sort((a, b) => b.reviewCount - a.reviewCount)
    .slice(0, limit);
}

export function getRecommendedProducts(limit = 8) {
  return [...mockProducts]
    .sort((a, b) => b.rating - a.rating)
    .slice(0, limit);
}

export function filterAndSort(products, { category, priceRange, minRating, sortBy, query } = {}) {
  let result = [...products];

  if (category && category !== "All") {
    result = result.filter((p) => p.category === category);
  }
  if (priceRange) {
    result = result.filter(
      (p) => p.price >= priceRange[0] && p.price <= priceRange[1]
    );
  }
  if (minRating) {
    result = result.filter((p) => (p.rating || 0) >= minRating);
  }
  if (query) {
    const q = query.toLowerCase();
    result = result.filter(
      (p) =>
        (p.name || p.title || "").toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q) ||
        (p.tags || []).some((t) => t.includes(q))
    );
  }
  switch (sortBy) {
    case "price-asc":
      result.sort((a, b) => a.price - b.price);
      break;
    case "price-desc":
      result.sort((a, b) => b.price - a.price);
      break;
    case "rating":
      result.sort((a, b) => (b.rating || 0) - (a.rating || 0));
      break;
    case "newest":
      result.reverse();
      break;
    default: // popular
      result.sort((a, b) => b.reviewCount - a.reviewCount);
  }
  return result;
}
