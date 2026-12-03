/**
 * Speech to text in the browser (the Web Speech API), for text boxes that offer "Speak instead of typing".
 *
 * The browser turns the voice into text, and the words land in the text box, where the patient can still correct
 * them. The page then sends the same text as when the patient types, so no endpoint or contract field changes.
 *
 * Browser support: Google Chrome, Edge and Safari have it. Firefox has no such API, so the mic button is hidden.
 * Chromium-based browsers such as Vivaldi or Brave have the API but not the speech service behind it: they fail with
 * an error ('network'), so the patient gets a message instead of silence.
 */

export type SpeechLanguage = 'ar' | 'en';

/** The parts of the browser's SpeechRecognition that we use (TypeScript's DOM types don't include it). */
export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechResultEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export interface SpeechResultEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

/** The browser's speech recognition, or null when it has none (Firefox). */
export function getSpeechRecognition(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const speechWindow = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition ?? null;
}

/** Egyptian Arabic or US English, the same as the symptom page. */
export function speechLang(language: SpeechLanguage): string {
  return language === 'ar' ? 'ar-EG' : 'en-US';
}

/** Every word heard in one recognition event, as one line. */
export function heardText(event: SpeechResultEventLike): string {
  return Array.from(event.results, (result) => result[0]?.transcript ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Adds the spoken words after what is already in the box, within the box's limit. */
export function appendSpokenText(current: string, spoken: string, maxChars?: number): string {
  const words = spoken.trim();
  if (!words) return current;
  const joined = current.trim() ? `${current.trimEnd()} ${words}` : words;
  return maxChars === undefined ? joined : joined.slice(0, maxChars);
}

export type SpeechProblem = 'no-speech' | 'no-microphone' | 'blocked' | 'unavailable';

/** What went wrong, from the browser's error code. null for 'aborted': the page cancelled it itself. */
export function speechProblem(errorCode: string): SpeechProblem | null {
  switch (errorCode) {
    case 'aborted':
      return null;
    case 'no-speech':
      return 'no-speech';
    case 'audio-capture':
      return 'no-microphone';
    case 'not-allowed':
      return 'blocked';
    default:
      // 'network', 'service-not-allowed', 'language-not-supported', ...: no working speech service here
      return 'unavailable';
  }
}

const PROBLEM_MESSAGES: Record<SpeechProblem, Record<SpeechLanguage, string>> = {
  'no-speech': {
    en: "We didn't hear anything. Tap the mic and try again.",
    ar: 'لم نسمع شيئًا. اضغط على الميكروفون وحاول مرة أخرى.',
  },
  'no-microphone': {
    en: 'No microphone was found. Check that one is connected.',
    ar: 'لم يتم العثور على ميكروفون. تأكد من توصيله.',
  },
  blocked: {
    en: 'The microphone is blocked. Allow it in your browser, then try again.',
    ar: 'الميكروفون محظور. اسمح به من إعدادات المتصفح ثم حاول مرة أخرى.',
  },
  unavailable: {
    en: 'Voice input is not available here. Try Google Chrome with an internet connection, or type instead.',
    ar: 'الإدخال الصوتي غير متاح هنا. جرّب متصفح جوجل كروم مع اتصال بالإنترنت، أو اكتب بدلًا من ذلك.',
  },
};

export function speechProblemMessage(problem: SpeechProblem, language: SpeechLanguage): string {
  return PROBLEM_MESSAGES[problem][language];
}
