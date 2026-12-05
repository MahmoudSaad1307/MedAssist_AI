import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import enCommon from './locales/en/common.json';
import enErrors from './locales/en/errors.json';
import arCommon from './locales/ar/common.json';
import arErrors from './locales/ar/errors.json';
import enMedicalRecords from './locales/en/medicalRecords.json';
import arMedicalRecords from './locales/ar/medicalRecords.json';
import enMedicalRecordsDocs from './locales/en/medicalRecordsDocs.json';
import arMedicalRecordsDocs from './locales/ar/medicalRecordsDocs.json';
import enMedicalRecordsLab from './locales/en/medicalRecordsLab.json';
import arMedicalRecordsLab from './locales/ar/medicalRecordsLab.json';
import { env } from '@/core/config/env';

const resources = {
  en: {
    common: enCommon,
    errors: enErrors,
    medicalRecords: enMedicalRecords,
    medicalRecordsDocs: enMedicalRecordsDocs,
    medicalRecordsLab: enMedicalRecordsLab,
  },
  ar: {
    common: arCommon,
    errors: arErrors,
    medicalRecords: arMedicalRecords,
    medicalRecordsDocs: arMedicalRecordsDocs,
    medicalRecordsLab: arMedicalRecordsLab,
  },
};

// Check local storage or use env default
const savedLang = (() => {
  try {
    const raw = localStorage.getItem('medassist_dev_settings_v2') ?? localStorage.getItem('medassist_dev_settings_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.language === 'ar' || parsed.language === 'en') {
        return parsed.language;
      }
    }
  } catch {
    // fallback
  }
  return env.defaultLanguage;
})();

i18n
  .use(initReactI18next)
  .init({
    resources,
    ns: ['common', 'errors', 'medicalRecords', 'medicalRecordsDocs', 'medicalRecordsLab'],
    lng: savedLang || 'ar',
    fallbackLng: 'ar',
    defaultNS: 'common',
    interpolation: {
      escapeValue: false,
    },
  });

// Synchronize document dir and lang on init
document.documentElement.lang = i18n.language;
document.documentElement.dir = i18n.language === 'ar' ? 'rtl' : 'ltr';

export default i18n;

