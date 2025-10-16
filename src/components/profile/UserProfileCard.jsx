import React from 'react';
import { useTranslation } from 'react-i18next';

export default function UserProfileCard({ user, preferences, onPhotoChange }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center gap-3 p-6 bg-gradient-to-br from-blue-50 via-orange-50 to-pink-100 dark:from-gray-800 dark:via-gray-900 dark:to-gray-800 rounded-3xl shadow-2xl mb-8 border-2 border-orange-200 relative overflow-hidden animate-fade-in">
      <div className="absolute -top-8 -left-8 w-32 h-32 bg-gradient-to-br from-orange-400 to-pink-400 opacity-20 rounded-full blur-2xl z-0" />
      <div className="absolute -bottom-8 -right-8 w-32 h-32 bg-gradient-to-br from-blue-400 to-green-400 opacity-20 rounded-full blur-2xl z-0" />
      <div className="relative z-10 flex flex-col items-center">
        <div className="relative group">
          <img
            src={user.photoURL || 'https://ui-avatars.com/api/?name=User&background=eee&color=888&rounded=true'}
            alt={t('Profile')}
            className="w-28 h-28 rounded-full object-cover border-4 border-orange-400 shadow-xl group-hover:scale-105 transition-transform duration-300"
          />
          <label className="absolute bottom-1 right-1 bg-gradient-to-br from-blue-600 to-orange-500 text-white rounded-full p-1.5 shadow-lg hover:scale-110 cursor-pointer transition-transform duration-200" title={t('Change photo')}>
            <input type="file" accept="image/*" className="hidden" onChange={onPhotoChange} />
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
          </label>
        </div>
        <div className="mt-2 text-2xl font-extrabold text-orange-600 drop-shadow-sm tracking-wide animate-fade-in">{user.fullName || <span className="italic text-gray-400">{t("Username")}</span>}</div>
        <div className="flex flex-col items-center gap-1 mt-1">
          <span className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-300 text-sm font-medium"><span className="material-icons text-base align-middle">mail</span>{user.email || <span className="italic text-gray-400">{t("Email")}</span>}</span>
          <span className="inline-flex items-center gap-1 text-green-700 dark:text-green-300 text-sm font-medium"><span className="material-icons text-base align-middle">phone</span>{user.phone || <span className="italic text-gray-400">{t("Phone")}</span>}</span>
          <span className="inline-flex items-center gap-1 text-pink-700 dark:text-pink-300 text-sm font-medium"><span className="material-icons text-base align-middle">location_on</span>{preferences?.country || user.address?.country}, {user.address?.city} {user.address?.zip}</span>
          {preferences?.currency && (
            <span className="inline-flex items-center gap-1 text-yellow-700 dark:text-yellow-300 text-sm font-medium">
              <span className="material-icons text-base align-middle">payments</span>
              {t('Currency')}: {preferences.currency}
            </span>
          )}
        </div>
        <div className="mt-3 text-xs text-gray-500 italic animate-fade-in">{t('Welcome to your IBXpress personal space!')}</div>
      </div>
    </div>
  );
}
