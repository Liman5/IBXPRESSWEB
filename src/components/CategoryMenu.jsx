import { useTranslation } from 'react-i18next';

export default function CategoryMenu({ categories, selected, onSelect }) {
  const { t } = useTranslation();
  
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 md:p-6 mb-6">
      <h3 className="font-bold text-gray-900 mb-4 flex items-center gap-2">
        <span className="material-icons text-blue-600">filter_list</span>
        Catégories
      </h3>
      <div className="flex flex-wrap gap-2">
        {categories.map((cat) => (
          <button
            key={cat}
            onClick={() => onSelect(cat)}
            className={`px-4 py-2 rounded-lg font-semibold transition transform hover:scale-105 ${
              selected === cat
                ? 'bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-md'
                : 'bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-200'
            }`}
          >
            {t(cat) !== cat ? t(cat) : cat}
          </button>
        ))}
      </div>
    </div>
  );
}
