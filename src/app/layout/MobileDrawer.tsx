import React, { useEffect } from 'react';
import { Sidebar } from './Sidebar';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface MobileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

export const MobileDrawer: React.FC<MobileDrawerProps> = ({ isOpen, onClose }) => {
  const { t } = useTranslation('common');

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-40 md:hidden flex">
      {/* Accessible Backdrop */}
      <button
        type="button"
        tabIndex={0}
        onClick={onClose}
        aria-label={t('a11y.closeMenu')}
        className="fixed inset-0 w-full h-full bg-black/50 backdrop-blur-xs transition-opacity cursor-default border-none p-0 focus:outline-none"
      />

      {/* Drawer Surface */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobile-nav-heading"
        className="relative flex h-full w-[var(--sidebar-width)] flex-col bg-[var(--surface-card)] shadow-xl z-50 border-e border-[var(--border-default)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-default)] px-4 py-3">
          <span id="mobile-nav-heading" className="text-sm font-bold text-[var(--text-primary)]">
            {t('appName')}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] focus-ring"
            aria-label={t('a11y.closeMenu')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          <Sidebar onItemClick={onClose} />
        </div>
      </div>
    </div>
  );
};
