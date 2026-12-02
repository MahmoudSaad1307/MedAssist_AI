import { act } from '@testing-library/react';
import { vi } from 'vitest';
import type { SpeechRecognitionLike, SpeechResultEventLike } from '@/shared/utils/speech-to-text';

/**
 * A stand-in for the browser's speech recognition: tests decide what it "hears" or which error it reports.
 * install() puts it where Chrome has it (window.webkitSpeechRecognition); remove() makes the browser look like Firefox.
 */
export class FakeSpeechRecognition implements SpeechRecognitionLike {
  static last: FakeSpeechRecognition | null = null;

  lang = '';
  continuous = true;
  interimResults = true;
  maxAlternatives = 5;
  onresult: ((event: SpeechResultEventLike) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();

  constructor() {
    FakeSpeechRecognition.last = this;
  }

  static install() {
    FakeSpeechRecognition.last = null;
    Reflect.set(window, 'webkitSpeechRecognition', FakeSpeechRecognition);
  }

  static remove() {
    Reflect.deleteProperty(window, 'webkitSpeechRecognition');
    Reflect.deleteProperty(window, 'SpeechRecognition');
  }

  /** The browser heard these words, then stopped listening. */
  hear(words: string) {
    act(() => {
      this.onresult?.({ results: [[{ transcript: words }]] });
      this.onend?.();
    });
  }

  /** The browser reported an error (for example 'network' in Vivaldi), then stopped listening. */
  fail(error: string) {
    act(() => {
      this.onerror?.({ error });
      this.onend?.();
    });
  }
}

/** The recognition the last tap on the mic button started. */
export function lastRecognition(): FakeSpeechRecognition {
  if (!FakeSpeechRecognition.last) throw new Error('The mic button did not start listening');
  return FakeSpeechRecognition.last;
}
