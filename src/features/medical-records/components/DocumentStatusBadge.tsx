import { useTranslation } from 'react-i18next';
import { Badge } from '@/shared/ui/Badge';
import type { MedicalDocumentStatus } from '../models/medical-records';

interface DocumentStatusBadgeProps {
  status: MedicalDocumentStatus;
}

export function DocumentStatusBadge({ status }: DocumentStatusBadgeProps) {
  const { t } = useTranslation('medicalRecords');
  const variant = status === 'failed' ? 'danger' : status === 'needs_review' ? 'warning' : status === 'validated' ? 'success' : 'info';
  return <Badge variant={variant}>{t(`documentStatus.${status}`)}</Badge>;
}
