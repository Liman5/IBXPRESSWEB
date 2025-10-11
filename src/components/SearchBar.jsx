import React from "react";
import { useTranslation } from 'react-i18next';

export default function SearchBar({ value, onChange, onSearch }) {
  const { t } = useTranslation();
  return (
    <form
      className="flex w-full max-w-md mx-auto my-2 rounded overflow-hidden shadow-md border border-orange-200 bg-white focus-within:ring-2 focus-within:ring-orange-400"
      onSubmit={e => {e.preventDefault(); onSearch();}}
    >
            <input
                type="text"
                value={value}
                onChange={e => onChange(e.target.value)}
                placeholder={t('searchBar.placeholder')}
                className="flex-1 p-2 text-sm outline-none bg-white"
            />
            <button
                type="submit"
                className="bg-gradient-to-r from-orange-500 to-yellow-400 text-white px-3 py-1 text-sm font-semibold hover:from-orange-600 hover:to-yellow-500 transition"
                aria-label={t('searchBar.ariaLabel')}
            >
                <span className="material-icons align-middle text-base">search</span>
            </button>
    </form>
  );
}
