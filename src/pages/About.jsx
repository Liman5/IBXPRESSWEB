import { useTranslation } from 'react-i18next';

export default function About() {
  const { t } = useTranslation();
  return (
    <div className="p-8 text-center">
      <h2 className="text-xl font-semibold mb-4">{t('About')}</h2>
      <p>{t('This project was generated with Vite, React and Tailwind CSS.')}</p>
    </div>
  );
}
