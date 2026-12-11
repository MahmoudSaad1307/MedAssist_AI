import type { Appointment, ParseIntentResponse, SlotItem, SlotsRequest } from './appointment';
import { asSoonAsPossible, noDayGiven } from './booking-chat';
import { requestedMinutes } from './best-slots';
import { addDays } from './clinic-dates';

/** "As soon as possible" when moving a visit: the 7 days starting on the visit's own day. */
const EARLIEST_DAYS = 7;

/** The visit's day. Contract times are always Egypt time ("2026-12-03T12:00:00+02:00"), so this is the clinic's day. */
export function visitDay(appointment: Pick<Appointment, 'start'>): string {
  return appointment.start.slice(0, 10);
}

/** The visit's start in minutes after midnight, Egypt time: "2026-12-05T09:30:00+02:00" -> 570. */
function visitMinutes(appointment: Pick<Appointment, 'start'>): number {
  return Number(appointment.start.slice(11, 13)) * 60 + Number(appointment.start.slice(14, 16));
}

/** The first day a visit can move to: its own day, or today when the visit's day has passed. */
function earliestDay(appointment: Pick<Appointment, 'start'>, today: string): string {
  const day = visitDay(appointment);
  return day < today ? today : day;
}

/**
 * What M1 read, kept to the visit's day and later (and today and later), since a visit only moves later: "next week"
 * from the visit's day.
 * 'before' when every day asked for is before the visit, or it is the visit's own day at an exact time no later than
 * the visit, so the conversation says so at once instead of taking it. "As soon as possible" and "any day" name no
 * day: they search from the visit's day (rescheduleSearch).
 */
export function fromVisitOn(
  result: ParseIntentResponse,
  appointment: Pick<Appointment, 'start'>,
  today: string
): ParseIntentResponse | 'before' {
  if (asSoonAsPossible(result.summary_text) || noDayGiven(result.summary_text)) return result;
  const day = visitDay(appointment);
  const { date_from, date_to } = result.intent;
  if (date_to < day) return 'before';
  const minutes = requestedMinutes(result.summary_text);
  if (date_from === day && date_to === day && minutes !== null && minutes <= visitMinutes(appointment)) {
    return 'before';
  }
  const earliest = earliestDay(appointment, today);
  return date_from < earliest ? { ...result, intent: { ...result.intent, date_from: earliest } } : result;
}

/**
 * The M2 search for a new time: the days the patient asked for (M1), with the same doctor, starting no earlier than
 * the visit's own day, because a visit only moves later. "As soon as possible" and "any day" search the 7 days from
 * the visit's day (M1's own "any day" starts tomorrow, which may all be before the visit). Null when every day asked
 * for is before the visit. Never before today either, when the visit's own day has passed.
 */
export function rescheduleSearch(
  result: ParseIntentResponse,
  appointment: Appointment,
  today: string
): SlotsRequest | null {
  const day = earliestDay(appointment, today);
  const asked =
    asSoonAsPossible(result.summary_text) || noDayGiven(result.summary_text)
      ? { from: day, to: addDays(day, EARLIEST_DAYS - 1) }
    : { from: result.intent.date_from, to: result.intent.date_to };
  const from = asked.from < day ? day : asked.from;
  if (asked.to < from) return null;
  return {
    date_from: from,
    date_to: asked.to,
    time_of_day: result.intent.time_of_day,
    doctor_id: appointment.doctor_id,
  };
}

/**
 * Whether the visit can move to this free slot: it starts after the visit (a visit only moves later), and the patient
 * has no other booked visit at that time. M2 already leaves out slots that someone has booked.
 */
export function canMoveTo(slot: SlotItem, appointment: Appointment, others: Appointment[]): boolean {
  const start = Date.parse(slot.start);
  const end = Date.parse(slot.end);
  if (start <= Date.parse(appointment.start)) return false;
  return !others.some(
    (other) =>
      other.appointment_id !== appointment.appointment_id &&
      other.status === 'booked' &&
      start < Date.parse(other.end) &&
      end > Date.parse(other.start)
  );
}
