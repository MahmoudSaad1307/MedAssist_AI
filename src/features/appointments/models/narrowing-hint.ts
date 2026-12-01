import type { TimeOfDay } from './appointment';

/**
 * A tip in step 2 when the search is still wide open: all times of day, or all doctors.
 *
 * M1 can't ask the patient for what they left out (Mahmoud kept the contract without an extra follow_up field),
 * so the page suggests narrowing the search instead. From the contract's fields alone the page can't tell "didn't
 * say" from "any time is fine", so the wording only describes what is shown and never asks.
 */
export function narrowingHint(
  timeOfDay: TimeOfDay,
  doctorId: string | null,
  specialtyChosen: boolean,
  isAr: boolean
): string | null {
  const allTimes = timeOfDay === 'any';
  const allDoctors = !doctorId && !specialtyChosen;
  if (allTimes && allDoctors) {
    return isAr
      ? 'نعرض كل الأوقات وكل الأطباء. لتضييق المواعيد بالأعلى، اختر وقتًا من اليوم أو طبيبًا بالأسفل.'
      : 'Showing all times and all doctors. To narrow the times above, pick a time of day or a doctor below.';
  }
  if (allTimes) {
    return isAr
      ? 'نعرض كل أوقات اليوم. لتضييق المواعيد بالأعلى، اختر صباحًا أو بعد الظهر أو مساءً بالأسفل.'
      : 'Showing all times of day. To narrow the times above, pick morning, afternoon or evening below.';
  }
  if (allDoctors) {
    return isAr
      ? 'نعرض كل الأطباء. لعرض مواعيد طبيب واحد، اختره بالأسفل.'
      : "Showing all doctors. To see one doctor's times, pick the doctor below.";
  }
  return null;
}
