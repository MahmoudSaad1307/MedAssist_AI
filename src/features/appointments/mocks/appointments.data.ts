import type { Appointment, SlotItem } from '../models/appointment';

export const MOCK_DOCTORS = [
  { id: 'doc_003', name: 'د. طارق منصور التجريبي', specialty: 'الباطنة العامة' },
  { id: 'doc_004', name: 'د. سارة التجريبية', specialty: 'أمراض القلب' },
  { id: 'doc_005', name: 'د. أحمد حسن التجريبي', specialty: 'الغدد الصماء' },
];

export const MOCK_SLOTS: SlotItem[] = [
  // Day 1: Tuesday Nov 10, 2026
  {
    slot_id: 'slot_20261110_0900_doc_003',
    doctor_id: 'doc_003',
    doctor_name: 'د. طارق منصور التجريبي',
    start: '2026-11-10T09:00:00+02:00',
    end: '2026-11-10T09:30:00+02:00',
  },
  {
    slot_id: 'slot_20261110_1000_doc_003',
    doctor_id: 'doc_003',
    doctor_name: 'د. طارق منصور التجريبي',
    start: '2026-11-10T10:00:00+02:00',
    end: '2026-11-10T10:30:00+02:00',
  },
  {
    slot_id: 'slot_20261110_1400_doc_004',
    doctor_id: 'doc_004',
    doctor_name: 'د. سارة التجريبية',
    start: '2026-11-10T14:00:00+02:00',
    end: '2026-11-10T14:30:00+02:00',
  },
  {
    slot_id: 'slot_20261110_1500_doc_004',
    doctor_id: 'doc_004',
    doctor_name: 'د. سارة التجريبية',
    start: '2026-11-10T15:00:00+02:00',
    end: '2026-11-10T15:30:00+02:00',
  },

  // Day 2: Wednesday Nov 11, 2026
  {
    slot_id: 'slot_20261111_0930_doc_003',
    doctor_id: 'doc_003',
    doctor_name: 'د. طارق منصور التجريبي',
    start: '2026-11-11T09:30:00+02:00',
    end: '2026-11-11T10:00:00+02:00',
  },
  {
    slot_id: 'slot_20261111_1000_doc_003',
    doctor_id: 'doc_003',
    doctor_name: 'د. طارق منصور التجريبي',
    start: '2026-11-11T10:00:00+02:00',
    end: '2026-11-11T10:30:00+02:00',
  },
  {
    slot_id: 'slot_20261111_1800_doc_005',
    doctor_id: 'doc_005',
    doctor_name: 'د. أحمد حسن التجريبي',
    start: '2026-11-11T18:00:00+02:00',
    end: '2026-11-11T18:30:00+02:00',
  },

  // Day 3: Thursday Nov 12, 2026
  {
    slot_id: 'slot_20261112_1100_doc_004',
    doctor_id: 'doc_004',
    doctor_name: 'د. سارة التجريبية',
    start: '2026-11-12T11:00:00+02:00',
    end: '2026-11-12T11:30:00+02:00',
  },
  {
    slot_id: 'slot_20261112_1700_doc_005',
    doctor_id: 'doc_005',
    doctor_name: 'د. أحمد حسن التجريبي',
    start: '2026-11-12T17:00:00+02:00',
    end: '2026-11-12T17:30:00+02:00',
  },
];

export const INITIAL_APPOINTMENTS: Appointment[] = [
  {
    appointment_id: 'apt_0001',
    patient_id: 'pat_001',
    doctor_id: 'doc_003',
    doctor_name: 'د. طارق منصور التجريبي',
    start: '2026-11-10T09:00:00+02:00',
    end: '2026-11-10T09:30:00+02:00',
    status: 'booked',
    reminder_at: '2026-11-09T09:00:00+02:00',
  },
  {
    appointment_id: 'apt_0002',
    patient_id: 'pat_001',
    doctor_id: 'doc_004',
    doctor_name: 'د. سارة التجريبية',
    start: '2026-11-15T14:00:00+02:00',
    end: '2026-11-15T14:30:00+02:00',
    status: 'booked',
    reminder_at: '2026-11-14T14:00:00+02:00',
  },
  {
    appointment_id: 'apt_0003',
    patient_id: 'pat_001',
    doctor_id: 'doc_005',
    doctor_name: 'د. أحمد حسن التجريبي',
    start: '2026-10-25T11:00:00+02:00',
    end: '2026-10-25T11:30:00+02:00',
    status: 'completed',
    reminder_at: '2026-10-24T11:00:00+02:00',
  },
  {
    appointment_id: 'apt_0004',
    patient_id: 'pat_001',
    doctor_id: 'doc_003',
    doctor_name: 'د. طارق منصور التجريبي',
    start: '2026-10-18T09:00:00+02:00',
    end: '2026-10-18T09:30:00+02:00',
    status: 'cancelled',
    reminder_at: '2026-10-17T09:00:00+02:00',
  },
];

