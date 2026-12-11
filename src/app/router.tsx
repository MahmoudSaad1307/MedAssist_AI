import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import { AppShell } from './layout/AppShell';
import { PublicLayout } from './layout/PublicLayout';
import { AuthLayout } from './layout/AuthLayout';
import { RootErrorBoundary } from './error/RootErrorBoundary';
import { RouteErrorBoundary } from './error/RouteErrorBoundary';
import { NotFoundPage } from './error/NotFoundPage';
import { ProtectedRoute } from '@/core/auth/ProtectedRoute';
import { featureRegistry } from '@/features/_registry';

// Dynamic route construction from feature registry (protected by role if specified)
const featureRoutes: RouteObject[] = featureRegistry
  .filter((f) => f.id !== 'education')
  .flatMap((feature) =>
    feature.routes.map((route) => {
      const fullPath = route.index ? feature.id : `${feature.id}/${route.path}`;
      const allowedRoles = route.roles ?? (feature.roles.length > 0 ? feature.roles : undefined);

      return {
        path: fullPath,
        lazy: async () => {
          const mod = await route.lazy();
          const Component = mod.default;
          return {
            Component: () => (
              <ProtectedRoute allowedRoles={allowedRoles}>
                <Component />
              </ProtectedRoute>
            ),
          };
        },
        errorElement: <RouteErrorBoundary />,
      };
    })
  );

const hydrateFallback = (
  <div className="flex min-h-screen items-center justify-center bg-[var(--surface-page)]">
    <div className="h-8 w-8 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
  </div>
);

export const router = createBrowserRouter([
  // ── 1. Public Clinic Storefront ──
  {
    path: '/',
    element: <PublicLayout />,
    hydrateFallbackElement: hydrateFallback,
    errorElement: <RootErrorBoundary />,
    children: [
      {
        index: true,
        lazy: async () => ({ Component: (await import('@/features/clinic-public/pages/LandingPage')).default }),
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'specialties',
        lazy: async () => ({ Component: (await import('@/features/clinic-public/pages/SpecialtiesPage')).default }),
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'doctors',
        lazy: async () => ({ Component: (await import('@/features/doctors/pages/DoctorsDirectoryPage')).default }),
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'doctors/:doctorId',
        lazy: async () => ({ Component: (await import('@/features/doctors/pages/DoctorProfilePage')).default }),
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'contact',
        lazy: async () => ({ Component: (await import('@/features/clinic-public/pages/ContactPage')).default }),
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'search',
        lazy: async () => ({ Component: (await import('@/features/search/pages/SearchResultsPage')).default }),
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'education',
        lazy: async () => ({ Component: (await import('@/features/education/pages/EducationLibraryPage')).default }),
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'education/:contentId',
        lazy: async () => ({ Component: (await import('@/features/education/pages/EducationDetailPage')).default }),
        errorElement: <RouteErrorBoundary />,
      },
    ],
  },

  // ── 2. Authentication Routes ──
  {
    element: <AuthLayout />,
    hydrateFallbackElement: hydrateFallback,
    errorElement: <RootErrorBoundary />,
    children: [
      {
        path: 'login',
        lazy: async () => ({ Component: (await import('@/features/auth/pages/LoginPage')).default }),
      },
      {
        path: 'register',
        lazy: async () => ({ Component: (await import('@/features/auth/pages/RegisterPage')).default }),
      },
      {
        path: 'forgot-password',
        lazy: async () => ({ Component: (await import('@/features/auth/pages/ForgotPasswordPage')).default }),
      },
    ],
  },

  // ── 2b. Hidden Password + TOTP Internal Operations Console ──
  {
    path: '/internal',
    lazy: async () => ({ Component: (await import('@/internal/InternalConsoleRoute')).default }),
    errorElement: <RootErrorBoundary />,
  },

  // ── 3. Authenticated Clinic Portals (Patient, Doctor, Admin) ──
  {
    element: (
      <ProtectedRoute>
        <AppShell />
      </ProtectedRoute>
    ),
    hydrateFallbackElement: hydrateFallback,
    errorElement: <RootErrorBoundary />,
    children: [
      {
        path: 'portal/patient',
        lazy: async () => {
          const Comp = (await import('@/features/dashboard/pages/PatientDashboardPage')).default;
          return {
            Component: () => (
              <ProtectedRoute allowedRoles={['patient']}>
                <Comp />
              </ProtectedRoute>
            ),
          };
        },
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'portal/doctor',
        lazy: async () => {
          const Comp = (await import('@/features/dashboard/pages/DoctorDashboardPage')).default;
          return {
            Component: () => (
              <ProtectedRoute allowedRoles={['doctor']}>
                <Comp />
              </ProtectedRoute>
            ),
          };
        },
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'portal/admin',
        lazy: async () => {
          const Comp = (await import('@/features/dashboard/pages/AdminDashboardPage')).default;
          return {
            Component: () => (
              <ProtectedRoute allowedRoles={['admin']}>
                <Comp />
              </ProtectedRoute>
            ),
          };
        },
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'profile',
        lazy: async () => ({ Component: (await import('@/features/profile/pages/ProfilePage')).default }),
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'symptoms/report',
        lazy: async () => {
          const Comp = (await import('@/features/symptoms/pages/SymptomIntakePage')).default;
          return {
            Component: () => (
              <ProtectedRoute allowedRoles={['patient']}>
                <Comp />
              </ProtectedRoute>
            ),
          };
        },
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'timeline',
        lazy: async () => ({ Component: (await import('@/features/timeline/pages/PatientTimelinePage')).default }),
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'my-labs',
        lazy: async () => {
          const Comp = (await import('@/features/medical-records/pages/PatientLabsPage')).default;
          return {
            Component: () => (
              <ProtectedRoute allowedRoles={['patient']}>
                <Comp />
              </ProtectedRoute>
            ),
          };
        },
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'doctor/review-queue',
        lazy: async () => {
          const Comp = (await import('@/features/approvals/pages/UnifiedReviewQueuePage')).default;
          return {
            Component: () => (
              <ProtectedRoute allowedRoles={['doctor']}>
                <Comp />
              </ProtectedRoute>
            ),
          };
        },
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'education/generate',
        lazy: async () => {
          const Comp = (await import('@/features/education/pages/GenerateContentPage')).default;
          return {
            Component: () => (
              <ProtectedRoute allowedRoles={['doctor', 'admin']}>
                <Comp />
              </ProtectedRoute>
            ),
          };
        },
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'education/review',
        lazy: async () => {
          const Comp = (await import('@/features/education/pages/ReviewQueuePage')).default;
          return {
            Component: () => (
              <ProtectedRoute allowedRoles={['doctor']}>
                <Comp />
              </ProtectedRoute>
            ),
          };
        },
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'admin/doctors',
        lazy: async () => {
          const Comp = (await import('@/features/dashboard/pages/AdminDoctorsPage')).default;
          return {
            Component: () => (
              <ProtectedRoute allowedRoles={['admin']}>
                <Comp />
              </ProtectedRoute>
            ),
          };
        },
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'admin/users',
        lazy: async () => {
          const Comp = (await import('@/features/dashboard/pages/AdminUsersPage')).default;
          return {
            Component: () => (
              <ProtectedRoute allowedRoles={['admin']}>
                <Comp />
              </ProtectedRoute>
            ),
          };
        },
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: 'admin/safety-rules',
        lazy: async () => {
          const Comp = (await import('@/features/dashboard/pages/SafetyRulesPage')).default;
          return {
            Component: () => (
              <ProtectedRoute allowedRoles={['admin', 'doctor']}>
                <Comp />
              </ProtectedRoute>
            ),
          };
        },
        errorElement: <RouteErrorBoundary />,
      },
      ...featureRoutes,
      {
        path: '*',
        element: <NotFoundPage />,
      },
    ],
  },
]);
