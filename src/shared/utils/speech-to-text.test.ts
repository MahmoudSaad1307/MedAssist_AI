import { describe, it, expect, afterEach } from 'vitest';
import {
  appendSpokenText,
  getSpeechRecognition,
  heardText,
  speechLang,
  speechProblem,
  speechProblemMessage,
} from './speech-to-text';
import { FakeSpeechRecognition } from '@/test/fake-speech-recognition';

describe('appendSpokenText: spoken words go after what is already in the box', () => {
  it('fills an empty box', () => {
    expect(appendSpokenText('', '  next week  ')).toBe('next week');
  });

  it('adds after the typed text with exactly one space', () => {
    expect(appendSpokenText('Tomorrow  ', 'in the morning')).toBe('Tomorrow in the morning');
  });

  it('leaves the box as it is when nothing was heard', () => {
    expect(appendSpokenText('Tomorrow', '   ')).toBe('Tomorrow');
  });

  it("stays within the box's limit", () => {
    expect(appendSpokenText('a'.repeat(295), 'next week', 300)).toHaveLength(300);
    expect(appendSpokenText('', 'next week', 300)).toBe('next week');
  });
});

describe('what the browser is asked and what it heard', () => {
  it('listens in Egyptian Arabic or US English', () => {
    expect(speechLang('ar')).toBe('ar-EG');
    expect(speechLang('en')).toBe('en-US');
  });

  it('joins every part it heard into one line', () => {
    const event = {
      results: [[{ transcript: 'next week ' }], [{ transcript: ' with Dr. Sarah' }]],
    };
    expect(heardText(event)).toBe('next week with Dr. Sarah');
  });
});

describe('speechProblem: what to tell the patient', () => {
  it('says nothing when the page cancelled listening itself', () => {
    expect(speechProblem('aborted')).toBeNull();
  });

  it.each([
    ['no-speech', 'no-speech'],
    ['audio-capture', 'no-microphone'],
    ['not-allowed', 'blocked'],
    ['network', 'unavailable'],
    ['service-not-allowed', 'unavailable'],
    ['language-not-supported', 'unavailable'],
    ['something-new', 'unavailable'],
  ])('%s → %s', (code, problem) => {
    expect(speechProblem(code)).toBe(problem);
  });

  it('points Vivaldi users to Chrome, in both languages', () => {
    expect(speechProblemMessage('unavailable', 'en')).toMatch(/Google Chrome/);
    expect(speechProblemMessage('unavailable', 'ar')).toMatch(/جوجل كروم/);
  });
});

describe('getSpeechRecognition', () => {
  afterEach(() => FakeSpeechRecognition.remove());

  it('is null when the browser has none (Firefox)', () => {
    FakeSpeechRecognition.remove();
    expect(getSpeechRecognition()).toBeNull();
  });

  it("finds Chrome's version", () => {
    FakeSpeechRecognition.install();
    expect(getSpeechRecognition()).toBe(FakeSpeechRecognition);
  });
});
