import React from 'react';
import { Link } from 'react-router-dom';

export default function SellerCenter(){
  return (
    <section className="max-w-7xl mx-auto px-2 my-6">
      <div className="bg-white/5 rounded-xl p-4 shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-xl font-extrabold">Votre boutique — IBXpress Seller</h3>
          <p className="mt-1 text-sm">Publiez vos produits rapidement, gérez vos ventes et suivez vos performances depuis un tableau de bord simplifié.</p>
          <ul className="mt-2 text-sm list-disc pl-5 space-y-1">
            <li>Publier un produit</li>
            <li>Gérer commandes</li>
            <li>Statistiques et paiements</li>
          </ul>
        </div>
        <div className="flex flex-col sm:items-end">
          <Link to="/seller-space" className="bg-orange-500 text-white px-4 py-2 rounded font-bold shadow">Accéder au Seller Center</Link>
          <Link to="/seller-space" className="mt-2 text-sm underline">Créer un compte vendeur</Link>
        </div>
      </div>
    </section>
  );
}
