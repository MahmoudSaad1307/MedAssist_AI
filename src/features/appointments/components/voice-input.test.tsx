import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ReactElement } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { IntentForm } from './IntentForm';
import { BookingConfirm } from './BookingConfirm';
import { useDevStore } from '@/dev/dev-store';
import { FakeSpeechRecognition, lastRecognition } from '@/test/fake-speech-recognition';
import type { SlotItem } from '../models/appointment';

const SLOT: SlotItem = {
  slot_id: 'slot_20261210_0900_doc_004',
  doctor_id: 'doc_004',
  doctor_name: 'Dr. Sarah El-Masry',
  start: '2026-12-10T09:00:00+02:00',
  end: '2026-12-10T09:30:00+02:00',
};

function renderWithQueries(ui: ReactElement) {
  return render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
}

function speak(words: string, button = 'Speak instead of typing') {
  fireEvent.click(screen.getByRole('button', { name: button }));
  lastRecognition().hear(words);
}

describe('Speaking into the booking boxes (M1 request, M3 reason)', () => {
  beforeEach(() => {
    FakeSpeechRecognition.install();
    useDevStore.getState().setLanguage('en');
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
    useDevStore.getState().setLanguage('ar');
    renderWithQueries(<IntentForm onSuccess={vi.fn()} />);
    speak('الأسبوع الجاي الصبح', 'تحدّث بدلًا من الكتابة');
    expect(lastRecognition().lang).toBe('ar-EG');
    expect(screen.getByLabelText('طلب حجز الموعد')).toHaveValue('الأسبوع الجاي الصبح');
  });

  it('M3: the spoken reason fills the optional reason box', () => {
    renderWithQueries(<BookingConfirm slot={SLOT} onSuccess={vi.fn()} onBackToSlots={vi.fn()} />);
    speak('blood pressure check');
    speak('and a prescription renewal');
    expect(screen.getByLabelText('Reason for visit / symptoms (optional)')).toHaveValue(
      'blood pressure check and a prescription renewal'
    );
  });
});
