import { describe, it, expect } from 'vitest';
import { MOCK_DOCTORS_FULL, MOCK_SPECIALTIES } from '@/features/clinic/mocks/clinic.data';
import {
  bookingDoctorName,
  doctorsForSpecialty,
  mapClinicDoctorsToBookingDoctors,
} from './doctor-directory';

const TEST_BOOKING_DOCTORS = mapClinicDoctorsToBookingDoctors(MOCK_DOCTORS_FULL, MOCK_SPECIALTIES);

describe('mapClinicDoctorsToBookingDoctors: the doctors on the booking form', () => {
  it('maps clinic doctors accepting bookings cleanly', () => {
    expect(TEST_BOOKING_DOCTORS.map((d) => [d.id, d.name_en, d.specialty_en])).toEqual([
      ['doc_003', 'Dr. Tarek Mansour', 'Internal Medicine'],
      ['doc_004', 'Dr. Sarah El-Masry', 'Cardiology'],
      ['doc_005', 'Dr. Ahmed Hassan', 'Endocrinology & Diabetes'],
      ['doc_006', 'Dr. Nada Abdelrahman', 'Pulmonology'],
      ['doc_007', 'Dr. Karim Farouk', 'Pediatrics'],
    ]);
  });

  it('give the name in the page language', () => {
    expect(bookingDoctorName('doc_004', false, TEST_BOOKING_DOCTORS)).toBe('Dr. Sarah El-Masry');
    expect(bookingDoctorName('doc_004', true, TEST_BOOKING_DOCTORS)).toBe('د. سارة المصري');
    expect(bookingDoctorName('doc_999', true, TEST_BOOKING_DOCTORS)).toBeUndefined();
  });
});

describe('doctorsForSpecialty: M1 intent.specialty -> doctors', () => {
  it('finds the doctor for the clinic’s specialty name', () => {
    expect(doctorsForSpecialty('Cardiology', TEST_BOOKING_DOCTORS).map((d) => d.id)).toEqual(['doc_004']);
    expect(doctorsForSpecialty('Pediatrics', TEST_BOOKING_DOCTORS).map((d) => d.id)).toEqual(['doc_007']);
  });

  it('accepts other spellings of the same specialty', () => {
    expect(doctorsForSpecialty('cardiology', TEST_BOOKING_DOCTORS).map((d) => d.id)).toEqual(['doc_004']);
    expect(doctorsForSpecialty('Endocrinology', TEST_BOOKING_DOCTORS).map((d) => d.id)).toEqual(['doc_005']);
    expect(doctorsForSpecialty('أمراض القلب والأوعية الدموية', TEST_BOOKING_DOCTORS).map((d) => d.id)).toEqual(['doc_004']);
  });

  it('finds nobody for no specialty or one the clinic doesn’t have', () => {
    expect(doctorsForSpecialty(null, TEST_BOOKING_DOCTORS)).toEqual([]);
    expect(doctorsForSpecialty('Dermatology', TEST_BOOKING_DOCTORS)).toEqual([]);
  });
});
