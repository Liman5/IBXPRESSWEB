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
      <div className="bg-white/80 rounded-2xl shadow p-4 mb-6 border border-orange-100">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="material-icons text-orange-400">person</span>
            <div>
              <div className="font-semibold">{user.fullName || 'Utilisateur'}</div>
              <div className="text-sm text-gray-500">{user.email}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setOpen(true)} className="px-4 py-2 bg-blue-600 text-white rounded-md shadow hover:bg-blue-700">Modifier</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSave} className="flex flex-col gap-5 bg-gradient-to-br from-orange-50 via-blue-50 to-pink-100 dark:from-gray-800 dark:via-gray-900 dark:to-gray-800 rounded-3xl shadow-xl p-6 mb-8 border border-orange-200 animate-fade-in">
      <div className="font-extrabold text-xl mb-2 text-orange-600 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="material-icons text-orange-400">person</span>
          {t('Personal Information')}
        </div>
        <div>
          <button onClick={handleCancel} className="px-3 py-1.5 bg-gray-100 text-gray-700 rounded-md hover:bg-gray-200">Annuler</button>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1">{t('Full Name')}</label>
          <input type="text" name="fullName" value={user.fullName} onChange={onChange} className="p-2 border-2 border-orange-200 rounded w-full focus:ring-2 focus:ring-orange-400 focus:outline-none" />
        </div>
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1">{t('Email')}</label>
          <input type="email" name="email" value={user.email} readOnly className="p-2 border-2 border-blue-200 rounded w-full bg-gray-100 dark:bg-gray-700 text-gray-400 cursor-not-allowed focus:ring-0 focus:outline-none" />
        </div>
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1">{t('Phone')}</label>
          <input type="tel" name="phone" value={user.phone} onChange={onChange} className="p-2 border-2 border-green-200 rounded w-full focus:ring-2 focus:ring-green-400 focus:outline-none" />
        </div>
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1">{t('Country')}</label>
          <input type="text" name="country" value={user.address?.country || ''} onChange={onChange} className="p-2 border-2 border-pink-200 rounded w-full focus:ring-2 focus:ring-pink-400 focus:outline-none" />
        </div>
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1">{t('City')}</label>
          <input type="text" name="city" value={user.address?.city || ''} onChange={onChange} className="p-2 border-2 border-purple-200 rounded w-full focus:ring-2 focus:ring-purple-400 focus:outline-none" />
        </div>
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1">{t('Zip Code')}</label>
          <input type="text" name="zip" value={user.address?.zip || ''} onChange={onChange} className="p-2 border-2 border-yellow-200 rounded w-full focus:ring-2 focus:ring-yellow-400 focus:outline-none" />
        </div>

      </div>
      <div className="flex gap-3 mt-4">
        <button type="submit" className="bg-gradient-to-r from-orange-500 to-pink-500 text-white font-bold py-2 rounded-full shadow-lg hover:from-orange-600 hover:to-pink-600 transition-all text-lg tracking-wide flex items-center justify-center gap-2">
          <span className="material-icons text-white">save</span>
          {t('Save')}
        </button>
        <button onClick={handleCancel} className="px-4 py-2 bg-gray-100 text-gray-700 rounded-full">Annuler</button>
      </div>
    </form>
  );
}
