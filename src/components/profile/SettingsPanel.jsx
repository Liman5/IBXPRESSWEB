import React from 'react';
import { useTranslation } from 'react-i18next';
import { COUNTRIES } from '../../data/countries';
import { CURRENCIES } from '../../data/currencies';
import Select from 'react-select';
import * as FlagIcons from 'country-flag-icons/react/3x2';

export default function SettingsPanel({ preferences, onPrefChange }) {
  const { t } = useTranslation();

  const ToggleSwitch = ({ checked, onChange }) => (
    <button
      type="button"
      onClick={onChange}
      aria-pressed={checked}
      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
        checked ? 'bg-blue-600' : 'bg-gray-300'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="px-6 py-4 bg-gradient-to-r from-purple-500 to-purple-600">
        <h3 className="text-lg font-bold text-white flex items-center gap-2">
          <span className="material-icons">settings</span>
          {t('User Preferences')}
        </h3>
      </div>

      <div className="p-6 space-y-6">
        {/* Currency */}
        <div>
          <label htmlFor="currency" className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-2">
            <span className="material-icons text-base text-yellow-600">payments</span>
            {t('Currency')}
          </label>
          <select
            id="currency"
            value={preferences.currency || ''}
            onChange={e => onPrefChange('currency', e.target.value)}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-yellow-500"
          >
            <option value="">{t('Select your currency')}</option>
            {CURRENCIES.map(cur => (
              <option key={cur.code} value={cur.code}>{cur.code} - {cur.name}</option>
            ))}
          </select>
        </div>

        {/* Country */}
        <div>
          <label htmlFor="country" className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-2">
            <span className="material-icons text-base text-blue-600">public</span>
            {t('Country')}
          </label>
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
            })) || null}
            onChange={option => onPrefChange('country', option ? option.value : '')}
            placeholder={t('Select your country')}
            isClearable
            formatOptionLabel={option => {
              const Flag = FlagIcons[option.code?.toUpperCase()] || null;
              return (
                <div className="flex items-center gap-2">
                  {Flag && <Flag title={option.label} style={{ width: 22, height: 16, borderRadius: 2 }} />}
                  <span>{option.label}</span>
                </div>
              );
            }}
          />
        </div>

        {/* Language */}
        <div>
          <label htmlFor="lang" className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-2">
            <span className="material-icons text-base text-green-600">language</span>
            {t('Site Language')}
          </label>
          <select 
            id="lang" 
            value={preferences.lang} 
            onChange={e => onPrefChange('lang', e.target.value)}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
          >
            <option value="fr">Français</option>
            <option value="en">English</option>
          </select>
        </div>

        <div className="border-t border-gray-200 pt-6 space-y-4">
          {/* Dark Mode */}
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
              <span className="material-icons text-base text-indigo-600">dark_mode</span>
              {t('Dark Mode')}
            </label>
            <ToggleSwitch 
              checked={preferences.darkMode}
              onChange={() => onPrefChange('darkMode', !preferences.darkMode)}
            />
          </div>

          {/* Notifications */}
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
              <span className="material-icons text-base text-red-600">notifications_active</span>
              {t('Notifications')}
            </label>
            <ToggleSwitch 
              checked={preferences.notifications}
              onChange={() => onPrefChange('notifications', !preferences.notifications)}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
