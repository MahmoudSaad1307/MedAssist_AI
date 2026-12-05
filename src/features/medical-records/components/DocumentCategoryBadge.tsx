import { useTranslation } from 'react-i18next';
import { Badge } from '@/shared/ui/Badge';
import type { MedicalDocumentCategory } from '../models/medical-records';

interface DocumentCategoryBadgeProps {
  category: MedicalDocumentCategory;
}

export function DocumentCategoryBadge({ category }: DocumentCategoryBadgeProps) {
  const { t } = useTranslation('medicalRecords');
  return <Badge variant="neutral">{t(`categories.${category}`)}</Badge>;
}
