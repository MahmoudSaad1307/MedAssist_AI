import React from 'react';
import { useTranslation } from 'react-i18next';
import type { ValidatedObservation } from '../models/medical-records';

export const TrendDataTable: React.FC<{ observations: ValidatedObservation[]; seriesName: string }> = ({ observations, seriesName }) => {
  const { t, i18n } = useTranslation('medicalRecordsLab');
  const { t: shared } = useTranslation('medicalRecords');
  return <table className="w-full text-start text-xs">
    <caption className="sr-only">{t('chart.tableCaption', { seriesName })}</caption>
    <thead><tr className="border-b border-[var(--border-default)] text-[var(--text-secondary)]">
      <th scope="col" className="py-2 text-start">{shared('labels.observedOn')}</th>
      <th scope="col" className="py-2 text-end">{shared('labels.value')}</th>
      <th scope="col" className="py-2 text-end">{t('chart.rangeStatus')}</th>
    </tr></thead>
    <tbody>{observations.map((item) => <tr key={item.observation_id} className="border-b border-[var(--border-default)] last:border-0">
      <td className="py-2">{new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(`${item.observed_on}T12:00:00`))}</td>
      <td className="py-2 text-end font-medium tabular-nums">{new Intl.NumberFormat(i18n.language).format(item.value_number)} {item.unit}</td>
      <td className="py-2 text-end">{shared(`rangeStatus.${item.range_status}`)}</td>
    </tr>)}</tbody>
  </table>;
};
