import { useTranslation } from 'react-i18next';

export default function Contact() {
  const { t } = useTranslation();
  return (
    <div className="p-8 text-center">
      <h2 className="text-xl font-semibold mb-4">{t('Contact')}</h2>
      <p>{t('For any questions, contact us at contact@example.com.')}</p>
    </div>
  );
}
