import React from 'react';
import { useRouteError, Link } from 'react-router-dom';
import { AlertCircle, RotateCcw, Home } from 'lucide-react';

export const RouteErrorBoundary: React.FC = () => {
  const error = useRouteError();
  const message = error instanceof Error ? error.message : 'Feature failed to render properly.';

  return (
    <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-6 text-center space-y-4 my-4">
      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
        <AlertCircle className="h-5 w-5" />
      </div>
      <div>
        <h2 className="text-sm font-bold text-[var(--text-primary)]">Feature Error</h2>
        <p className="mt-1 text-xs text-[var(--text-secondary)] max-w-md mx-auto">
          {message}
        </p>
      </div>
      <div className="flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-500 focus-ring"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Retry</span>
        </button>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring"
        >
          <Home className="h-3.5 w-3.5" />
          <span>Back to Home</span>
        </Link>
      </div>
    </div>
  );
};

