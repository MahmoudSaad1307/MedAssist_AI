import React from 'react';
import { useNavigation } from 'react-router-dom';
import { useIsFetching, useIsMutating } from '@tanstack/react-query';

/**
 * Sleek top-edge progress indicator active during route transitions
 * or any background TanStack Query fetch/mutation.
 */
export const RouteProgressBar: React.FC = () => {
  const navigation = useNavigation();
  const isFetching = useIsFetching();
  const isMutating = useIsMutating();

  const isActive = navigation.state === 'loading' || isFetching > 0 || isMutating > 0;

  if (!isActive) return null;

  return (
    <div
      role="progressbar"
      aria-label="جاري التحميل"
      aria-busy="true"
      className="fixed top-0 inset-x-0 z-50 h-0.5 overflow-hidden bg-teal-500/20 pointer-events-none"
    >
      <div className="h-full w-1/2 bg-gradient-to-r from-teal-500 via-emerald-400 to-teal-600 progress-indeterminate" />
    </div>
  );
};
