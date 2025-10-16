import React from 'react';

export default function PrivacyPolicy() {
  const handleBack = () => {
    window.history.back();
  };
  return (
    <div className="max-w-3xl mx-auto p-8 bg-white rounded-2xl shadow-lg mt-10">
      <button
        onClick={handleBack}
        className="mb-4 px-4 py-2 bg-orange-100 hover:bg-orange-200 text-orange-700 font-semibold rounded shadow transition"
      >
        ← Retour
      </button>
      <h1 className="text-3xl font-extrabold mb-6 text-orange-600 text-center drop-shadow">Politique de confidentialité</h1>
      <div className="space-y-4 text-gray-800 text-lg">
        <p>Nous respectons votre vie privée et la protection de vos données personnelles.</p>
        <p>Toutes les données collectées sont utilisées uniquement pour améliorer votre expérience sur IBXPRESS et ne sont jamais revendues à des tiers.</p>
        <p>Vous pouvez à tout moment accéder, modifier ou supprimer vos informations personnelles depuis votre profil.</p>
        <p>Nous appliquons les normes de sécurité les plus strictes pour garantir la confidentialité de vos données.</p>
        <p>Pour plus de détails, contactez notre équipe ou consultez cette page régulièrement pour les mises à jour.</p>
      </div>
    </div>
  );
}
