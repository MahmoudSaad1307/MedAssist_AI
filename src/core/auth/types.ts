export type UserRole = 'patient' | 'doctor' | 'admin';

export interface AuthUser {
  user_id: string;
  email: string;
  phone?: string | null;
  full_name: string;
  role: UserRole;
  patient_id?: string | null;
  doctor_id?: string | null;
  preferred_language: 'ar' | 'en';
  avatar_url?: string | null;
}

export interface RegisterPayload {
  full_name: string;
  email: string;
  password: string;
  phone?: string;
  date_of_birth: string;
  gender: 'male' | 'female' | 'other';
  address?: string;
  preferred_language?: 'ar' | 'en';
}
