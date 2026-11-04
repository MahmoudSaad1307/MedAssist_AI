import React from 'react';
import { useTranslation } from 'react-i18next';

export const SkipToContent: React.FC = () => {
  const { t } = useTranslation('common');

  return (
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-50 focus:rounded-md focus:bg-teal-600 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-teal-400 focus:ring-offset-2"
    >
      {t('a11y.skipToContent')}
    </a>
  );
};

