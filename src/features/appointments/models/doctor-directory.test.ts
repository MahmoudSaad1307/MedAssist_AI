import { describe, it, expect } from 'vitest';
import { BOOKING_DOCTORS, bookingDoctorName, doctorsForSpecialty } from './doctor-directory';

describe('BOOKING_DOCTORS: the doctors on the booking form', () => {
  it('are the same doctors and specialties as Mazen’s service (mazen/app/doctors.py)', () => {
    expect(BOOKING_DOCTORS.map((d) => [d.id, d.name_en, d.specialty_en])).toEqual([
      ['doc_003', 'Dr. Tarek Mansour', 'Internal Medicine'],
      ['doc_004', 'Dr. Sarah El-Masry', 'Cardiology'],
      ['doc_005', 'Dr. Ahmed Hassan', 'Endocrinology & Diabetes'],
      ['doc_006', 'Dr. Nada Abdelrahman', 'Pulmonology'],
      ['doc_007', 'Dr. Karim Farouk', 'Pediatrics'],
    ]);
  });

  it('give the name in the page language', () => {
    expect(bookingDoctorName('doc_004', false)).toBe('Dr. Sarah El-Masry');
    expect(bookingDoctorName('doc_004', true)).toBe('د. سارة المصري');
    expect(bookingDoctorName('doc_999', true)).toBeUndefined();
  });
});

describe('doctorsForSpecialty: M1 intent.specialty -> doctors', () => {
  it('finds the doctor for the clinic’s specialty name', () => {
    expect(doctorsForSpecialty('Cardiology').map((d) => d.id)).toEqual(['doc_004']);
    expect(doctorsForSpecialty('Pediatrics').map((d) => d.id)).toEqual(['doc_007']);
  });

  it('accepts other spellings of the same specialty', () => {
    expect(doctorsForSpecialty('cardiology').map((d) => d.id)).toEqual(['doc_004']);
    expect(doctorsForSpecialty('Endocrinology').map((d) => d.id)).toEqual(['doc_005']);
    expect(doctorsForSpecialty('أمراض القلب والأوعية الدموية').map((d) => d.id)).toEqual(['doc_004']);
  });

  it('finds nobody for no specialty or one the clinic doesn’t have', () => {
    expect(doctorsForSpecialty(null)).toEqual([]);
    expect(doctorsForSpecialty('Dermatology')).toEqual([]);
  });
});
