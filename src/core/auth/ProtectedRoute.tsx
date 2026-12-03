import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuthStore, getPortalHomePath } from './auth.store';
import type { UserRole } from './auth-stub';

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, allowedRoles }) => {
  const { isAuthenticated, user, justSignedOut } = useAuthStore();
  const location = useLocation();

  if (!isAuthenticated || !user) {
    // Just signed out: no "come back here", or the next person to sign in would land on this page.
    if (justSignedOut) return <Navigate to="/login" replace />;
    const redirect = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?redirect=${redirect}`} replace />;
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    return <Navigate to={getPortalHomePath(user.role)} replace />;
  }

  return <>{children}</>;
};
