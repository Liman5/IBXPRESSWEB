import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import SellerIdentityForm from "../components/SellerIdentityForm";

const SellerSpace = () => {
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [step, setStep] = useState(0); // 0: conditions, 1: identité, 2: confirmation
  const [identityData, setIdentityData] = useState(null);
  const navigate = useNavigate();

  React.useEffect(() => {
    if (step === 2 && identityData) {
      const timer = setTimeout(() => {
        navigate(`/seller-dashboard`);
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [step, identityData, navigate]);

  if (step === 2) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-6">
        <h2 className="text-2xl font-bold text-orange-600 mb-4">Félicitations !</h2>
        <p className="text-lg text-gray-700 mb-2">Votre demande de création de boutique a été envoyée.</p>
        <p className="text-gray-500 mb-2">Vous pouvez maintenant paramétrer et personnaliser votre boutique.<br/>L'aperçu public sera disponible après vérification de vos documents d'identité.</p>
        <button className="mt-6 text-blue-600 underline" onClick={() => navigate('/seller-dashboard')}>Accéder au dashboard vendeur</button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] p-6">
      <span className="material-icons text-5xl text-black mb-4">storefront</span>
      <h1 className="text-2xl font-bold text-orange-600 mb-2">Bienvenue dans l'espace vendeur IBXPRESS</h1>
      <p className="text-gray-700 mb-4 text-center">Postulez pour créer votre boutique et vendre vos produits sur la plateforme.</p>
      {step === 0 && (
        <div className="bg-white rounded-xl shadow px-6 py-4 border border-orange-200 w-full max-w-md flex flex-col items-center">
          <div className="text-gray-700 mb-2 text-center">Pour créer votre boutique, vous devez accepter nos <Link to="/TermsOfUse" className="text-blue-600 underline">conditions d'utilisation</Link> et notre <Link to="/PrivacyPolicy" className="text-blue-600 underline">politique de confidentialité</Link>.</div>
          <label className="flex items-center gap-2 mb-4">
            <input type="checkbox" checked={acceptTerms} onChange={e => setAcceptTerms(e.target.checked)} className="form-checkbox h-5 w-5 text-orange-500" />
            <span className="text-gray-700">J'accepte les conditions et la politique</span>
          </label>
          <button
            className={`bg-orange-500 text-white font-bold py-2 px-6 rounded-full shadow-lg transition-all text-lg tracking-wide ${acceptTerms ? '' : 'opacity-50 cursor-not-allowed'}`}
            disabled={!acceptTerms}
            onClick={() => setStep(1)}
          >
            Continuer
          </button>
        </div>
      )}
      {step === 1 && (
        <SellerIdentityForm onSubmit={data => { setIdentityData(data); setStep(2); }} />
      )}
    </div>
  );
};

export default SellerSpace;
