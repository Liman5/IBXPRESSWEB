import React from 'react';
import { useTranslation } from 'react-i18next';

export default function SettingsPanel({ preferences, onPrefChange }) {
  const { t } = useTranslation();

  return (
    <div className="bg-gradient-to-br from-blue-50 via-orange-50 to-pink-100 dark:from-gray-800 dark:via-gray-900 dark:to-gray-800 rounded-3xl shadow-xl p-6 mb-8 border border-orange-200 animate-fade-in">
      <div className="font-extrabold text-xl mb-4 text-blue-600 flex items-center gap-2">
        <span className="material-icons text-blue-400">settings</span>
        {t('User Preferences')}
      </div>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <span className="material-icons text-gray-500">dark_mode</span>
          <label htmlFor="darkMode" className="font-medium">{t('Dark Mode')}</label>
          <button
            type="button"
            aria-pressed={preferences.darkMode}
            onClick={() => onPrefChange('darkMode', !preferences.darkMode)}
            className={`ml-2 w-12 h-6 flex items-center rounded-full p-1 transition-colors duration-300 ${preferences.darkMode ? 'bg-orange-500' : 'bg-gray-300'}`}
          >
            <span className={`bg-white w-5 h-5 rounded-full shadow transform transition-transform duration-300 ${preferences.darkMode ? 'translate-x-6' : ''}`}></span>
          </button>
        </div>
        <div className="flex items-center gap-3">
          <span className="material-icons text-gray-500">language</span>
          <label htmlFor="lang" className="font-medium">{t('Site Language')}</label>
          <select id="lang" value={preferences.lang} onChange={e => onPrefChange('lang', e.target.value)} className="p-1 border-2 border-blue-200 rounded focus:ring-2 focus:ring-blue-400 focus:outline-none">
            <option value="fr">Français</option>
            <option value="en">English</option>
          </select>
        </div>
        <div className="flex items-center gap-3">
          <span className="material-icons text-gray-500">notifications_active</span>
          <label htmlFor="notif" className="font-medium">{t('Notifications')}</label>
          <button
            type="button"
            aria-pressed={preferences.notifications}
            onClick={() => onPrefChange('notifications', !preferences.notifications)}
            className={`ml-2 w-12 h-6 flex items-center rounded-full p-1 transition-colors duration-300 ${preferences.notifications ? 'bg-green-500' : 'bg-gray-300'}`}
          >
            <span className={`bg-white w-5 h-5 rounded-full shadow transform transition-transform duration-300 ${preferences.notifications ? 'translate-x-6' : ''}`}></span>
          </button>
        </div>
      </div>
    </div>
  );
}
