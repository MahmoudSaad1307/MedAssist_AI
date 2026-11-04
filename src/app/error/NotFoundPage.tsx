import React from 'react';
import { Link } from 'react-router-dom';
import { FileQuestion, Home } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';

export const NotFoundPage: React.FC = () => {
  const { t } = useTranslation('common');

  return (
    <div className="flex flex-col items-center justify-center py-16 text-center space-y-4">
      <ScrollAnimation variant="zoom-in" delay={0}>
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-teal-500/10 text-teal-600 dark:text-teal-400 mx-auto">
          <FileQuestion className="h-8 w-8" />
        </div>
      </ScrollAnimation>

      <ScrollAnimation variant="fade-up" delay={150}>
        <div>
          <span className="text-xs font-mono font-bold tracking-wider text-teal-600 dark:text-teal-400">
            {t('notFound.badge', { defaultValue: '404 NOT FOUND' })}
          </span>
          <h1 className="mt-1 text-2xl font-extrabold text-[var(--text-primary)]">
            {t('notFound.title', { defaultValue: 'Page Does Not Exist' })}
          </h1>
          <p className="mt-2 text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
            {t('notFound.description', { defaultValue: 'The healthcare feature or route you requested could not be located in this application.' })}
          </p>
        </div>
      </ScrollAnimation>

      <ScrollAnimation variant="fade-up" delay={300}>
        <Link
          to="/"
          className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-teal-500 focus-ring"
        >
          <Home className="h-4 w-4 rtl:rotate-0" />
          <span>{t('notFound.returnHome', { defaultValue: 'Return to Hub' })}</span>
        </Link>
      </ScrollAnimation>
    </div>
  );
};

