
import React from 'react';
import { useTranslation } from 'react-i18next';
import { COUNTRIES } from '../../data/countries';
import { CURRENCIES } from '../../data/currencies';
import Select from 'react-select';
import * as FlagIcons from 'country-flag-icons/react/3x2';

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
          <span className="material-icons text-gray-500">payments</span>
          <label htmlFor="currency" className="font-medium">{t('Currency')}</label>
          <select
            id="currency"
            value={preferences.currency || ''}
            onChange={e => onPrefChange('currency', e.target.value)}
            className="p-1 border-2 border-yellow-200 rounded focus:ring-2 focus:ring-yellow-400 focus:outline-none"
          >
            <option value="">{t('Select your currency')}</option>
            {CURRENCIES.map(cur => (
              <option key={cur.code} value={cur.code}>{cur.name} ({cur.symbol})</option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-3">
          <span className="material-icons text-gray-500">public</span>
          <label htmlFor="country" className="font-medium">{t('Country')}</label>
          <div className="flex-1 min-w-0">
            <Select
              inputId="country"
              classNamePrefix="react-select"
              options={COUNTRIES.map(c => ({
                value: c.name,
                label: c.name,
                code: c.code
              }))}
              value={COUNTRIES.filter(c => c.name === preferences.country).map(c => ({
                value: c.name,
                label: c.name,
                code: c.code
              }))}
              onChange={option => onPrefChange('country', option ? option.value : '')}
              placeholder={t('Select your country')}
              isClearable
              formatOptionLabel={option => {
                const Flag = FlagIcons[option.code?.toUpperCase()] || null;
                return (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {Flag && <Flag title={option.label} style={{ width: 22, height: 16, borderRadius: 2, boxShadow: '0 0 2px #aaa' }} />}
                    <span>{option.label}</span>
                  </div>
                );
              }}
              styles={{
                control: base => ({ ...base, minHeight: '38px', borderColor: '#f472b6' }),
                option: base => ({ ...base, fontSize: '1rem' })
              }}
            />
          </div>
        </div>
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
