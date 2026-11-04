import type { FollowupCheckin, DoctorFollowupItem } from '../models/followup';

export const INITIAL_FOLLOWUP_CHECKIN: FollowupCheckin = {
  followup_id: 'fu_0001',
  visit_id: 'visit_0042',
  status: 'pending',
  questions: [
    {
      question_id: 'q1',
      text: 'How are you feeling compared to your last visit?',
      type: 'choice',
      choices: [
        { value: 'better', label: 'Better' },
        { value: 'same', label: 'The same' },
        { value: 'worse', label: 'Worse' },
      ],
    },
    {
      question_id: 'q2',
      text: 'Do you have any new or persisting symptoms to report?',
      type: 'free',
    },
  ],
};

export const INITIAL_DOCTOR_FOLLOWUPS: DoctorFollowupItem[] = [
  {
    followup_id: 'fu_0001',
    patient_id: 'pat_001',
    patient_name: 'Demo Patient One',
    answered_at: '2026-11-05T09:12:00+02:00',
    trend: 'worsening',
    flagged: true,
    flag_reason: 'Patient reports symptoms are worse',
    ai_summary: 'Patient says they feel worse and that pain continues at night.',
    approval_status: 'draft',
  },
  {
    followup_id: 'fu_0002',
    patient_id: 'pat_002',
    patient_name: 'Demo Patient Two',
    answered_at: '2026-11-05T08:30:00+02:00',
    trend: 'improving',
    flagged: false,
    flag_reason: null,
    ai_summary: 'Patient reports notable pain reduction following prescription adjustment.',
    approval_status: 'approved',
  },
  {
    followup_id: 'fu_0003',
    patient_id: 'pat_003',
    patient_name: 'Demo Patient Three',
    answered_at: '2026-11-04T16:45:00+02:00',
    trend: 'same',
    flagged: false,
    flag_reason: null,
    ai_summary: 'Patient reports steady baseline symptoms without acute escalation.',
    approval_status: 'draft',
  },
  {
    followup_id: 'fu_0004',
    patient_id: 'pat_004',
    patient_name: 'Demo Patient Four',
    answered_at: '2026-11-04T14:10:00+02:00',
    trend: 'worsening',
    flagged: true,
    flag_reason: 'Elevated pain score and persistent nocturnal coughing',
    ai_summary: 'Patient reports nighttime discomfort preventing adequate sleep.',
    approval_status: 'draft',
  },
];

