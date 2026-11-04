import React from 'react';
import { useRouteError, isRouteErrorResponse, Link } from 'react-router-dom';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';

export const RootErrorBoundary: React.FC = () => {
  const error = useRouteError();

  let errorMessage = 'An unexpected application error occurred.';
  let statusCode = 500;

  if (isRouteErrorResponse(error)) {
    statusCode = error.status;
    errorMessage = error.statusText || error.data?.message || errorMessage;
  } else if (error instanceof Error) {
    errorMessage = error.message;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--surface-page)] p-4 text-[var(--text-primary)]">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 sm:p-8 shadow-lg text-center space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
          <AlertTriangle className="h-7 w-7" />
        </div>
        <div>
          <span className="text-xs font-mono font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
            Error {statusCode}
          </span>
          <h1 className="mt-1 text-lg font-bold text-[var(--text-primary)]">
            Application Failure
          </h1>
          <p className="mt-2 text-xs text-[var(--text-secondary)] leading-relaxed">
            {errorMessage}
          </p>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row gap-2 justify-center">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-teal-500 focus-ring"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Reload Application</span>
          </button>
          <Link
            to="/"
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring"
          >
            <Home className="h-4 w-4" />
            <span>Go to Hub</span>
          </Link>
        </div>
      </div>
    </div>
  );
};

