import { env } from '@/core/config/env';

/**
 * The clinic's date today, as YYYY-MM-DD, in the clinic's time zone (env.timezone: Africa/Cairo unless VITE_TIMEZONE
 * says otherwise), whatever the browser's own time zone. Contract times are Egypt time, so M1's "today" and the slot
 * searches count from Egypt's date. The UTC date is still yesterday between 00:00 and 02:00 in Cairo (03:00 in summer).
 */
export function clinicToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: env.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** A YYYY-MM-DD date moved by whole calendar days, so no time zone or clock change can shift it. */
export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year!, month! - 1, day! + days)).toISOString().slice(0, 10);
}
