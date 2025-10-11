import { useTranslation } from 'react-i18next';

export default function CategoryMenu({ categories, selected, onSelect }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap gap-2 justify-center my-4">
      {categories.map((cat) => (
        <button
          key={cat}
          className={`px-3 py-1 rounded-full border ${selected === cat ? 'bg-blue-600 text-white' : 'bg-white text-gray-700'}`}
          onClick={() => onSelect(cat)}
        >
          {t(cat) !== cat ? t(cat) : cat}
        </button>
      ))}
    </div>
  );
}
