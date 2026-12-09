import { useQuery } from '@tanstack/react-query';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import type { DoctorProfile, Specialty } from '@/features/clinic/mocks/clinic.data';

/**
 * The doctors a patient can book, in both languages, fetched live from /api/doctors & /api/specialties.
 */
export interface BookingDoctor {
  id: string;
  name_en: string;
  name_ar: string;
  specialty_id: string;
  specialty_en: string;
  specialty_ar: string;
}

export function mapClinicDoctorsToBookingDoctors(
  doctors: DoctorProfile[],
  specialties: Specialty[]
): BookingDoctor[] {
  return doctors
    .filter((doctor) => doctor.is_accepting_bookings)
    .map((doctor) => {
      const specialty = specialties.find((item) => item.specialty_id === doctor.specialty_id);
      return {
        id: doctor.doctor_id,
        name_en: doctor.full_name_en,
        name_ar: doctor.full_name,
        specialty_id: doctor.specialty_id,
        specialty_en: specialty?.name_en ?? doctor.specialty,
        specialty_ar: specialty?.name_ar ?? doctor.specialty,
      };
    });
}

export function useBookingDoctors() {
  return useQuery({
    queryKey: ['clinic', 'booking-doctors'] as const,
    queryFn: async () => {
      const [doctors, specialties] = await Promise.all([
        clinicApi.getDoctors(),
        clinicApi.getSpecialties(),
      ]);
      return mapClinicDoctorsToBookingDoctors(doctors, specialties);
    },
    staleTime: 5 * 60 * 1000,
  });
}

const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}]/gu, '');

/**
 * The doctors with the specialty in M1's intent.specialty, e.g. "Cardiology".
 * Empty for null or a specialty nobody has.
 */
export function doctorsForSpecialty(
  specialty: string | null | undefined,
  doctors: BookingDoctor[] = []
): BookingDoctor[] {
  const wanted = letters(specialty ?? '');
  if (!wanted) return [];
  return doctors.filter((doctor) =>
    [doctor.specialty_en, doctor.specialty_ar].some((name) => {
      const known = letters(name);
      return known === wanted || (wanted.length >= 6 && (known.startsWith(wanted) || wanted.startsWith(known)));
    })
  );
}

export function findBookingDoctor(
  doctorId: string | null | undefined,
  doctors: BookingDoctor[] = []
): BookingDoctor | undefined {
  return doctors.find((doctor) => doctor.id === doctorId);
}

/** The doctor's name in the page's language, or undefined for a doctor this list doesn't know. */
export function bookingDoctorName(
  doctorId: string,
  isAr: boolean,
  doctors: BookingDoctor[] = []
): string | undefined {
  const doctor = findBookingDoctor(doctorId, doctors);
  return doctor ? (isAr ? doctor.name_ar : doctor.name_en) : undefined;
}
