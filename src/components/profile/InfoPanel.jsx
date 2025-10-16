

import React, { useState } from 'react';
import { Link } from 'react-router-dom';

const sections = [
  {
    title: 'À propos',
    content: (
      <>
        IBXPRESS est une plateforme de comparaison et d’achat de produits en ligne.<br />
        Notre mission est de vous aider à faire le meilleur choix en toute transparence, en vous fournissant des informations fiables, des avis d’utilisateurs et des comparatifs détaillés.<br />
        Nous nous engageons à offrir une expérience utilisateur simple, rapide et sécurisée.<br />
        Notre équipe travaille chaque jour pour améliorer le service et répondre à vos besoins.
      </>
    )
  },
  {
    title: 'Politique de confidentialité',
    content: (
      <>
        Nous respectons votre vie privée et la protection de vos données personnelles.<br />
        Toutes les données collectées sont utilisées uniquement pour améliorer votre expérience sur IBXPRESS et ne sont jamais revendues à des tiers.<br />
        Vous pouvez à tout moment accéder, modifier ou supprimer vos informations personnelles depuis votre profil.<br />
        Nous appliquons les normes de sécurité les plus strictes pour garantir la confidentialité de vos données.<br />
        Pour plus de détails, consultez <Link to="/PrivacyPolicy" className="text-blue-600 underline">notre politique complète sur la page dédiée</Link>.
      </>
    )
  },
  {
    title: 'Conditions d’utilisation',
    content: (
      <>
        L’utilisation de notre site implique l’acceptation de nos conditions générales d’utilisation.<br />
        Vous vous engagez à fournir des informations exactes lors de votre inscription et à respecter les autres utilisateurs.<br />
        Toute tentative de fraude, d’usurpation d’identité ou d’utilisation abusive du service entraînera la suspension du compte.<br />
        Nous nous réservons le droit de modifier les présentes conditions à tout moment. Veuillez les lire attentivement avant toute utilisation.<br />
        Consultez <Link to="/TermsOfUse" className="text-blue-600 underline">la page dédiée aux conditions d’utilisation</Link>.
      </>
    )
  },
  {
    title: 'Version',
    content: (
      <>
        Version 1.0.0 – Dernière mise à jour : 15 octobre 2025.<br />
        Des mises à jour régulières sont effectuées pour améliorer la sécurité, les fonctionnalités et l’expérience utilisateur.<br />
        Merci de consulter cette section pour rester informé des nouveautés.
      </>
    )
  },
  {
    title: 'Contact',
    content: (
      <>
        Pour toute question ou demande, contactez-nous uniquement par email :<br />
        <a href="mailto:support@ibxpress.com" className="text-blue-600 underline">support@ibxpress.com</a>
      </>
    )
  }
];

export default function InfoPanel() {
  const [openIdx, setOpenIdx] = useState(null);

  return (
    <div className="bg-gradient-to-br from-blue-50 via-orange-50 to-pink-100 dark:from-gray-800 dark:via-gray-900 dark:to-gray-800 rounded-3xl shadow-xl p-6 mb-8 border border-orange-200 animate-fade-in">
      <h2 className="text-2xl font-extrabold mb-6 text-center text-orange-600 tracking-wide drop-shadow">Informations & Règlements</h2>
      <ul className="divide-y divide-orange-200">
        {sections.map((section, idx) => (
          <li key={idx}>
            <button
              className="w-full text-left py-4 px-2 flex items-center gap-3 hover:bg-orange-100 dark:hover:bg-gray-700 transition rounded group"
              onClick={() => setOpenIdx(idx)}
            >
              <span className="material-icons text-orange-400">description</span>
              <span className="font-semibold text-lg text-blue-800 group-hover:underline">{section.title}</span>
              <span className="ml-auto material-icons text-gray-400 group-hover:text-orange-500">chevron_right</span>
            </button>
          </li>
        ))}
      </ul>

      {/* Pop-up plein écran pour lecture */}
      {openIdx !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 animate-fade-in">
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl max-w-lg w-full mx-4 p-8 relative animate-fade-in-up border-2 border-orange-400">
            <button
              className="absolute top-3 right-3 text-gray-400 hover:text-orange-500 text-3xl font-bold focus:outline-none"
              onClick={() => setOpenIdx(null)}
              aria-label="Fermer"
            >
              &times;
            </button>
            <h3 className="text-2xl font-bold mb-4 text-orange-600">{sections[openIdx].title}</h3>
            <div className="text-gray-800 dark:text-gray-200 whitespace-pre-line leading-relaxed text-lg">
              {sections[openIdx].content}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
