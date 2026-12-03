import type { Appointment, ParseIntentResponse, SlotItem, SlotsRequest } from './appointment';
import { asSoonAsPossible } from './booking-chat';
import { addDays } from './clinic-dates';

/** "As soon as possible" when moving a visit: the 7 days starting on the visit's own day. */
const EARLIEST_DAYS = 7;

/** The visit's day. Contract times are always Egypt time ("2026-12-03T12:00:00+02:00"), so this is the clinic's day. */
export function visitDay(appointment: Pick<Appointment, 'start'>): string {
  return appointment.start.slice(0, 10);
}

/**
 * The M2 search for a new time: the days the patient asked for (M1), with the same doctor, starting no earlier than
 * the visit's own day, because a visit only moves later. "As soon as possible" searches the 7 days from the visit's
 * day. Null when every day asked for is before the visit.
 */
export function rescheduleSearch(
  result: ParseIntentResponse,
  appointment: Appointment
): SlotsRequest | null {
  const day = visitDay(appointment);
  const asked = asSoonAsPossible(result.summary_text)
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
