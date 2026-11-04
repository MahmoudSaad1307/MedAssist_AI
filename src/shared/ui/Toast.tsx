import React, { useState, useCallback } from 'react';
import * as ToastPrimitive from '@radix-ui/react-toast';
import { X, CheckCircle2, AlertCircle, Info, AlertTriangle } from 'lucide-react';
import { cn } from '@/shared/utils/cn';
import { ToastContext, type ToastItem, type ToastVariant } from './use-toast';

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const addToast = useCallback(
    (title: string, description?: string, variant: ToastVariant = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      setToasts((prev) => [...prev, { id, title, description, variant }]);
    },
    []
  );

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toastMethods = {
    success: (title: string, description?: string) => addToast(title, description, 'success'),
    error: (title: string, description?: string) => addToast(title, description, 'error'),
    warning: (title: string, description?: string) => addToast(title, description, 'warning'),
    info: (title: string, description?: string) => addToast(title, description, 'info'),
  };

  return (
    <ToastContext.Provider value={{ toast: toastMethods }}>
      <ToastPrimitive.Provider swipeDirection="right">
        {children}

        {toasts.map(({ id, title, description, variant = 'info' }) => {
          const variantStyles = {
            success: 'border-emerald-500/30 bg-[var(--surface-card)] text-[var(--text-primary)]',
            error: 'border-rose-500/30 bg-[var(--surface-card)] text-[var(--text-primary)]',
            warning: 'border-amber-500/30 bg-[var(--surface-card)] text-[var(--text-primary)]',
            info: 'border-blue-500/30 bg-[var(--surface-card)] text-[var(--text-primary)]',
          };

          const icons = {
            success: <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />,
            error: <AlertCircle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0" />,
            warning: <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" />,
            info: <Info className="h-5 w-5 text-blue-600 dark:text-blue-400 shrink-0" />,
          };

          return (
            <ToastPrimitive.Root
              key={id}
              duration={5000}
              onOpenChange={(open) => {
                if (!open) removeToast(id);
              }}
              className={cn(
                'group pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-xl border p-4 shadow-lg transition-all data-[swipe=cancel]:translate-x-0 data-[swipe=end]:translate-x-[var(--radix-toast-swipe-end-x)] data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-80 data-[state=closed]:slide-out-to-right-full data-[state=open]:slide-in-from-top-full sm:data-[state=open]:slide-in-from-bottom-full',
                variantStyles[variant]
              )}
            >
              {icons[variant]}

              <div className="flex-1 space-y-1">
                <ToastPrimitive.Title className="text-xs sm:text-sm font-bold text-[var(--text-primary)]">
                  {title}
                </ToastPrimitive.Title>
                {description && (
                  <ToastPrimitive.Description className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {description}
                  </ToastPrimitive.Description>
                )}
              </div>

              <ToastPrimitive.Close className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] focus-ring">
                <X className="h-4 w-4" />
                <span className="sr-only">Close toast</span>
              </ToastPrimitive.Close>
            </ToastPrimitive.Root>
          );
        })}

        <ToastPrimitive.Viewport className="fixed bottom-0 end-0 z-50 flex max-h-screen w-full flex-col-reverse p-4 sm:max-w-[420px]" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
};
