import { describe, expect, it } from 'vitest';
import i18n from './i18n';
import enCommon from './locales/en/common.json';
import arCommon from './locales/ar/common.json';
import enErrors from './locales/en/errors.json';
import arErrors from './locales/ar/errors.json';
import enMedicalRecords from './locales/en/medicalRecords.json';
import arMedicalRecords from './locales/ar/medicalRecords.json';
import enDocs from './locales/en/medicalRecordsDocs.json';
import arDocs from './locales/ar/medicalRecordsDocs.json';
import enLab from './locales/en/medicalRecordsLab.json';
import arLab from './locales/ar/medicalRecordsLab.json';

function leafPaths(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [prefix];
  return Object.entries(value).flatMap(([key, child]) => leafPaths(child, prefix ? `${prefix}.${key}` : key));
}


function leafValues(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
  return Object.values(value).flatMap((child) => leafValues(child));
}

describe('medical records i18n resources', () => {
  it('registers all three namespaces in English and Arabic', () => {
    for (const language of ['en', 'ar']) {
      expect(i18n.hasResourceBundle(language, 'medicalRecords')).toBe(true);
      expect(i18n.hasResourceBundle(language, 'medicalRecordsDocs')).toBe(true);
      expect(i18n.hasResourceBundle(language, 'medicalRecordsLab')).toBe(true);
    }
  });

  it('keeps all five shared and feature namespaces in parity with no empty strings', () => {
    const pairs: Array<[unknown, unknown]> = [
      [enCommon, arCommon], [enErrors, arErrors],
      [enMedicalRecords, arMedicalRecords], [enDocs, arDocs], [enLab, arLab],
    ];
    for (const [english, arabic] of pairs) {
      expect(leafPaths(english).sort()).toEqual(leafPaths(arabic).sort());
      expect(leafValues(english).every((value) => value.trim().length > 0)).toBe(true);
      expect(leafValues(arabic).every((value) => value.trim().length > 0)).toBe(true);
    }
  });

  it('keeps shared medical-records translation keys in parity with no empty strings', () => {
    expect(leafPaths(enMedicalRecords).sort()).toEqual(leafPaths(arMedicalRecords).sort());
    expect(leafValues(enMedicalRecords).every((value) => value.trim().length > 0)).toBe(true);
    expect(leafValues(arMedicalRecords).every((value) => value.trim().length > 0)).toBe(true);
  });

  it('keeps task-owned namespace skeletons in parity', () => {
    expect(leafPaths(enDocs).sort()).toEqual(leafPaths(arDocs).sort());
    expect(leafPaths(enLab).sort()).toEqual(leafPaths(arLab).sort());
  });
});
