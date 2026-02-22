import React from 'react';
import { useTranslation } from 'react-i18next';

export default function UserProfileCard({ user, preferences, onPhotoChange }) {
  const { t } = useTranslation();
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="px-6 py-8 bg-gradient-to-r from-blue-500 to-blue-600 flex flex-col items-center">
        <div className="relative group mb-4">
          <img
            src={user.photoURL || 'https://ui-avatars.com/api/?name=User&background=f3f4f6&color=6b7280&rounded=true'}
            alt={t('Profile')}
            className="w-32 h-32 rounded-full object-cover border-4 border-white shadow-lg group-hover:scale-105 transition-transform duration-200"
          />
          <label className="absolute bottom-2 right-2 bg-orange-500 hover:bg-orange-600 text-white rounded-full p-2 shadow-lg cursor-pointer transition-transform hover:scale-110" title={t('Change photo')}>
            <input type="file" accept="image/*" className="hidden" onChange={onPhotoChange} />
            <span className="material-icons text-base">camera_alt</span>
          </label>
        </div>
        <h2 className="text-2xl font-bold text-white text-center">{user.fullName || 'Utilisateur'}</h2>
        <p className="text-blue-100 text-sm mt-1">{t('Welcome to your IBXpress personal space!')}</p>
      </div>

      <div className="p-6 space-y-4">
        <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
          <span className="material-icons text-blue-600">mail</span>
          <div>
            <p className="text-xs text-gray-600">{t('Email')}</p>
            <p className="font-semibold text-gray-900">{user.email || 'Non défini'}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
          <span className="material-icons text-green-600">phone</span>
          <div>
            <p className="text-xs text-gray-600">{t('Phone')}</p>
            <p className="font-semibold text-gray-900">{user.phone || 'Non défini'}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
          <span className="material-icons text-pink-600">location_on</span>
          <div>
            <p className="text-xs text-gray-600">Adresse</p>
            <p className="font-semibold text-gray-900">
              {user.address?.country}, {user.address?.city} {user.address?.zip}
            </p>
          </div>
        </div>

        {preferences?.currency && (
          <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
            <span className="material-icons text-yellow-600">payments</span>
            <div>
              <p className="text-xs text-gray-600">{t('Currency')}</p>
              <p className="font-semibold text-gray-900">{preferences.currency}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
