import type { SlotItem, TimeOfDay } from './appointment';

/**
 * The exact time the patient asked for, as minutes after midnight ("around 16:00" -> 960), or null.
 *
 * ⚠ The contract (api-contract.md M1) has no field for an exact time, and it must not change. So Mazen's service
 * writes the time into M1's summary_text as HH:MM (mazen/app/appointment_automation.py, describe_request), and the
 * page reads it back here, to offer that time first. Without a time, the slots simply stay earliest first.
 */
export function requestedMinutes(summaryText: string | null | undefined): number | null {
  const match = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(summaryText ?? '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** Minutes after midnight as HH:MM: 600 -> "10:00". */
export function clockText(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** The part of the day of a clock time, the same rule as Mazen's service: before 12:00, 12:00–17:00, from 17:00. */
export function partOfDay(minutes: number): Exclude<TimeOfDay, 'any'> {
  if (minutes < 12 * 60) return 'morning';
  if (minutes < 17 * 60) return 'afternoon';
  return 'evening';
}

/** Minutes after midnight of a slot's start. Contract times are always Egypt time: "2026-11-10T09:30:00+02:00". */
function startMinutes(slot: SlotItem): number {
  return Number(slot.start.slice(11, 13)) * 60 + Number(slot.start.slice(14, 16));
}

/** Only the given doctors' slots when doctorIds has any (a specialty with several doctors). */
function allowedSlots(slots: SlotItem[], doctorIds: string[] | null): SlotItem[] {
  return doctorIds && doctorIds.length > 0
    ? slots.filter((slot) => doctorIds.includes(slot.doctor_id))
    : slots;
}

/**
 * The free slot that starts exactly at the time the patient asked for, the earliest day first, or null when they
 * gave no exact time or that time isn't free.
 */
export function exactSlot(
  slots: SlotItem[],
  options: { preferredMinutes?: number | null; doctorIds?: string[] | null } = {}
): SlotItem | null {
  const { preferredMinutes = null, doctorIds = null } = options;
  if (preferredMinutes === null) return null;
  return (
    allowedSlots(slots, doctorIds).find((slot) => startMinutes(slot) === preferredMinutes) ?? null
  );
}

/**
 * The slots to offer first: the ones nearest the time the patient asked for, or else simply the earliest.
 * M2 already sorts by start, so slots just as near keep that order: the earliest day comes first.
 */
export function bestSlots(
  slots: SlotItem[],
  options: { preferredMinutes?: number | null; doctorIds?: string[] | null; count?: number } = {}
): SlotItem[] {
  const { preferredMinutes = null, doctorIds = null, count = 3 } = options;
  const allowed = allowedSlots(slots, doctorIds);
  if (preferredMinutes === null) return allowed.slice(0, count);
  return allowed
    .map((slot, order) => ({
      slot,
      order,
      distance: Math.abs(startMinutes(slot) - preferredMinutes),
    }))
    .sort((a, b) => a.distance - b.distance || a.order - b.order)
    .slice(0, count)
    .map(({ slot }) => slot);
}
