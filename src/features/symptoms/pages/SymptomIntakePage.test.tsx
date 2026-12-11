import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { clinicApi } from '@/features/clinic/api/clinic.api';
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

it('retries an unchanged confirmation with the same submission ID', async () => {
  vi.mocked(clinicApi.extractSymptoms).mockResolvedValueOnce({
    patient_id: 'test-patient',
    symptoms: [{ symptom: 'صداع', duration: '', severity: '', pattern: '' }],
    missing_information: [],
    follow_up_questions: [],
  });
  const confirm = vi.mocked(clinicApi.confirmSymptoms)
    .mockRejectedValueOnce(new Error('Connection lost'))
    .mockResolvedValueOnce({
      status: 'draft_saved', review_item_id: 'review-item',
      safety: { priority: 'routine', label_ar: 'حالة روتينية', fired_rules: [] },
    });

  render(<SymptomIntakePage />);
  fireEvent.change(screen.getByLabelText('وصف الأعراض'), { target: { value: 'صداع' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'تنظيم الأعراض ومراجعتها' }));
  });
  const submit = () => fireEvent.click(screen.getByRole('button', { name: 'تأكيد وإرسال للطبيب' }));
  await act(async () => { submit(); });
  expect(screen.getByRole('alert')).toHaveTextContent('Connection lost');
  await act(async () => { submit(); });
  expect(screen.getByRole('heading', { name: 'تم إرسال تقرير الأعراض للمراجعة' })).toBeVisible();
  expect(confirm).toHaveBeenCalledTimes(2);
  const [first, retry] = confirm.mock.calls.map(([payload]) => payload);
  expect(first?.submission_id).toMatch(/^[0-9a-f-]{36}$/);
  expect(retry).toEqual(first);
});
