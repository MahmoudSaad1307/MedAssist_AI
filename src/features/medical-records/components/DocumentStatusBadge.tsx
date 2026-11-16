import React from 'react';
import { useDevStore } from '@/dev/dev-store';
import {
  DOCUMENT_STATUS_LABELS,
  type MedicalDocumentStatus,
} from '../models/medical-records';

const STATUS_STYLES: Record<MedicalDocumentStatus, string> = {
  uploaded: 'bg-slate-500/10 text-slate-700 dark:text-slate-300',
  processing: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  'needs-review': 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  validated: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  failed: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
};

const STATUS_AR: Record<MedicalDocumentStatus, string> = {
  uploaded: 'تم الرفع',
  processing: 'قيد المعالجة',
  'needs-review': 'بانتظار المراجعة',
  validated: 'معتمد',
  failed: 'فشل',
};

interface DocumentStatusBadgeProps {
  status: MedicalDocumentStatus;
}

export const DocumentStatusBadge: React.FC<DocumentStatusBadgeProps> = ({ status }) => {
  const { language } = useDevStore();
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLES[status]}`}>
      {language === 'ar' ? STATUS_AR[status] : DOCUMENT_STATUS_LABELS[status]}
    </span>
  );
};
