import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Home } from 'lucide-react';
import { featureRegistry } from '@/features/_registry';
import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/utils/cn';

interface BreadcrumbsProps {
  className?: string;
}

export const Breadcrumbs: React.FC<BreadcrumbsProps> = ({ className }) => {
  const location = useLocation();
  const { t } = useTranslation('common');

  const pathnames = location.pathname.split('/').filter(Boolean);

  if (pathnames.length === 0) {
    return null; // On home page, no breadcrumb needed
  }

  const items = pathnames.map((segment, index) => {
    const routeTo = `/${pathnames.slice(0, index + 1).join('/')}`;
    const isLast = index === pathnames.length - 1;

    // Check if this segment corresponds to a known feature
    const matchedFeature = featureRegistry.find((f) => f.id === segment);
    let label = segment.charAt(0).toUpperCase() + segment.slice(1);

    if (matchedFeature) {
      label = t(matchedFeature.titleKey, { defaultValue: segment });
    } else if (segment === 'book') {
      label = t('nav.bookAppointment', { defaultValue: 'Book Appointment' });
    } else if (segment === 'preferences') {
      label = t('nav.preferences', { defaultValue: 'Preferences' });
    } else if (segment === 'doctor') {
      label = t('nav.doctorDashboard', { defaultValue: 'Doctor Dashboard' });
    } else if (segment === 'documents') {
      label = t('nav.documentsAdmin', { defaultValue: 'Documents Ingestion' });
    } else if (segment === 'generate') {
      label = t('nav.generateContent', { defaultValue: 'Generate Content' });
    } else if (segment === 'review') {
      label = t('nav.reviewQueue', { defaultValue: 'Review Queue' });
    } else if (segment === 'dev' && pathnames[index + 1] === 'components') {
      label = 'Developer';
    } else if (segment === 'components') {
      label = t('nav.devComponents', { defaultValue: 'Component Lab' });
    }

    return { routeTo, label, isLast };
  });

  return (
    <nav aria-label="Breadcrumb" className={cn('flex items-center text-xs text-[var(--text-muted)] mb-4', className)}>
      <ol className="flex items-center gap-1.5 flex-wrap">
        <li>
          <Link
            to="/"
            className="flex items-center gap-1 text-[var(--text-secondary)] hover:text-teal-600 dark:hover:text-teal-400 focus-ring rounded p-0.5 transition"
          >
            <Home className="h-3.5 w-3.5" />
            <span>{t('nav.home')}</span>
          </Link>
        </li>

        {items.map((item) => (
          <li key={item.routeTo} className="flex items-center gap-1.5">
            <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180 text-[var(--border-strong)] shrink-0" />
            {item.isLast ? (
              <span className="font-semibold text-[var(--text-primary)]" aria-current="page">
                {item.label}
              </span>
            ) : (
              <Link
                to={item.routeTo}
                className="text-[var(--text-secondary)] hover:text-teal-600 dark:hover:text-teal-400 focus-ring rounded p-0.5 transition"
              >
                {item.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
};

