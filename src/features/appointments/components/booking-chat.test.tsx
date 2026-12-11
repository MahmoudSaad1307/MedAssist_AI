import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { IntentForm } from './IntentForm';
import { appointmentsApi } from '../api/appointments.service';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import { MOCK_DOCTORS_FULL, MOCK_SPECIALTIES } from '@/features/clinic/mocks/clinic.data';
import { ApiError } from '@/core/api/api-error';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { FakeSpeechRecognition, lastRecognition } from '@/test/fake-speech-recognition';
import type { ParseIntentResponse, TimeOfDay } from '../models/appointment';

/** M1's answer. A specialty unless the test is about the doctor question. */
function understood(
  summary_text: string,
  time_of_day: TimeOfDay,
  specialty: string | null = 'Cardiology',
  dates: [string, string] = ['2026-12-06', '2026-12-06'],
  doctor_id: string | null = null
): ParseIntentResponse {
  return {
    intent: {
      action: 'book',
      date_from: dates[0],
      date_to: dates[1],
      time_of_day,
      doctor_id,
      specialty,
    },
    summary_text,
    confidence: 0.9,
  };
}

const WEEK: [string, string] = ['2026-12-07', '2026-12-13'];
const TIME_ONLY = understood(
  'Any day: Thu 3 Dec to Wed 9 Dec, evening, around 22:00',
  'evening',
  'Cardiology',
  ['2026-12-03', '2026-12-09']
);
const NEXT_WEEK = understood('Mon 7 Dec to Sun 13 Dec, any time', 'any', 'Cardiology', WEEK);
const NO_DOCTOR = understood('Mon 7 Dec to Sun 13 Dec, morning', 'morning', null, WEEK);
const SUNDAY = understood('Sun 6 Dec, any time', 'any');
const EARLIEST = understood('As soon as possible: Wed 2 Dec to Tue 8 Dec, any time', 'any', null, [
  '2026-12-02',
  '2026-12-08',
]);
const NOT_UNDERSTOOD = new ApiError(
  422,
  'INTENT_NOT_UNDERSTOOD',
  'No date or time found in the text'
);
const DAY_QUESTION = /Which day would you like to come\?/;
const TIME_QUESTION = /What time of day suits you\?/;
const DOCTOR_QUESTION = /Which doctor or specialty would you like\?/;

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

// The examples are early December 2026: the clinic's date is pinned before them, since a day that has passed is refused.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T08:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('Step 1 goes on as a conversation when the first message leaves out the day or the time', () => {
  beforeEach(() => {
    usePreferencesStore.getState().setLanguage('en');
    vi.spyOn(clinicApi, 'getDoctors').mockResolvedValue(MOCK_DOCTORS_FULL);
    vi.spyOn(clinicApi, 'getSpecialties').mockResolvedValue(MOCK_SPECIALTIES);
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

  it('says back what it understood, asks which day, and M1 reads the answer with the first message', async () => {
    const final = understood('Sun 6 Dec, evening, around 22:00', 'evening');
    parse.mockResolvedValueOnce(TIME_ONLY).mockResolvedValueOnce(final);
    const onSuccess = start('I want to book with a doctor at 10 pm');

    const log = await screen.findByRole('log', { name: 'Conversation' });
    expect(
      await within(log).findByText(
        /^Got it, around 22:00, with a Cardiology doctor\. Which day would you like to come\?/
      )
    ).toBeInTheDocument();
    expect(within(log).getByText('I want to book with a doctor at 10 pm')).toBeInTheDocument();
    expect(screen.getByLabelText('Your answer')).toHaveFocus();

    await answer('Sunday');
    const request = 'I want to book with a doctor at 10 pm. Visit day: Sunday';
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(final, request));
    expect(sentTexts()).toEqual(['I want to book with a doctor at 10 pm', request]);
  });

  it('refuses a day that has passed at once, keeps the time, and never goes on with it', async () => {
    vi.setSystemTime(new Date('2026-12-11T08:00:00Z')); // Friday 11 December
    const final = understood('Sun 13 Dec, evening', 'evening', 'Cardiology', ['2026-12-13', '2026-12-13']);
    parse
      .mockResolvedValueOnce(understood('Thu 10 Dec, evening', 'evening', 'Cardiology', ['2026-12-10', '2026-12-10']))
      .mockResolvedValueOnce(final);
    const onSuccess = start('10 dec in the evening');

    expect(
      await screen.findByText(
        /^Thursday 10 December has already passed, so I can only look from today on\. Which day would you like to come\?/
      )
    ).toBeInTheDocument();
    expect(onSuccess).not.toHaveBeenCalled();

    await answer('Sunday');
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(final, 'Visit time: in the evening. Visit day: Sunday'));
  });

  it('asks the time of day when only a day was given, and a quick answer works too', async () => {
    const final = understood('Mon 7 Dec to Sun 13 Dec, evening', 'evening', 'Cardiology', WEEK);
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
    expect(onSuccess).toHaveBeenCalledWith(NEXT_WEEK, 'I want to visit a doctor next week');
    expect(parse).toHaveBeenCalledOnce();
  });

  it('typing "not sure" works like "Any … is fine", for every question', async () => {
    const week = understood('Mon 7 Dec to Sun 13 Dec, any time', 'any', null, WEEK);
    parse.mockResolvedValueOnce(week);
    const onSuccess = start('I want to visit a doctor next week');

    await answer('hmm, not sure');
    expect(
      await screen.findByText(
        /^No problem, I'll look at all times of day\. Which doctor or specialty would you like\?/
      )
    ).toBeInTheDocument();
    await answer('whatever');
    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(week, 'I want to visit a doctor next week')
    );
    expect(parse).toHaveBeenCalledOnce();
  });

  it('"not sure" before anything was understood means the earliest free times, and no day or time questions', async () => {
    parse.mockRejectedValueOnce(NOT_UNDERSTOOD).mockResolvedValueOnce(EARLIEST);
    const onSuccess = start('I want to see a doctor');

    expect(await screen.findByText(/^When would you like to come\?/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await answer('hmm, not sure');
    expect(
      await screen.findByText(
        /^No problem, I'll look for the earliest free times\. Which doctor or specialty would you like\?/
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(TIME_QUESTION)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Any doctor is fine' }));
    const request = 'I want to see a doctor. When: As soon as possible';
    expect(onSuccess).toHaveBeenCalledWith(EARLIEST, request);
    expect(sentTexts()).toEqual(['I want to see a doctor', request]);
  });

  it('an answer with nothing in it ("potato") is asked again clearly, in other words the second time', async () => {
    parse
      .mockRejectedValueOnce(NOT_UNDERSTOOD)
      .mockRejectedValueOnce(NOT_UNDERSTOOD)
      .mockRejectedValueOnce(NOT_UNDERSTOOD)
      .mockResolvedValueOnce(SUNDAY);
    const onSuccess = start('I want to see a doctor.');

    await answer('potato');
    expect(
      await screen.findByText(
        /^Sorry, I didn't understand "⁨potato⁩"\. When would you like to come\?/
      )
    ).toBeInTheDocument();
    await answer('banana');
    expect(
      await screen.findByText(/^"⁨banana⁩" doesn't tell me when you'd like to come\./)
    ).toBeInTheDocument();
    await answer('Sunday');
    expect(
      await screen.findByText(
        /^(Got it|Great), Sunday 6 December, with a Cardiology doctor\. What time of day suits you\?/
      )
    ).toBeInTheDocument();
    await answer('not sure');

    // The unclear answers are not part of the request M1 reads next.
    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(SUNDAY, 'I want to see a doctor. When: Sunday')
    );
    expect(sentTexts()).toEqual([
      'I want to see a doctor.',
      'I want to see a doctor. When: potato',
      'I want to see a doctor. When: banana',
      'I want to see a doctor. When: Sunday',
    ]);
  });

  it('asks the time again after an answer with no time in it', async () => {
    const final = understood('Mon 7 Dec to Sun 13 Dec, evening', 'evening', 'Cardiology', WEEK);
    parse
      .mockResolvedValueOnce(NEXT_WEEK)
      .mockResolvedValueOnce(NEXT_WEEK)
      .mockResolvedValueOnce(final);
    const onSuccess = start('I want to visit a doctor next week');

    await answer('potato');
    expect(
      await screen.findByText(/^Sorry, I couldn't find a time in "⁨potato⁩"\./)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Evening' }));

    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(
        final,
        'I want to visit a doctor next week. Visit time: Evening'
      )
    );
    expect(sentTexts()[1]).toBe('I want to visit a doctor next week. Visit time: potato');
  });

  it('takes an answer to another question, then asks the open one again without "sorry"', async () => {
    const week = understood('Mon 7 Dec to Sun 13 Dec, any time', 'any', null, WEEK);
    const withSarah = understood(
      'Mon 7 Dec to Sun 13 Dec, any time, with Dr. Sarah El-Masry',
      'any',
      null,
      WEEK,
      'doc_004'
    );
    const final = understood(
      'Mon 7 Dec to Sun 13 Dec, morning, with Dr. Sarah El-Masry',
      'morning',
      null,
      WEEK,
      'doc_004'
    );
    parse.mockResolvedValueOnce(week).mockResolvedValueOnce(withSarah).mockResolvedValueOnce(final);
    const onSuccess = start('I want to visit a doctor next week');

    await answer('with Dr. Sarah');
    expect(
      await screen.findByText(
        /^(Got it|Great), with Dr\. Sarah El-Masry\. What time of day suits you\?/
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/Sorry/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Morning' }));

    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(
        final,
        'I want to visit a doctor next week. Visit time: with Dr. Sarah. Visit time: Morning'
      )
    );
  });

  it('a first message with "any time" is not asked about the time', async () => {
    parse.mockResolvedValueOnce(NEXT_WEEK);
    const onSuccess = start('Next week, any time');

    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(NEXT_WEEK, 'Next week, any time'));
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
  });

  it('a first message with no day, no time and no preference goes to the earliest free times', async () => {
    parse.mockRejectedValueOnce(NOT_UNDERSTOOD).mockResolvedValueOnce(EARLIEST);
    start('I want to see a doctor whenever');

    expect(
      await screen.findByText(
        /^No problem, I'll look for the earliest free times\. Which doctor or specialty would you like\?/
      )
    ).toBeInTheDocument();
    expect(sentTexts()).toEqual([
      'I want to see a doctor whenever',
      'I want to see a doctor whenever. When: As soon as possible',
    ]);
  });

  it('a very long first message never crowds out the answers', async () => {
    // As in the screenshot: a first message near 300 characters with no day or time, then a quick answer.
    const longFirst = 'qwertyuiop'.repeat(29);
    parse
      .mockRejectedValueOnce(NOT_UNDERSTOOD)
      .mockResolvedValueOnce(
        understood('Mon 7 Dec to Sun 13 Dec, evening', 'evening', 'Cardiology', WEEK)
      );
    const onSuccess = start(longFirst);

    fireEvent.click(await screen.findByRole('button', { name: 'Next week' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    const sent = sentTexts()[1]!;
    expect(sent.length).toBeLessThanOrEqual(300);
    expect(sent.endsWith('… When: Next week')).toBe(true);
  });

  it('"Change my request" goes back to the request box with everything said so far', async () => {
    parse.mockRejectedValueOnce(NOT_UNDERSTOOD).mockResolvedValueOnce(SUNDAY);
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
    usePreferencesStore.getState().setLanguage('ar');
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

    expect(
      await screen.findByText(
        /^حسنًا، حوالي الساعة 22:00، مع طبيب أمراض القلب والأوعية الدموية\. في أي يوم تحب أن تحضر؟/
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'أي يوم يناسبني' })).toBeInTheDocument();
    await answer('الأحد', 'ردك', 'إرسال');
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(sentTexts()[1]).toBe('عايز أحجز الساعة 10 بالليل. يوم الزيارة: الأحد');
  });

  it('"مش عارف" on the Arabic page means the earliest free times too', async () => {
    usePreferencesStore.getState().setLanguage('ar');
    parse.mockRejectedValueOnce(NOT_UNDERSTOOD).mockResolvedValueOnce(EARLIEST);
    renderStep1();
    fireEvent.change(screen.getByLabelText('طلب حجز الموعد'), {
      target: { value: 'عايز أشوف دكتور' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تحليل الطلب والمتابعة' }));

    await answer('مش عارف', 'ردك', 'إرسال');
    expect(
      await screen.findByText(
        /^لا مشكلة، سأبحث لك عن أقرب المواعيد المتاحة\. أي طبيب أو تخصص تفضّل؟/
      )
    ).toBeInTheDocument();
    expect(sentTexts()[1]).toBe('عايز أشوف دكتور. الموعد: في أقرب وقت');
  });
});

describe('Step 1 also asks for a doctor or specialty when the request names neither', () => {
  beforeEach(() => {
    usePreferencesStore.getState().setLanguage('en');
    vi.spyOn(clinicApi, 'getDoctors').mockResolvedValue(MOCK_DOCTORS_FULL);
    vi.spyOn(clinicApi, 'getSpecialties').mockResolvedValue(MOCK_SPECIALTIES);
    parse = vi.spyOn(appointmentsApi, 'parseIntent');
  });
  afterEach(() => vi.restoreAllMocks());

  it("asks last, with the clinic's specialties, and M1 reads the specialty picked", async () => {
    const cardiology = understood(
      'Mon 7 Dec to Sun 13 Dec, morning, Cardiology',
      'morning',
      'Cardiology',
      WEEK
    );
    parse.mockResolvedValueOnce(NO_DOCTOR).mockResolvedValueOnce(cardiology);
    const onSuccess = start('Next week in the morning');

    expect(
      await screen.findByText(
        /^Got it, Monday 7 December to Sunday 13 December, in the morning\. Which doctor or specialty would you like\?/
      )
    ).toBeInTheDocument();
    const answers = within(screen.getByRole('group', { name: 'Quick answers' }));
    await waitFor(() =>
      expect(answers.getAllByRole('button').map((button) => button.textContent)).toEqual([
        'Internal Medicine',
        'Cardiology',
        'Endocrinology & Diabetes',
        'Pulmonology',
        'Pediatrics',
        'Any doctor is fine',
      ])
    );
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

  it('a doctor we don\'t have is asked about again, and "any doctor" then ends it without asking M1', async () => {
    parse.mockResolvedValueOnce(NO_DOCTOR).mockResolvedValueOnce(NO_DOCTOR);
    const onSuccess = start('Next week in the morning');

    await answer('Dr. House');
    expect(
      await screen.findByText(
        /^Sorry, I couldn't match "⁨Dr\. House⁩" to one of our doctors or specialties\./
      )
    ).toBeInTheDocument();
    await answer('any doctor');
    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(NO_DOCTOR, 'Next week in the morning')
    );
    expect(parse).toHaveBeenCalledTimes(2);
  });

  it('"Any doctor is fine" keeps what M1 understood, without asking M1 again', async () => {
    parse.mockResolvedValueOnce(NO_DOCTOR);
    const onSuccess = start('Next week in the morning');

    fireEvent.click(await screen.findByRole('button', { name: 'Any doctor is fine' }));
    expect(onSuccess).toHaveBeenCalledWith(NO_DOCTOR, 'Next week in the morning');
    expect(parse).toHaveBeenCalledOnce();
  });

  it('asks after the time, one question at a time', async () => {
    const final = understood(
      'Mon 7 Dec to Sun 13 Dec, evening, Pediatrics',
      'evening',
      'Pediatrics',
      WEEK
    );
    parse
      .mockResolvedValueOnce(understood('Mon 7 Dec to Sun 13 Dec, any time', 'any', null, WEEK))
      .mockResolvedValueOnce(understood('Mon 7 Dec to Sun 13 Dec, evening', 'evening', null, WEEK))
      .mockResolvedValueOnce(final);
    const onSuccess = start('I want to visit a doctor next week');

    expect(await screen.findByText(TIME_QUESTION)).toBeInTheDocument();
    expect(screen.queryByText(DOCTOR_QUESTION)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Evening' }));
    expect(
      await screen.findByText(
        /^(Got it|Great), in the evening\. Which doctor or specialty would you like\?/
      )
    ).toBeInTheDocument();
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
    usePreferencesStore.getState().setLanguage('ar');
    parse.mockResolvedValueOnce(
      understood('الاثنين 7 ديسمبر إلى الأحد 13 ديسمبر، صباحًا', 'morning', null, WEEK)
    );
    renderStep1();
    fireEvent.change(screen.getByLabelText('طلب حجز الموعد'), {
      target: { value: 'الأسبوع الجاي الصبح' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تحليل الطلب والمتابعة' }));

    expect(await screen.findByText(/أي طبيب أو تخصص تفضّل؟/)).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'أمراض القلب والأوعية الدموية' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'أي طبيب يناسبني' })).toBeInTheDocument();
  });
});
