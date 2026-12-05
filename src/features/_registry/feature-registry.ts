import {
  Users,
  Calendar,
  Bell,
  ClipboardList,
  Search,
  BookOpen,
  FileText,
} from 'lucide-react';
import type { FeatureConfig } from './types';

export const featureRegistry: FeatureConfig[] = [
  // ── Mahmoud: Patient Data, Summarization & Daily Briefing ──
  {
    id: 'patients',
    titleKey: 'nav.patients',
    descriptionKey: 'features.patients.description',
    icon: Users,
    section: 'care',
    owner: 'Mahmoud',
    status: 'mock',
    roles: ['patient', 'doctor', 'admin'],
    order: 0,
    routes: [
      {
        path: '',
        index: true,
        lazy: () => import('@/features/patients/pages/PatientsListPage'),
      },
      {
        path: 'briefing',
        roles: ['patient', 'doctor', 'admin'],
        lazy: () => import('@/features/patients/pages/DailyBriefingPage'),
      },
      {
        path: 'gateway',
        roles: ['patient', 'doctor', 'admin'],
        lazy: () => import('@/features/patients/pages/AutomationGatewayPage'),
      },
      {
        path: ':patientId',
        lazy: () => import('@/features/patients/pages/PatientDetailPage'),
      },
    ],
  },

  // ── Mazen: Appointments & Care ──
  {
    id: 'appointments',
    titleKey: 'nav.appointments',
    descriptionKey: 'features.appointments.description',
    icon: Calendar,
    section: 'care',
    owner: 'Mazen',
    status: 'mock',
    roles: ['patient', 'doctor', 'admin'],
    order: 1,
    routes: [
      {
        path: '',
        index: true,
        // The patient's own appointments (the admin's sidebar links here too). A doctor is sent to their dashboard.
        roles: ['patient', 'admin'],
        lazy: () => import('@/features/appointments/pages/MyAppointmentsPage'),
      },
      {
        path: 'book',
        roles: ['patient'],
        lazy: () => import('@/features/appointments/pages/BookAppointmentPage'),
      },
    ],
  },
  {
    id: 'reminders',
    titleKey: 'nav.reminders',
    descriptionKey: 'features.reminders.description',
    icon: Bell,
    section: 'care',
    owner: 'Mazen',
    status: 'mock',
    roles: ['patient'],
    order: 2,
    routes: [
      {
        path: '',
        index: true,
        lazy: () => import('@/features/reminders/pages/RemindersCenterPage'),
      },
      {
        path: 'preferences',
        lazy: () => import('@/features/reminders/pages/ReminderPreferencesPage'),
      },
    ],
  },
  {
    id: 'followups',
    titleKey: 'nav.followups',
    descriptionKey: 'features.followups.description',
    icon: ClipboardList,
    section: 'care',
    owner: 'Mazen',
    status: 'mock',
    roles: ['patient', 'doctor', 'admin'],
    order: 3,
    routes: [
      {
        path: '',
        index: true,
        roles: ['patient'],
        lazy: () => import('@/features/followups/pages/FollowupCheckinPage'),
      },
      {
        path: 'doctor',
        roles: ['doctor', 'admin'],
        lazy: () => import('@/features/followups/pages/DoctorFollowupsPage'),
      },
    ],
  },

  // ── Nourhan: Knowledge & Education ──
  {
    id: 'knowledge',
    titleKey: 'nav.knowledge',
    descriptionKey: 'features.knowledge.description',
    icon: Search,
    section: 'knowledge',
    owner: 'Nourhan',
    status: 'mock',
    roles: ['doctor', 'admin'],
    order: 4,
    routes: [
      {
        path: '',
        index: true,
        lazy: () => import('@/features/knowledge/pages/KnowledgeSearchPage'),
      },
      {
        path: 'documents',
        roles: ['admin'],
        lazy: () => import('@/features/knowledge/pages/DocumentsAdminPage'),
      },
    ],
  },
  {
    id: 'education',
    titleKey: 'nav.education',
    descriptionKey: 'features.education.description',
    icon: BookOpen,
    section: 'knowledge',
    owner: 'Nourhan',
    status: 'mock',
    roles: ['patient', 'doctor', 'admin'],
    order: 5,
    routes: [
      {
        path: '',
        index: true,
        lazy: () => import('@/features/education/pages/EducationLibraryPage'),
      },
      {
        path: ':contentId',
        lazy: () => import('@/features/education/pages/EducationDetailPage'),
      },
      {
        path: 'generate',
        roles: ['doctor', 'admin'],
        lazy: () => import('@/features/education/pages/GenerateContentPage'),
      },
      {
        path: 'review',
        roles: ['doctor'],
        lazy: () => import('@/features/education/pages/ReviewQueuePage'),
      },
    ],
  },

  // ── Marwan: Files & Lab Results ──
  {
    id: 'medical-records',
    titleKey: 'nav.medicalRecords',
    descriptionKey: 'features.medicalRecords.description',
    icon: FileText,
    section: 'care',
    owner: 'Marwan',
    status: 'mock',
    roles: ['doctor', 'admin'],
    order: 6,
    routes: [
      {
        path: '',
        index: true,
        lazy: () => import('@/features/medical-records/pages/MedicalDocumentsPage'),
      },
      {
        path: 'document/:documentId',
        lazy: () => import('@/features/medical-records/pages/DocumentDetailPage'),
      },
      {
        path: 'lab-review',
        lazy: () => import('@/features/medical-records/pages/LabReportReviewPage'),
      },
      {
        path: 'lab-explainer',
        lazy: () => import('@/features/medical-records/pages/LabReportExplainerPage'),
      },
    ],
  },
];

