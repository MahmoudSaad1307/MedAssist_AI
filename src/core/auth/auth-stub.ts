export type UserRole = 'patient' | 'doctor' | 'admin';

export interface UserProfile {
  id: string;
  name: string;
  role: UserRole;
  email: string;
}

export const STUB_PROFILES: Record<UserRole, UserProfile> = {
  patient: {
    id: 'pat_001',
    name: 'Demo Patient One',
    role: 'patient',
    email: 'patient@demo.medassist.local',
  },
  doctor: {
    id: 'doc_003',
    name: 'Dr. Demo Sample',
    role: 'doctor',
    email: 'dr.sample@demo.medassist.local',
  },
  admin: {
    id: 'adm_001',
    name: 'System Administrator',
    role: 'admin',
    email: 'admin@demo.medassist.local',
  },
};

