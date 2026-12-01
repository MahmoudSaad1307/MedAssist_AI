import { MOCK_DOCTORS_FULL, MOCK_SPECIALTIES } from '@/features/clinic/mocks/clinic.data';

/**
 * The doctors a patient can book, in both languages. The same list as the clinic pages, the team database
 * (db/migrations/003_clinic_platform.sql) and Mazen's service (mazen/app/doctors.py), so a doctor_id or a
 * specialty that M1 sends back can always be found here.
 */
export interface BookingDoctor {
  id: string;
  name_en: string;
  name_ar: string;
  specialty_id: string;
  specialty_en: string;
  specialty_ar: string;
}

export const BOOKING_DOCTORS: BookingDoctor[] = MOCK_DOCTORS_FULL.filter((doctor) => doctor.is_accepting_bookings).map(
  (doctor) => {
    const specialty = MOCK_SPECIALTIES.find((item) => item.specialty_id === doctor.specialty_id);
    return {
      id: doctor.doctor_id,
      name_en: doctor.full_name_en,
      name_ar: doctor.full_name,
      specialty_id: doctor.specialty_id,
      specialty_en: specialty?.name_en ?? doctor.specialty,
      specialty_ar: specialty?.name_ar ?? doctor.specialty,
    };
  }
);

const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}]/gu, '');

/**
 * The doctors with the specialty in M1's intent.specialty, e.g. "Cardiology" (the service sends the clinic's
 * English name). "Endocrinology" still finds "Endocrinology & Diabetes". Empty for null or a specialty nobody has.
 */
export function doctorsForSpecialty(specialty: string | null | undefined): BookingDoctor[] {
  const wanted = letters(specialty ?? '');
  if (!wanted) return [];
  return BOOKING_DOCTORS.filter((doctor) =>
    [doctor.specialty_en, doctor.specialty_ar].some((name) => {
      const known = letters(name);
      return known === wanted || (wanted.length >= 6 && (known.startsWith(wanted) || wanted.startsWith(known)));
    })
  );
}

export function findBookingDoctor(doctorId: string | null | undefined): BookingDoctor | undefined {
  return BOOKING_DOCTORS.find((doctor) => doctor.id === doctorId);
}

/** The doctor's name in the page's language, or undefined for a doctor this list doesn't know. */
export function bookingDoctorName(doctorId: string, isAr: boolean): string | undefined {
  const doctor = findBookingDoctor(doctorId);
  return doctor ? (isAr ? doctor.name_ar : doctor.name_en) : undefined;
}
