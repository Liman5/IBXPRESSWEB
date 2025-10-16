import React from 'react';

export default function TermsOfUse() {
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
  <h1 className="text-3xl font-extrabold mb-6 text-orange-600 text-center drop-shadow">Conditions d’utilisation</h1>
      <div className="space-y-4 text-gray-800 text-lg">
        <p>L’utilisation de notre site implique l’acceptation de nos conditions générales d’utilisation.</p>
        <p>Vous vous engagez à fournir des informations exactes lors de votre inscription et à respecter les autres utilisateurs.</p>
        <p>Toute tentative de fraude, d’usurpation d’identité ou d’utilisation abusive du service entraînera la suspension du compte.</p>
        <p>Nous nous réservons le droit de modifier les présentes conditions à tout moment. Veuillez les lire attentivement avant toute utilisation.</p>
        <p>Pour toute question, contactez notre équipe support.</p>
      </div>
    </div>
  );
}
