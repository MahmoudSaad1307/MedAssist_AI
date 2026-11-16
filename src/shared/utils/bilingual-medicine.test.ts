import { describe, it, expect } from 'vitest';
import {
  formatBilingualMedicineTranscript,
  splitBilingualSpeechSegments,
  stripArabicMedicineGloss,
} from './bilingual-medicine';

describe('bilingual-medicine utility', () => {
  it('formats written transcripts with both English and Arabic medicine names idempotently', () => {
    const raw =
      'يرجى تناول Metformin HCl بجرعة 500 mg مع الطعام و Lisinopril 10 mg صباحاً.';
    const formatted = formatBilingualMedicineTranscript(raw);

    expect(formatted).toContain('Metformin HCl (ميتفورمين هيدروكلوريد)');
    expect(formatted).toContain('Lisinopril (ليسينوبريل)');
    expect(formatBilingualMedicineTranscript(formatted)).toBe(formatted);
  });

  it('strips Arabic glosses and localizes dosage units for spoken Arabic audio', () => {
    const transcript =
      'يُؤخذ دواء Levothyroxine Sodium (ليفوثيروكسين صوديوم) بجرعة 50 mcg قبل الإفطار.';
    const speechText = stripArabicMedicineGloss(transcript);

    expect(speechText).not.toContain('ليفوثيروكسين صوديوم');
    expect(speechText).toContain('Levothyroxine Sodium');
    expect(speechText).toContain('50 ميكروجرام');
  });

  it('splits bilingual text into Arabic narration and English medicine segments', () => {
    const text =
      'استخدم Salbutamol Inhaler (بخاخ سالبيوتامول) عند ضيق التنفس وتناول Metformin HCl 500 mg.';
    const segments = splitBilingualSpeechSegments(text, 'ar');

    expect(segments.some((s) => s.lang === 'ar')).toBe(true);
    expect(segments).toContainEqual({ lang: 'en', text: 'Salbutamol Inhaler' });
    expect(segments).toContainEqual({ lang: 'en', text: 'Metformin HCl' });
  });
});

