export function mapFakeStoreProduct(p) {
  const isAffiliate = ["jewelery", "electronics"].includes(p.category);
  return {
    id: String(p.id),
    title: p.title,
    description: p.description,
    images: [p.image],
    image: p.image,
    price: p.price,
    currency: "USD",
    category: p.category,
    rating: {
      rate: p.rating?.rate || 0,
      count: p.rating?.count || 0
    },
    source: isAffiliate ? "affiliate" : "dropship",
    affiliateUrl: isAffiliate ? `https://fakestoreapi.com/products/${p.id}` : null,
  // stock: typeof p.rating?.count === 'number' ? p.rating.count : 10, // fallback stock
  };
}
