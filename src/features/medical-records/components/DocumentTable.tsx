import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { MedicalDocument } from '../models/medical-records';
import { DocumentCategoryBadge } from './DocumentCategoryBadge';
import { DocumentStatusBadge } from './DocumentStatusBadge';

interface DocumentTableProps {
  documents: MedicalDocument[];
}

function formatFileSize(bytes: number, language: string): string {
  const unit: 'byte' | 'kilobyte' | 'megabyte' = bytes < 1024 ? 'byte' : bytes < 1024 * 1024 ? 'kilobyte' : 'megabyte';
  const divisor = unit === 'byte' ? 1 : unit === 'kilobyte' ? 1024 : 1024 * 1024;
  return new Intl.NumberFormat(language, {
    style: 'unit',
    unit,
    unitDisplay: 'short',
    maximumFractionDigits: unit === 'byte' ? 0 : 1,
  }).format(bytes / divisor);
}

export function DocumentTable({ documents }: DocumentTableProps) {
  const { t, i18n } = useTranslation('medicalRecordsDocs');
  return (
    <div
      className="overflow-x-auto rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
      role="region"
      aria-label={t('table.scrollRegion')}
      // This focusable scroll region enables keyboard users to scroll the wide table horizontally.
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      <table className="w-full min-w-[760px] text-start text-sm">
        <caption className="sr-only">{t('table.caption')}</caption>
        <thead className="bg-[var(--surface-subtle)] text-xs text-[var(--text-secondary)]">
          <tr>
            <th scope="col" className="px-4 py-3 text-start font-semibold">{t('table.file')}</th>
            <th scope="col" className="px-4 py-3 text-start font-semibold">{t('table.category')}</th>
            <th scope="col" className="px-4 py-3 text-start font-semibold">{t('table.uploaded')}</th>
            <th scope="col" className="px-4 py-3 text-start font-semibold">{t('table.size')}</th>
            <th scope="col" className="px-4 py-3 text-start font-semibold">{t('table.status')}</th>
            <th scope="col" className="px-4 py-3 text-start font-semibold">{t('table.action')}</th>
          </tr>
        </thead>
        <tbody>
          {documents.map((document) => (
            <tr key={document.document_id} className="border-t border-[var(--border-default)]">
              <td className="max-w-[240px] px-4 py-3 font-semibold text-[var(--text-primary)]">
                <span className="block truncate" title={document.file_name}>{document.file_name}</span>
              </td>
              <td className="px-4 py-3"><DocumentCategoryBadge category={document.category} /></td>
              <td className="whitespace-nowrap px-4 py-3 text-[var(--text-secondary)]">
                {new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(document.uploaded_at))}
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-[var(--text-secondary)]">{formatFileSize(document.size_bytes, i18n.language)}</td>
              <td className="px-4 py-3"><DocumentStatusBadge status={document.status} /></td>
              <td className="px-4 py-3">
                <Link className="font-semibold text-teal-700 underline-offset-4 hover:underline focus-ring dark:text-teal-300" to={`/medical-records/document/${encodeURIComponent(document.document_id)}`} aria-label={t('table.openDocument', { fileName: document.file_name })}>
                  {t('table.open')}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
