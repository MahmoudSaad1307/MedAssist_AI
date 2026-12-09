import React from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Sparkles, AlertTriangle, BookOpen } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { useGenerateContent } from '../api/education.queries';
import { getErrorMessage } from '@/core/api/error-messages';
import type { GenerateContentRequest, ContentLanguage, GeneratedContentItem } from '../models/education';
import { Link } from 'react-router-dom';

const generateFormSchema = z.object({
  topic: z.string().min(2, 'Topic must be at least 2 characters').max(200, 'Topic is too long'),
  languages: z
    .array(z.enum(['en', 'ar']))
    .min(1, 'Select at least one language'),
});

type GenerateFormValues = z.infer<typeof generateFormSchema>;

interface GenerateFormProps {
  requestedBy: string;
  onSuccess?: (items: GeneratedContentItem[], warnings?: string[]) => void;
}

const LANGUAGE_OPTIONS: { value: ContentLanguage; label: string; labelNative: string }[] = [
  { value: 'en', label: 'English', labelNative: 'English' },
  { value: 'ar', label: 'Arabic', labelNative: 'العربية' },
];

const GenerateForm: React.FC<GenerateFormProps> = ({ requestedBy, onSuccess }) => {
  const mutation = useGenerateContent();

  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
    reset,
  } = useForm<GenerateFormValues>({
    resolver: zodResolver(generateFormSchema),
    defaultValues: { topic: '', languages: ['en', 'ar'] },
  });

  const onSubmit = async (data: GenerateFormValues) => {
    const req: GenerateContentRequest = {
      topic: data.topic.trim(),
      languages: data.languages as ContentLanguage[],
      requested_by: requestedBy,
    };

    const result = await mutation.mutateAsync(req).catch(() => null);
    if (result) {
      reset();
      onSuccess?.(result.items, result.warnings);
    }
  };

  const noSourcesFound = mutation.error && 'code' in mutation.error
    ? (mutation.error as { code: string }).code === 'NO_SOURCES_FOUND'
    : false;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
      {/* Topic */}
      <Input
        label="Medical Topic"
        placeholder="e.g. hba1c, hypertension, diabetes management"
        {...register('topic')}
        error={errors.topic?.message}
        helperText="Enter a topic that has documents in the Knowledge Base."
        disabled={mutation.isPending}
      />

      {/* Language checkboxes */}
      <fieldset>
        <legend className="mb-2 block text-sm font-medium text-[var(--text-primary)]">
          Generate for languages
          <span className="text-[var(--color-danger-500)] ms-1" aria-hidden="true">*</span>
        </legend>
        <div className="flex flex-wrap gap-3">
          <Controller
            name="languages"
            control={control}
            render={({ field }) => (
              <>
                {LANGUAGE_OPTIONS.map((opt) => {
                  const checked = field.value.includes(opt.value);
                  return (
                    <label
                      key={opt.value}
                      className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
                        checked
                          ? 'border-teal-500 bg-teal-500/10 text-teal-700 dark:text-teal-300'
                          : 'border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]'
                      }`}
                      lang={opt.value}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={checked}
                        onChange={(e) => {
                          const newVal = e.target.checked
                            ? [...field.value, opt.value]
                            : field.value.filter((v) => v !== opt.value);
                          field.onChange(newVal);
                        }}
                        disabled={mutation.isPending}
                        aria-label={opt.label}
                      />
                      <span aria-hidden="true">{opt.labelNative}</span>
                      <span className="sr-only">{opt.label}</span>
                    </label>
                  );
                })}
              </>
            )}
          />
        </div>
        {errors.languages && (
          <p className="mt-1.5 text-xs text-[var(--color-danger-600)]" role="alert">
            {errors.languages.message}
          </p>
        )}
      </fieldset>

      {/* AI disclaimer */}
      <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-800/40 dark:bg-amber-900/20">
        <Sparkles className="h-4 w-4 flex-shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" aria-hidden="true" />
        <p className="text-xs text-amber-700 dark:text-amber-300">
          <strong>AI Draft — Needs Doctor Review.</strong> Generated content is written from verified knowledge base sources only. It will be saved as <em>pending</em> and must be approved by a doctor before patients can see it.
        </p>
      </div>

      {/* NO_SOURCES_FOUND error */}
      {noSourcesFound && (
        <div
          className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-800/40 dark:bg-red-900/20"
          role="alert"
          aria-live="assertive"
        >
          <AlertTriangle className="h-5 w-5 flex-shrink-0 text-red-600 dark:text-red-400 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-red-700 dark:text-red-300">No Sources Found</p>
            <p className="text-xs text-red-600 dark:text-red-400">
              The Knowledge Base has no reliable documents about this topic. Upload relevant medical documents first, then try generating content.
            </p>
            <Link
              to="/knowledge/documents"
              className="inline-flex items-center gap-1 text-xs font-medium text-red-700 dark:text-red-300 underline hover:no-underline focus-ring rounded"
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              Go to Document Admin
            </Link>
          </div>
        </div>
      )}

      {/* General error (not NO_SOURCES_FOUND) */}
      {mutation.isError && !noSourcesFound && (
        <div
          className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-800/40 dark:bg-red-900/20"
          role="alert"
          aria-live="assertive"
        >
          <p className="text-xs text-red-700 dark:text-red-300">
            {getErrorMessage(mutation.error)}
          </p>
        </div>
      )}

      <Button
        type="submit"
        variant="primary"
        className="w-full sm:w-auto"
        disabled={mutation.isPending}
        aria-busy={mutation.isPending}
      >
        {mutation.isPending ? (
          <span className="flex items-center gap-2">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" aria-hidden="true" />
            Generating…
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Generate Content
          </span>
        )}
      </Button>
    </form>
  );
};

export default GenerateForm;

