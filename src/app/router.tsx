import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import { AppShell } from './layout/AppShell';
import { RootErrorBoundary } from './error/RootErrorBoundary';
import { RouteErrorBoundary } from './error/RouteErrorBoundary';
import { NotFoundPage } from './error/NotFoundPage';
import { featureRegistry } from '@/features/_registry';

// Dynamic route construction from feature registry
const featureRoutes: RouteObject[] = featureRegistry.flatMap((feature) =>
  feature.routes.map((route) => {
    const fullPath = route.index
      ? feature.id
      : `${feature.id}/${route.path}`;

    return {
      path: fullPath,
      lazy: async () => {
        const mod = await route.lazy();
        if (feature.id === 'medical-records') {
          const { MedicalRecordsRoleGuard } = await import('@/features/medical-records/components/MedicalRecordsRoleGuard');
          const Page = mod.default;
          return { Component: () => <MedicalRecordsRoleGuard><Page /></MedicalRecordsRoleGuard> };
        }
        return { Component: mod.default };
      },
      errorElement: <RouteErrorBoundary />,
    };
  })
);

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    errorElement: <RootErrorBoundary />,
    children: [
      {
        index: true,
        lazy: async () => {
          const mod = await import('@/features/home/pages/HomePage');
          return { Component: mod.default };
        },
        errorElement: <RouteErrorBoundary />,
      },
      ...featureRoutes,
      {
        path: 'dev/components',
        lazy: async () => {
          const mod = await import('@/dev/DevComponentsPage');
          return { Component: mod.default };
        },
        errorElement: <RouteErrorBoundary />,
      },
      {
        path: '*',
        element: <NotFoundPage />,
      },
    ],
  },
]);

