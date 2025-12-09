import React from 'react';
import { Link } from 'react-router-dom';

const categories = [
  {slug: 'phones', title: 'Téléphones', img: '/images/categories/phones.svg'},
  {slug: 'fashion', title: 'Mode Femme', img: '/images/categories/fashion.svg'},
  {slug: 'beauty', title: 'Beauté', img: '/images/categories/beauty.svg'},
  {slug: 'accessories', title: 'Accessoires', img: '/images/categories/accessories.svg'},
  {slug: 'home', title: 'Électroménager', img: '/images/categories/home.svg'},
  {slug: 'computers', title: 'Ordinateurs', img: '/images/categories/computers.svg'},
  {slug: 'gaming', title: 'Gaming', img: '/images/categories/gaming.svg'},
  {slug: 'kitchen', title: 'Maison & Cuisine', img: '/images/categories/kitchen.svg'}
];

export default function FeaturedCategories() {
  return (
    <section className="max-w-7xl mx-auto px-2 my-8">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-2xl font-extrabold">Categories en vedette</h3>
        <Link to="/categories" className="text-sm text-orange-600 font-semibold">Voir toutes</Link>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
        {categories.map(cat => (
          <Link key={cat.slug} to={`/category/${cat.slug}`} className="group block rounded-lg overflow-hidden bg-white/5 hover:shadow-lg transform hover:-translate-y-1 transition">
            <div className="relative w-full h-40 bg-gray-100 dark:bg-gray-700">
              <img src={cat.img} alt={cat.title} className="w-full h-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/25 to-transparent" />
              <div className="absolute left-3 bottom-3 text-white font-bold text-sm">{cat.title}</div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
