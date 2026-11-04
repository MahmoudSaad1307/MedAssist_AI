import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { UserRole } from '@/core/auth/auth-stub';

export type FeatureStatus = 'mock' | 'live';
export type FeatureSection = 'care' | 'knowledge' | 'coming-soon';

export interface FeatureRoute {
  path: string;
  lazy: () => Promise<{ default: ComponentType }>;
  index?: boolean;
  roles?: UserRole[];
}

export interface FeatureConfig {
  /** Feature unique ID (e.g., 'appointments') */
  id: string;
  /** Translation key for title */
  titleKey: string;
  /** Translation key for short description */
  descriptionKey: string;
  /** Lucide icon */
  icon: LucideIcon;
  /** Section grouping for sidebar and home hub */
  section: FeatureSection;
  /** Owner teammate */
  owner: string;
  /** Feature live status */
  status: FeatureStatus;
  /** Allowed roles (empty = all roles) */
  roles: UserRole[];
  /** Sub-routes */
  routes: FeatureRoute[];
  /** Order in the list */
  order: number;
}

