
import React from 'react';
import { useTranslation } from 'react-i18next';

function SecurityPanel({ onChangePassword, onLogout }) {
  const { t, i18n } = useTranslation();
  // Force re-render on language change
  const currentLang = i18n.language;
  return (
    <div className="bg-gradient-to-br from-yellow-50 via-red-50 to-orange-100 dark:from-gray-800 dark:via-gray-900 dark:to-gray-800 rounded-3xl shadow-xl p-6 mb-8 border border-orange-200 animate-fade-in">
      <div className="font-extrabold text-xl mb-4 text-red-600 flex items-center gap-2">
        <span className="material-icons text-yellow-500">security</span>
        {t('Security')}
      </div>
      <button
        onClick={onChangePassword}
        className="bg-gradient-to-r from-yellow-400 to-orange-400 text-white font-bold px-4 py-2 rounded-full shadow-lg hover:from-yellow-500 hover:to-orange-500 mb-3 w-full flex items-center justify-center gap-2 transition-all text-lg"
      >
        <span className="material-icons text-white">lock_reset</span>
        {t('Change password')}
      </button>
      <button
        onClick={onLogout}
        className="bg-gradient-to-r from-red-500 to-pink-500 text-white font-bold px-4 py-2 rounded-full shadow-lg hover:from-red-600 hover:to-pink-600 w-full flex items-center justify-center gap-2 transition-all text-lg"
      >
        <span className="material-icons text-white">logout</span>
        {t('Logout')}
      </button>
    </div>
  );
}

export default SecurityPanel;
