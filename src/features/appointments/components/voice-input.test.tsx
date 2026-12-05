import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ReactElement } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { IntentForm } from './IntentForm';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { FakeSpeechRecognition, lastRecognition } from '@/test/fake-speech-recognition';

function renderWithQueries(ui: ReactElement) {
  return render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
}

function speak(words: string, button = 'Speak instead of typing') {
  fireEvent.click(screen.getByRole('button', { name: button }));
  lastRecognition().hear(words);
}

describe('Speaking into the booking request box (M1)', () => {
  beforeEach(() => {
    FakeSpeechRecognition.install();
    usePreferencesStore.getState().setLanguage('en');
  });
  afterEach(() => FakeSpeechRecognition.remove());

  it('M1: the spoken request goes after what was typed, ready to send', () => {
    renderWithQueries(<IntentForm onSuccess={vi.fn()} initialText="Tomorrow" />);
    speak('in the morning with Dr. Sarah');
    expect(screen.getByLabelText('Your appointment request')).toHaveValue(
      'Tomorrow in the morning with Dr. Sarah'
    );
  });

  it("M1: stays within the contract's 300 characters", () => {
    renderWithQueries(<IntentForm onSuccess={vi.fn()} initialText={'a'.repeat(295)} />);
    speak('next week in the morning');
    expect(screen.getByLabelText('Your appointment request')).toHaveValue(
      `${'a'.repeat(295)} next`
    );
  });

  it('M1: speaking clears the "please tell us when" message', () => {
    renderWithQueries(<IntentForm onSuccess={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Please tell us when');
    speak('next week');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('M1: listens in Egyptian Arabic on the Arabic page', () => {
    usePreferencesStore.getState().setLanguage('ar');
    renderWithQueries(<IntentForm onSuccess={vi.fn()} />);
    speak('الأسبوع الجاي الصبح', 'تحدّث بدلًا من الكتابة');
    expect(lastRecognition().lang).toBe('ar-EG');
    expect(screen.getByLabelText('طلب حجز الموعد')).toHaveValue('الأسبوع الجاي الصبح');
  });
});
