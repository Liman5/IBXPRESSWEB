
import React from 'react';
import { useTranslation } from 'react-i18next';

function SecurityPanel({ onChangePassword, onLogout }) {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language;
  
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="px-6 py-4 bg-gradient-to-r from-red-500 to-red-600">
        <h3 className="text-lg font-bold text-white flex items-center gap-2">
          <span className="material-icons">security</span>
          {t('Security')}
        </h3>
      </div>

      <div className="p-6 space-y-3">
        <button
          onClick={onChangePassword}
          className="w-full flex items-center justify-center gap-2 bg-yellow-50 hover:bg-yellow-100 border-2 border-yellow-200 text-yellow-700 font-semibold px-6 py-3 rounded-lg transition"
        >
          <span className="material-icons">lock_reset</span>
          {t('Change password')}
        </button>
        
        <button
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 bg-red-50 hover:bg-red-100 border-2 border-red-200 text-red-700 font-semibold px-6 py-3 rounded-lg transition"
        >
          <span className="material-icons">logout</span>
          {t('Logout')}
        </button>
      </div>    </div>
  );
}

export default SecurityPanel;