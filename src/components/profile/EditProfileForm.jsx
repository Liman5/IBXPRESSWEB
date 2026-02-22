import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

export default function EditProfileForm({ user, onChange, onSave }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const handleCancel = (e) => {
    e?.preventDefault();
    setOpen(false);
  };

  // Aperçu compact quand le formulaire est fermé
  if (!open) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="material-icons text-blue-600 text-2xl">person_outline</span>
            <div>
              <div className="font-semibold text-gray-900">{user.fullName || 'Utilisateur'}</div>
              <div className="text-sm text-gray-600">{user.email}</div>
            </div>
          </div>
          <button 
            onClick={() => setOpen(true)}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2 rounded-lg transition"
          >
            <span className="material-icons text-base">edit</span>
            <span className="hidden sm:inline">Modifier</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSave} className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="px-6 py-4 bg-gradient-to-r from-blue-500 to-blue-600">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-white flex items-center gap-2">
            <span className="material-icons">edit</span>
            {t('Personal Information')}
          </h3>
          <button 
            onClick={handleCancel}
            type="button"
            className="text-white hover:bg-white/20 p-1 rounded transition"
          >
            <span className="material-icons">close</span>
          </button>
        </div>
      </div>

      <div className="p-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">{t('Full Name')}</label>
            <input 
              type="text" 
              name="fullName" 
              value={user.fullName} 
              onChange={onChange}
              placeholder="Votre nom complet"
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">{t('Email')}</label>
            <input 
              type="email" 
              name="email" 
              value={user.email}
              readOnly
              className="w-full px-4 py-2 border border-gray-300 rounded-lg bg-gray-100 text-gray-600 cursor-not-allowed"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">{t('Phone')}</label>
            <input 
              type="tel" 
              name="phone" 
              value={user.phone}
              onChange={onChange}
              placeholder="+33 6 12 34 56 78"
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">{t('Country')}</label>
            <input 
              type="text" 
              name="country" 
              value={user.address?.country || ''}
              onChange={onChange}
              placeholder="France"
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">{t('City')}</label>
            <input 
              type="text" 
              name="city" 
              value={user.address?.city || ''}
              onChange={onChange}
              placeholder="Paris"
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">{t('Zip Code')}</label>
            <input 
              type="text" 
              name="zip" 
              value={user.address?.zip || ''}
              onChange={onChange}
              placeholder="75000"
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-yellow-500"
            />
          </div>
        </div>

        <div className="flex gap-3 justify-end pt-4 border-t border-gray-200">
          <button 
            onClick={handleCancel}
            type="button"
            className="px-6 py-2 bg-gray-200 hover:bg-gray-300 text-gray-900 font-semibold rounded-lg transition"
          >
            Annuler
          </button>
          <button 
            type="submit"
            className="flex items-center gap-2 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white font-semibold px-6 py-2 rounded-lg transition"
          >
            <span className="material-icons text-base">save</span>
            {t('Save')}
          </button>
        </div>
      </div>
    </form>
  );
}
