import React from 'react';
import { Link } from 'react-router-dom';

export default function SellerCenter() {
  return (
    <section className="max-w-7xl mx-auto px-2 my-8">
      <div className="rounded-2xl p-6 shadow-xl bg-gradient-to-r from-orange-100 via-yellow-50 to-pink-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 relative overflow-hidden">
        <div className="flex items-center gap-4">
          <span className="inline-block animate-bounce">
            <svg width="48" height="48" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="24" cy="24" r="24" fill="url(#grad)" />
              <path d="M16 32V20a8 8 0 0116 0v12" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
              <rect x="18" y="32" width="12" height="6" rx="2" fill="#fff" />
              <defs>
                <linearGradient id="grad" x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#F97316" />
                  <stop offset="1" stopColor="#EC4899" />
                </linearGradient>
              </defs>
            </svg>
          </span>
          <div>
            <h3 className="text-2xl font-extrabold text-gray-900 drop-shadow">Votre boutique — IBXpress Seller</h3>
            <p className="mt-1 text-sm text-gray-700">Publiez vos produits rapidement, gérez vos ventes et suivez vos performances depuis un tableau de bord simplifié.</p>
            <ul className="mt-2 text-sm list-disc pl-5 space-y-1 text-gray-600">
              <li>Publier un produit</li>
              <li>Gérer commandes</li>
              <li>Statistiques et paiements</li>
            </ul>
          </div>
        </div>
        <div className="flex flex-col sm:items-end">
          <Link to="/seller-space" className="bg-gradient-to-r from-orange-400 to-pink-500 text-white px-6 py-3 rounded-xl font-bold shadow-lg hover:scale-105 hover:shadow-2xl transition-all duration-300">Accéder au Seller Center</Link>
          <Link to="/seller-space" className="mt-2 text-sm underline text-orange-600 hover:text-pink-500">Créer un compte vendeur</Link>
        </div>
        <span className="absolute top-4 right-4 px-3 py-1 bg-pink-500 text-white text-xs font-bold rounded-full animate-pulse shadow">Nouveau !</span>
      </div>
    </section>
  );
}
