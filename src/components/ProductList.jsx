import ProductCard from "./ProductCard";

export default function ProductList({ products, onCompare, compareList, onFavorite, favoriteList, preferences }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 p-4">
      {products.map((product) => (
        <ProductCard
          key={product.id}
          product={product}
          onCompare={onCompare}
          isCompared={compareList && compareList.some(p => p.id === product.id)}
          onFavorite={onFavorite}
          isFavorite={favoriteList && favoriteList.some(it => (it.productId || it.id) === product.id)}
          preferences={preferences}
        />
      ))}
    </div>
  );
}
