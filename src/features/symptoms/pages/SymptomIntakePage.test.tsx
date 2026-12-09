import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import SymptomIntakePage from './SymptomIntakePage';
import { FakeSpeechRecognition, lastRecognition } from '@/test/fake-speech-recognition';

vi.mock('@/core/auth/auth.store', () => ({ useAuthStore: () => ({ user: { patient_id: 'test-patient' } }) }));
vi.mock('@/core/preferences/preferences.store', () => ({ usePreferencesStore: () => ({ language: 'ar' }) }));
vi.mock('@/features/clinic/api/clinic.api', () => ({ clinicApi: { extractSymptoms: vi.fn(), confirmSymptoms: vi.fn() } }));

describe('Symptom intake voice input', () => {
  beforeEach(() => FakeSpeechRecognition.install());
  afterEach(() => FakeSpeechRecognition.remove());

  it('appends spoken Arabic to the existing symptoms', () => {
    render(<SymptomIntakePage />);
    fireEvent.change(screen.getByLabelText('وصف الأعراض'), { target: { value: 'نص تجريبي' } });
    fireEvent.click(screen.getByRole('button', { name: 'تحدّث بدلًا من الكتابة' }));
    expect(lastRecognition().lang).toBe('ar-EG');
    lastRecognition().hear('تكملة تجريبية');
    expect(screen.getByLabelText('وصف الأعراض')).toHaveValue('نص تجريبي تكملة تجريبية');
  });

  it('stops the actual recognizer and releases it when leaving the page', () => {
    const { unmount } = render(<SymptomIntakePage />);
    fireEvent.click(screen.getByRole('button', { name: 'تحدّث بدلًا من الكتابة' }));
    const recognition = lastRecognition();
    fireEvent.click(screen.getByRole('button', { name: 'إيقاف' }));
    expect(recognition.stop).toHaveBeenCalledOnce();
    unmount();
    expect(recognition.abort).toHaveBeenCalledOnce();
  });

  it.each(['network', 'not-allowed', 'no-speech'])('shows a useful message on %s without inserting symptoms', (error) => {
    render(<SymptomIntakePage />);
    fireEvent.click(screen.getByRole('button', { name: 'تحدّث بدلًا من الكتابة' }));
    lastRecognition().fail(error);
    expect(screen.getByRole('status')).not.toBeEmptyDOMElement();
    expect(screen.getByLabelText('وصف الأعراض')).toHaveValue('');
  });

  it('keeps typing available without fabricating symptoms when speech is unsupported', () => {
    FakeSpeechRecognition.remove();
    render(<SymptomIntakePage />);
    expect(screen.queryByRole('button', { name: 'تحدّث بدلًا من الكتابة' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('وصف الأعراض')).toHaveValue('');
  });
});
