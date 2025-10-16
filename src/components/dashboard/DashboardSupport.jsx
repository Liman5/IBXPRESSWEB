import React from "react";

export default function DashboardSupport() {
  return (
    <div className="space-y-8">
      <section className="bg-white rounded-xl shadow p-6 mb-4">
        <h2 className="text-lg font-bold text-orange-700 mb-4">Support & Tutoriels</h2>
        <ul className="list-disc pl-5 text-gray-700">
          <li>
            <span className="font-semibold">Guide pour ajouter un produit :</span> <br />
            <span>Accédez à l'onglet Produits, remplissez les champs requis et cliquez sur "Ajouter".</span>
          </li>
          <li>
            <span className="font-semibold">Comment gérer les commandes :</span> <br />
            <span>Consultez l'onglet Commandes, confirmez le traitement, ajoutez un suivi ou marquez comme livré.</span>
          </li>
          <li>
            <span className="font-semibold">Configurer paiement et livraison :</span> <br />
            <span>Rendez-vous dans les onglets Paiements et Livraison pour connecter Stripe, modifier vos infos bancaires et ajouter des options de livraison.</span>
          </li>
          <li>
            <span className="font-semibold">Besoin d'aide ?</span> <br />
            <span>Contactez le support IBXPRESS à <a href="mailto:support@ibxpress.com" className="text-blue-600 underline">support@ibxpress.com</a></span>
          </li>
        </ul>
      </section>
    </div>
  );
}
