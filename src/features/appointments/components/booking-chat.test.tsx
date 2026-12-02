import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { IntentForm } from './IntentForm';
import { appointmentsApi } from '../api/appointments.service';
import { ApiError } from '@/core/api/api-error';
import { useDevStore } from '@/dev/dev-store';
import { FakeSpeechRecognition, lastRecognition } from '@/test/fake-speech-recognition';
import type { ParseIntentResponse, TimeOfDay } from '../models/appointment';

/** M1's answer. A specialty unless the test is about the doctor question. */
function understood(
  summary_text: string,
  time_of_day: TimeOfDay,
  specialty: string | null = 'Cardiology'
): ParseIntentResponse {
  return {
    intent: {
      action: 'book',
      date_from: '2026-12-06',
      date_to: '2026-12-06',
      time_of_day,
      doctor_id: null,
      specialty,
    },
    summary_text,
    confidence: 0.9,
  };
}

const TIME_ONLY = understood('Any day: Thu 3 Dec to Wed 9 Dec, evening, around 22:00', 'evening');
const NEXT_WEEK = understood('Mon 7 Dec to Sun 13 Dec, any time', 'any');
const NO_DOCTOR = understood('Mon 7 Dec to Sun 13 Dec, morning', 'morning', null);
const NOT_UNDERSTOOD = new ApiError(
  422,
  'INTENT_NOT_UNDERSTOOD',
  'No date or time found in the text'
);
const DAY_QUESTION = /^Which day would you like to come\?/;
const TIME_QUESTION = /^What time of day suits you\?/;
const DOCTOR_QUESTION = /^Which doctor or specialty would you like\?/;

let parse: MockInstance<typeof appointmentsApi.parseIntent>;

function renderStep1(doctorChosen = false) {
  const onSuccess = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <IntentForm onSuccess={onSuccess} doctorChosen={doctorChosen} />
    </QueryClientProvider>
  );
  return onSuccess;
}

/** Writes the first message and presses Continue. */
function start(firstMessage: string, doctorChosen = false) {
  const onSuccess = renderStep1(doctorChosen);
  fireEvent.change(screen.getByLabelText('Your appointment request'), {
    target: { value: firstMessage },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  return onSuccess;
}

/** Types an answer once the answer box is ready, and sends it. */
async function answer(words: string, box = 'Your answer', send = 'Send') {
  const input = await screen.findByLabelText(box);
  await waitFor(() => expect(input).toBeEnabled());
  fireEvent.change(input, { target: { value: words } });
  fireEvent.click(screen.getByRole('button', { name: send }));
}

const sentTexts = () => parse.mock.calls.map(([request]) => request.text);

describe('Step 1 goes on as a conversation when the first message leaves out the day or the time', () => {
  beforeEach(() => {
    useDevStore.getState().setLanguage('en');
    parse = vi.spyOn(appointmentsApi, 'parseIntent');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    FakeSpeechRecognition.remove();
  });

  it('a request with a day and a time goes straight to step 2', async () => {
    const result = understood('Sun 6 Dec, evening', 'evening');
    parse.mockResolvedValueOnce(result);
    const onSuccess = start('Sunday evening');

    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(result, 'Sunday evening'));
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
  });

  it("sends M1 the clinic's date: at 01:30 in Cairo it is already the next day", async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T23:30:00Z')); // 01:30 on 3 Dec in Cairo, still 2 Dec in UTC
    try {
      parse
        .mockResolvedValueOnce(TIME_ONLY)
        .mockResolvedValueOnce(understood('Sun 6 Dec, evening, around 22:00', 'evening'));
      const onSuccess = start('I want to book with a doctor at 10 pm');
      await answer('Sunday');
      await waitFor(() => expect(onSuccess).toHaveBeenCalled());

      // Both the first message and the answer, not "2026-12-02" (the UTC date).
      expect(parse.mock.calls.map(([request]) => request.today)).toEqual([
        '2026-12-03',
        '2026-12-03',
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks which day when only a time was given, and M1 reads the answer with the first message', async () => {
    const final = understood('Sun 6 Dec, evening, around 22:00', 'evening');
    parse.mockResolvedValueOnce(TIME_ONLY).mockResolvedValueOnce(final);
    const onSuccess = start('I want to book with a doctor at 10 pm');

    const log = await screen.findByRole('log', { name: 'Conversation' });
    expect(await within(log).findByText(DAY_QUESTION)).toBeInTheDocument();
    expect(within(log).getByText('I want to book with a doctor at 10 pm')).toBeInTheDocument();
    expect(screen.getByLabelText('Your answer')).toHaveFocus();

    await answer('Sunday');
    const request = 'I want to book with a doctor at 10 pm. Visit day: Sunday';
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(final, request));
    expect(sentTexts()).toEqual(['I want to book with a doctor at 10 pm', request]);
  });

  it('asks the time of day when only a day was given, and a quick answer works too', async () => {
    const final = understood('Mon 7 Dec to Sun 13 Dec, evening', 'evening');
    parse.mockResolvedValueOnce(NEXT_WEEK).mockResolvedValueOnce(final);
    const onSuccess = start('I want to visit a doctor next week');

    expect(await screen.findByText(TIME_QUESTION)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Evening' }));
    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(
        final,
        'I want to visit a doctor next week. Visit time: Evening'
      )
    );
  });

  it('"Any time is fine" keeps what M1 understood, without asking M1 again', async () => {
    parse.mockResolvedValueOnce(NEXT_WEEK);
    const onSuccess = start('I want to visit a doctor next week');

    fireEvent.click(await screen.findByRole('button', { name: 'Any time is fine' }));
    expect(onSuccess).toHaveBeenCalledWith(
      NEXT_WEEK,
      'I want to visit a doctor next week. Visit time: Any time is fine'
    );
    expect(parse).toHaveBeenCalledOnce();
  });

  it('asks when if M1 found no day and no time, asks again if the answer has none, then asks the time', async () => {
    const sunday = understood('Sun 6 Dec, any time', 'any');
    parse
      .mockRejectedValueOnce(NOT_UNDERSTOOD)
      .mockRejectedValueOnce(NOT_UNDERSTOOD)
      .mockResolvedValueOnce(sunday);
    const onSuccess = start('I want to see a doctor');

    expect(await screen.findByText(/^When would you like to come\?/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await answer('hmm, not sure');
    expect(
      await screen.findByText(/^Sorry, I still couldn't find a day or a time\./)
    ).toBeInTheDocument();
    await answer('Sunday');
    expect(await screen.findByText(TIME_QUESTION)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Any time is fine' }));

    // The unclear answer is not part of the request M1 reads next.
    expect(sentTexts()).toEqual([
      'I want to see a doctor',
      'I want to see a doctor. When: hmm, not sure',
      'I want to see a doctor. When: Sunday',
    ]);
    expect(onSuccess).toHaveBeenCalledWith(
      sunday,
      'I want to see a doctor. When: Sunday. Visit time: Any time is fine'
    );
  });

  it('"Change my request" goes back to the request box with everything said so far', async () => {
    parse
      .mockRejectedValueOnce(NOT_UNDERSTOOD)
      .mockResolvedValueOnce(understood('Sun 6 Dec, any time', 'any'));
    start('I want to see a doctor');
    await answer('Sunday');
    expect(await screen.findByText(TIME_QUESTION)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Change my request' }));
    expect(screen.getByLabelText('Your appointment request')).toHaveValue(
      'I want to see a doctor. When: Sunday'
    );
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
  });

  it('keeps the answer to send again when the AI is down', async () => {
    const final = understood('Sun 6 Dec, evening, around 22:00', 'evening');
    parse
      .mockResolvedValueOnce(TIME_ONLY)
      .mockRejectedValueOnce(new ApiError(503, 'AI_UNAVAILABLE', 'AI is down'))
      .mockResolvedValueOnce(final);
    const onSuccess = start('I want to book with a doctor at 10 pm');

    await answer('Sunday');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText('Your answer')).toHaveValue('Sunday');
    expect(within(screen.getByRole('log')).queryByText('Sunday')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(
        final,
        'I want to book with a doctor at 10 pm. Visit day: Sunday'
      )
    );
  });

  it('the answer can be spoken instead of typed', async () => {
    FakeSpeechRecognition.install();
    parse.mockResolvedValueOnce(TIME_ONLY);
    start('I want to book with a doctor at 10 pm');

    expect(await screen.findByText(DAY_QUESTION)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Speak instead of typing' }));
    lastRecognition().hear('next Sunday');
    expect(screen.getByLabelText('Your answer')).toHaveValue('next Sunday');
  });

  it('asks in Arabic on the Arabic page, and labels the answer in Arabic for M1', async () => {
    useDevStore.getState().setLanguage('ar');
    parse
      .mockResolvedValueOnce(
        understood(
          'أي يوم: الخميس 3 ديسمبر إلى الأربعاء 9 ديسمبر، مساءً، حوالي الساعة 22:00',
          'evening'
        )
      )
      .mockResolvedValueOnce(understood('الأحد 6 ديسمبر، مساءً، حوالي الساعة 22:00', 'evening'));
    const onSuccess = renderStep1();
    fireEvent.change(screen.getByLabelText('طلب حجز الموعد'), {
      target: { value: 'عايز أحجز الساعة 10 بالليل' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تحليل الطلب والمتابعة' }));

    expect(await screen.findByText(/^في أي يوم تحب أن تحضر؟/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'أي يوم يناسبني' })).toBeInTheDocument();
    await answer('الأحد', 'ردك', 'إرسال');
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(sentTexts()[1]).toBe('عايز أحجز الساعة 10 بالليل. يوم الزيارة: الأحد');
  });
});

describe('Step 1 also asks for a doctor or specialty when the request names neither', () => {
  beforeEach(() => {
    useDevStore.getState().setLanguage('en');
    parse = vi.spyOn(appointmentsApi, 'parseIntent');
  });
  afterEach(() => vi.restoreAllMocks());

  it("asks last, with the clinic's specialties, and M1 reads the specialty picked", async () => {
    const cardiology = understood('Mon 7 Dec to Sun 13 Dec, morning, Cardiology', 'morning');
    parse.mockResolvedValueOnce(NO_DOCTOR).mockResolvedValueOnce(cardiology);
    const onSuccess = start('Next week in the morning');

    expect(await screen.findByText(DOCTOR_QUESTION)).toBeInTheDocument();
    const answers = within(screen.getByRole('group', { name: 'Quick answers' }));
    expect(answers.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Internal Medicine',
      'Cardiology',
      'Endocrinology & Diabetes',
      'Pulmonology',
      'Pediatrics',
      'Any doctor is fine',
    ]);
    fireEvent.click(answers.getByRole('button', { name: 'Cardiology' }));

    const request = 'Next week in the morning. Doctor or specialty: Cardiology';
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(cardiology, request));
    expect(sentTexts()).toEqual(['Next week in the morning', request]);
  });

  it('a typed doctor name works too', async () => {
    const sarah = { ...NO_DOCTOR, intent: { ...NO_DOCTOR.intent, doctor_id: 'doc_004' } };
    parse.mockResolvedValueOnce(NO_DOCTOR).mockResolvedValueOnce(sarah);
    const onSuccess = start('Next week in the morning');

    await answer('Dr. Sarah');
    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(
        sarah,
        'Next week in the morning. Doctor or specialty: Dr. Sarah'
      )
    );
  });

  it('"Any doctor is fine" keeps what M1 understood, without asking M1 again', async () => {
    parse.mockResolvedValueOnce(NO_DOCTOR);
    const onSuccess = start('Next week in the morning');

    fireEvent.click(await screen.findByRole('button', { name: 'Any doctor is fine' }));
    expect(onSuccess).toHaveBeenCalledWith(
      NO_DOCTOR,
      'Next week in the morning. Doctor or specialty: Any doctor is fine'
    );
    expect(parse).toHaveBeenCalledOnce();
  });

  it('asks after the time, one question at a time', async () => {
    const final = understood(
      'Mon 7 Dec to Sun 13 Dec, evening, Pediatrics',
      'evening',
      'Pediatrics'
    );
    parse
      .mockResolvedValueOnce(understood('Mon 7 Dec to Sun 13 Dec, any time', 'any', null))
      .mockResolvedValueOnce(understood('Mon 7 Dec to Sun 13 Dec, evening', 'evening', null))
      .mockResolvedValueOnce(final);
    const onSuccess = start('I want to visit a doctor next week');

    expect(await screen.findByText(TIME_QUESTION)).toBeInTheDocument();
    expect(screen.queryByText(DOCTOR_QUESTION)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Evening' }));
    expect(await screen.findByText(DOCTOR_QUESTION)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pediatrics' }));

    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(
        final,
        'I want to visit a doctor next week. Visit time: Evening. Doctor or specialty: Pediatrics'
      )
    );
  });

  it('does not ask when the booking link already chose the doctor', async () => {
    parse.mockResolvedValueOnce(NO_DOCTOR);
    const onSuccess = start('Next week in the morning', true);

    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(NO_DOCTOR, 'Next week in the morning')
    );
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
  });

  it('offers the specialties in Arabic on the Arabic page', async () => {
    useDevStore.getState().setLanguage('ar');
    parse.mockResolvedValueOnce(
      understood('الاثنين 7 ديسمبر إلى الأحد 13 ديسمبر، صباحًا', 'morning', null)
    );
    renderStep1();
    fireEvent.change(screen.getByLabelText('طلب حجز الموعد'), {
      target: { value: 'الأسبوع الجاي الصبح' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تحليل الطلب والمتابعة' }));

    expect(await screen.findByText(/^أي طبيب أو تخصص تفضّل؟/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'أمراض القلب والأوعية الدموية' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'أي طبيب يناسبني' })).toBeInTheDocument();
  });
});
