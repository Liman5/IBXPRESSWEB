import React, { useState } from "react";

const SellerIdentityForm = ({ onSubmit }) => {
  const [fullName, setFullName] = useState("");
  const [idType, setIdType] = useState("");
  const [idNumber, setIdNumber] = useState("");
  const [idPhoto, setIdPhoto] = useState(null);
  const [error, setError] = useState("");

  const handlePhotoChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      setIdPhoto(e.target.files[0]);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!fullName || !idType || !idNumber || !idPhoto) {
      setError("Veuillez remplir tous les champs et ajouter une photo de la pièce d'identité.");
      return;
    }
    setError("");
    // Envoi des données au parent (mock, backend plus tard)
    onSubmit({ fullName, idType, idNumber, idPhoto });
  };

  return (
    <form className="bg-white rounded-xl shadow px-6 py-6 border border-orange-200 w-full max-w-md flex flex-col gap-4" onSubmit={handleSubmit}>
      <h2 className="text-xl font-bold text-orange-600 mb-2">Vérification d'identité vendeur</h2>
      <div className="flex flex-col gap-2">
        <label className="font-semibold text-gray-700">Nom complet</label>
        <input type="text" className="border rounded px-3 py-2" value={fullName} onChange={e => setFullName(e.target.value)} required />
      </div>
      <div className="flex flex-col gap-2">
        <label className="font-semibold text-gray-700">Type de pièce d'identité</label>
        <select className="border rounded px-3 py-2" value={idType} onChange={e => setIdType(e.target.value)} required>
          <option value="">Sélectionner</option>
          <option value="CNI">Carte Nationale d'Identité</option>
          <option value="Passeport">Passeport</option>
          <option value="Permis">Permis de conduire</option>
        </select>
      </div>
      <div className="flex flex-col gap-2">
        <label className="font-semibold text-gray-700">Numéro de la pièce</label>
        <input type="text" className="border rounded px-3 py-2" value={idNumber} onChange={e => setIdNumber(e.target.value)} required />
      </div>
      <div className="flex flex-col gap-2">
        <label className="font-semibold text-gray-700">Photo de la pièce d'identité</label>
        <input type="file" accept="image/*" onChange={handlePhotoChange} required />
        {idPhoto && <span className="text-green-600 text-sm">Photo ajoutée : {idPhoto.name}</span>}
      </div>
      {error && <div className="text-red-500 text-sm mb-2">{error}</div>}
      <button type="submit" className="bg-orange-500 text-white font-bold py-2 px-6 rounded-full shadow-lg transition-all text-lg tracking-wide">Valider et continuer</button>
    </form>
  );
};

export default SellerIdentityForm;
