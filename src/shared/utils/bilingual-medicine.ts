/**
 * Bilingual Medicine Utility
 *
 * Enforces the MedAssist AI rule:
 * - Spoken audio & clinical instructions are in Arabic, EXCEPT medicine names stay in English.
 * - Written transcripts display BOTH English and Arabic for every medicine name,
 *   e.g. `Metformin HCl (ميتفورمين هيدروكلوريد)`.
 */

export const MEDICINE_ARABIC_MAP: Record<string, string> = {
  'Metformin HCl': 'ميتفورمين هيدروكلوريد',
  Metformin: 'ميتفورمين',
  Lisinopril: 'ليسينوبريل',
  'Levothyroxine Sodium': 'ليفوثيروكسين صوديوم',
  Levothyroxine: 'ليفوثيروكسين',
  'Salbutamol Inhaler': 'بخاخ سالبيوتامول',
  Salbutamol: 'سالبيوتامول',
  'Budesonide/Formoterol': 'بوديسونيد / فورموتيرول',
  Budesonide: 'بوديسونيد',
  Formoterol: 'فورموتيرول',
  Atorvastatin: 'أتورفاستاتين',
  Amlodipine: 'أملوديبين',
  Amoxicillin: 'أموكسيسيلين',
  Omeprazole: 'أوميبرازول',
  Losartan: 'لوسارتان',
  'Insulin Glargine': 'إنسولين جلارجين',
  Aspirin: 'أسبرين',
  Clopidogrel: 'كلوبيدوجريل',
  Paracetamol: 'باراسيتامول',
  Azithromycin: 'أزيثرومايسين',
  'Demo-Drug': 'ديمو-دواء',
};

const SORTED_MEDICINE_NAMES = Object.keys(MEDICINE_ARABIC_MAP).sort(
  (a, b) => b.length - a.length,
);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const MEDICINE_PATTERN = new RegExp(
  `(?<![A-Za-z0-9\\-/])(${SORTED_MEDICINE_NAMES.map(escapeRegex).join('|')})(?![A-Za-z0-9\\-/])(\\s*\\([^)]*[\\u0600-\\u06FF][^)]*\\))?`,
  'gi',
);

const MEDICINE_LOOKUP_LOWER = new Map<string, { english: string; arabic: string }>(
  Object.entries(MEDICINE_ARABIC_MAP).map(([name, arabic]) => [
    name.toLowerCase(),
    { english: name, arabic },
  ]),
);

const ARABIC_GLOSS_VALUES = Object.values(MEDICINE_ARABIC_MAP)
  .sort((a, b) => b.length - a.length)
  .map(escapeRegex)
  .join('|');

const GLOSS_STRIP_PATTERN = new RegExp(
  `\\s*\\(\\s*(?:${ARABIC_GLOSS_VALUES})\\s*\\)`,
  'g',
);

/**
 * Formats written transcript text so every recognized English medicine name
 * includes its Arabic name beside it: `EnglishName (الاسم بالعربية)`.
 * Safe to call multiple times (idempotent).
 */
export function formatBilingualMedicineTranscript(text: string): string {
  if (!text) return text;
  return text.replace(MEDICINE_PATTERN, (fullMatch, matched: string, existingGloss?: string) => {
    if (existingGloss) return fullMatch;
    const entry = MEDICINE_LOOKUP_LOWER.get(matched.toLowerCase());
    if (!entry) return matched;
    return `${matched} (${entry.arabic})`;
  });
}

/**
 * Removes Arabic parenthetical medicine glosses before speech synthesis
 * so spoken audio pronounces medicine names in English only, and localizes
 * shorthand Latin dose units into Arabic for natural Arabic speech.
 */
export function stripArabicMedicineGloss(text: string): string {
  if (!text) return '';
  return text
    .replace(GLOSS_STRIP_PATTERN, '')
    .replace(/(\d+(?:\.\d+)?)\s*mg\b/gi, '$1 مليجرام')
    .replace(/(\d+(?:\.\d+)?)\s*mcg\b/gi, '$1 ميكروجرام')
    .replace(/(\d+(?:\.\d+)?)\s*ml\b/gi, '$1 مليلتر')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export interface SpeechSegment {
  lang: 'ar' | 'en';
  text: string;
}

/**
 * Picks the most human-sounding installed browser voice for a language,
 * preferring Microsoft "Natural"/"Online" neural voices and Google voices
 * over robotic desktop SAPI voices.
 */
export function pickNaturalVoice(lang: 'ar' | 'en'): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices().filter((v) =>
    v.lang.toLowerCase().startsWith(lang),
  );
  if (voices.length === 0) return null;
  const score = (v: SpeechSynthesisVoice) => {
    const name = v.name.toLowerCase();
    let s = 0;
    if (name.includes('natural') || name.includes('neural') || name.includes('online')) s += 10;
    if (name.includes('google')) s += 5;
    if (lang === 'ar' && v.lang.toLowerCase() === 'ar-eg') s += 3;
    if (lang === 'en' && v.lang.toLowerCase() === 'en-us') s += 2;
    return s;
  };
  return [...voices].sort((a, b) => score(b) - score(a))[0] ?? null;
}

/**
 * Speaks bilingual text in the browser using the most natural available voices,
 * with short pauses at sentence boundaries. Used only when gateway audio is unavailable.
 */
export function speakNaturally(text: string, rate = 1.0, defaultLang: 'ar' | 'en' = 'ar'): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const segments = splitBilingualSpeechSegments(text, defaultLang);
  for (const seg of segments) {
    const utterance = new SpeechSynthesisUtterance(seg.text);
    utterance.lang = seg.lang === 'ar' ? 'ar-EG' : 'en-US';
    const voice = pickNaturalVoice(seg.lang);
    if (voice) utterance.voice = voice;
    utterance.rate = rate * 0.95;
    utterance.pitch = 1.0;
    window.speechSynthesis.speak(utterance);
  }
}

const LATIN_PHRASE_PATTERN =
  /[A-Za-z][A-Za-z0-9\-/+.]*(?:\s+[A-Za-z][A-Za-z0-9\-/+.]*)*/g;

/**
 * Splits bilingual text into ordered Arabic and English speech segments so
 * Arabic instructions are spoken with an Arabic voice while English medicine
 * names are spoken with an English voice.
 */
export function splitBilingualSpeechSegments(
  text: string,
  defaultLang: 'ar' | 'en' = 'ar',
): SpeechSegment[] {
  const prepared = stripArabicMedicineGloss(text);
  if (!prepared) return [];

  const hasArabic = /[\u0600-\u06FF]/.test(prepared);
  if (!hasArabic && defaultLang === 'en') {
    return [{ lang: 'en', text: prepared }];
  }

  const segments: SpeechSegment[] = [];
  let cursor = 0;
  LATIN_PHRASE_PATTERN.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = LATIN_PHRASE_PATTERN.exec(prepared)) !== null) {
    const before = prepared.slice(cursor, match.index).trim();
    if (before && /[\u0600-\u06FF0-9\u0660-\u0669]/.test(before)) {
      segments.push({ lang: hasArabic ? 'ar' : defaultLang, text: before });
    }
    const latinChunk = match[0].trim();
    if (latinChunk) {
      segments.push({ lang: 'en', text: latinChunk });
    }
    cursor = match.index + match[0].length;
  }

  const tail = prepared.slice(cursor).trim();
  if (tail && /[\u0600-\u06FF0-9\u0660-\u0669]/.test(tail)) {
    segments.push({ lang: hasArabic ? 'ar' : defaultLang, text: tail });
  }

  if (segments.length === 0) {
    return [{ lang: hasArabic ? 'ar' : defaultLang, text: prepared }];
  }

  return segments;
}
