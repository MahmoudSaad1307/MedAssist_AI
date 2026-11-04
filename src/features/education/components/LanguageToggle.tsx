import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Languages } from 'lucide-react';

interface Translation {
  language: 'ar' | 'en';
  content_id: string;
}

interface LanguageToggleProps {
  currentLanguage: 'ar' | 'en';
  translations: Translation[];
}

const LANG_LABELS: Record<string, string> = {
  en: 'English',
  ar: 'العربية',
};

const LanguageToggle: React.FC<LanguageToggleProps> = ({ currentLanguage, translations }) => {
  const navigate = useNavigate();

  if (translations.length === 0) {
    return null;
  }

  return (
    <div className="flex items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] p-1">
      <Languages className="h-4 w-4 text-[var(--text-secondary)] ms-2 flex-shrink-0" aria-hidden="true" />

      {/* Current language (active) */}
      <span
        className="rounded-md bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] shadow-xs"
        aria-current="true"
      >
        {LANG_LABELS[currentLanguage] ?? currentLanguage.toUpperCase()}
      </span>

      {/* Other language translations */}
      {translations.map((t) => (
        <button
          key={t.content_id}
          type="button"
          onClick={() => navigate(`/education/${t.content_id}`)}
          className="rounded-md px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)] focus-ring transition-colors"
          aria-label={`Switch to ${LANG_LABELS[t.language] ?? t.language} version`}
          lang={t.language}
        >
          {LANG_LABELS[t.language] ?? t.language.toUpperCase()}
        </button>
      ))}
    </div>
  );
};

export default LanguageToggle;

