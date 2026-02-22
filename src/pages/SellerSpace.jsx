// src/pages/SellerSpace.jsx
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import SellerIdentityForm from '../components/SellerIdentityForm';

const SellerSpace = () => {
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [step, setStep] = useState(0); // 0: conditions, 1: identité, 2: confirmation
  const [identityData, setIdentityData] = useState(null);
  const navigate = useNavigate();

  React.useEffect(() => {
    if (step === 2 && identityData) {
      const timer = setTimeout(() => {
        navigate('/seller-dashboard');
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [step, identityData, navigate]);

  const steps = [
    { number: 1, title: 'Accepter les conditions', icon: 'description' },
    { number: 2, title: 'Informations personnelles', icon: 'person' },
    { number: 3, title: 'Confirmation', icon: 'check_circle' },
  ];

  if (step === 2) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100">
        <Navbar showSearchBar={false} />
        
        <div className="max-w-3xl mx-auto px-4 py-16">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-lg p-12 text-center">
            <div className="flex justify-center mb-6">
              <div className="bg-green-100 rounded-full p-6">
                <span className="material-icons text-6xl text-green-600">check_circle</span>
              </div>
            </div>
            
            <h2 className="text-4xl font-bold text-gray-900 mb-4">Félicitations!</h2>
            <p className="text-xl text-gray-700 mb-3">Votre demande de création de boutique a été envoyée avec succès.</p>
            <p className="text-gray-600 mb-8">Vous pouvez maintenant paramétrer et personnaliser votre boutique.<br/>L'aperçu public sera disponible après vérification de vos documents d'identité.</p>
            
            <button 
              onClick={() => navigate('/seller-dashboard')}
              className="inline-flex items-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-bold px-8 py-4 rounded-lg transition text-lg"
            >
              <span className="material-icons">dashboard</span>
              Accéder au dashboard vendeur
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100">
      <Navbar showSearchBar={false} />
      
      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="text-center mb-12">
          <div className="flex justify-center mb-4">
            <div className="bg-orange-100 rounded-full p-4">
              <span className="material-icons text-5xl text-orange-600">storefront</span>
            </div>
          </div>
          <h1 className="text-4xl font-bold text-gray-900 mb-2">Bienvenue dans l'espace vendeur</h1>
          <p className="text-gray-600 text-lg">Postulez pour créer votre boutique et vendre vos produits sur IBXPRESS</p>
        </div>

        {/* Progress Indicator */}
        <div className="mb-8 md:mb-12">
          <div className="flex justify-between items-center gap-1 md:gap-2">
            {steps.map((s, idx) => (
              <React.Fragment key={idx}>
                {/* Étape */}
                <div className="flex flex-col items-center flex-shrink-0">
                  <div className={`flex items-center justify-center w-12 h-12 md:w-16 md:h-16 rounded-full font-bold text-sm md:text-lg mb-2 md:mb-3 transition-all ring-4 ${
                    step === idx 
                      ? 'bg-orange-500 text-white scale-110 ring-orange-200' 
                      : step > idx 
                        ? 'bg-green-500 text-white ring-green-200'
                        : 'bg-gray-300 text-gray-500 ring-gray-200'
                  }`}>
                    {step > idx ? (
                      <span className="material-icons text-sm md:text-base">check</span>
                    ) : (
                      <span>{s.number}</span>
                    )}
                  </div>
                  <p className={`text-xs md:text-sm font-semibold text-center px-1 md:px-2 leading-tight ${step >= idx ? 'text-gray-900' : 'text-gray-500'}`}>
                    {s.title}
                  </p>
                </div>

                {/* Trait de connexion */}
                {idx < steps.length - 1 && (
                  <div className="flex items-center flex-grow h-1 mx-0.5 md:mx-2" style={{
                    backgroundColor: step > idx ? '#22c55e' : '#d1d5db',
                    transition: 'background-color 0.3s ease',
                    minHeight: '4px'
                  }}></div>
                )}
              </React.Fragment>
            ))}
          </div>
        </div>

        {/* Step Content */}
        {step === 0 && (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-lg p-8 md:p-12">
            <div className="flex items-center gap-3 mb-6">
              <span className="material-icons text-orange-600">description</span>
              <h2 className="text-2xl font-bold text-gray-900">Conditions et politiques</h2>
            </div>
            
            <div className="bg-blue-50 border-l-4 border-blue-500 p-4 rounded mb-8">
              <p className="text-blue-900">
                Pour créer votre boutique IBXPRESS, vous devez accepter nos conditions d'utilisation et notre politique de confidentialité.
              </p>
            </div>

            <div className="space-y-4 mb-8">
              <div className="flex items-start gap-3">
                <span className="material-icons text-orange-600 mt-1">verified</span>
                <div>
                  <p className="font-semibold text-gray-900">Accès à la plateforme</p>
                  <p className="text-gray-600 text-sm">Créez et gérez votre boutique en ligne facilement</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="material-icons text-orange-600 mt-1">people</span>
                <div>
                  <p className="font-semibold text-gray-900">Audience mondiale</p>
                  <p className="text-gray-600 text-sm">Vendez à des milliers de clients sur IBXPRESS</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="material-icons text-orange-600 mt-1">security</span>
                <div>
                  <p className="font-semibold text-gray-900">Sécurité garantie</p>
                  <p className="text-gray-600 text-sm">Vos données sont protégées avec les meilleurs standards</p>
                </div>
              </div>
            </div>

            <div className="border-t pt-6">
              <label className="flex items-start gap-3 p-4 bg-gray-50 rounded-lg hover:bg-gray-100 transition cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={acceptTerms} 
                  onChange={(e) => setAcceptTerms(e.target.checked)} 
                  className="w-6 h-6 text-orange-500 rounded mt-1 cursor-pointer"
                />
                <span className="text-gray-700">
                  J'accepte les <Link to="/TermsOfUse" className="text-blue-600 hover:underline font-semibold">conditions d'utilisation</Link> et la <Link to="/PrivacyPolicy" className="text-blue-600 hover:underline font-semibold">politique de confidentialité</Link>
                </span>
              </label>
            </div>

            <button
              className={`w-full mt-8 flex items-center justify-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-bold py-4 px-6 rounded-lg shadow-lg transition text-lg ${
                acceptTerms ? '' : 'opacity-50 cursor-not-allowed'
              }`}
              disabled={!acceptTerms}
              onClick={() => setStep(1)}
            >
              <span>Continuer vers l'étape 2</span>
              <span className="material-icons">arrow_forward</span>
            </button>
          </div>
        )}

        {step === 1 && (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-lg p-8 md:p-12">
            <div className="flex items-center gap-3 mb-6">
              <span className="material-icons text-orange-600">person</span>
              <h2 className="text-2xl font-bold text-gray-900">Vos informations personnelles</h2>
            </div>
            
            <SellerIdentityForm 
              onSubmit={(data) => { 
                setIdentityData(data); 
                setStep(2); 
              }} 
            />

            <button
              onClick={() => setStep(0)}
              className="w-full mt-6 text-gray-600 hover:text-gray-900 font-semibold py-2 rounded-lg hover:bg-gray-100 transition flex items-center justify-center gap-2"
            >
              <span className="material-icons">arrow_back</span>
              Retour à l'étape précédente
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default SellerSpace;
