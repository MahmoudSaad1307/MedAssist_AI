import React, { useRef, useState } from 'react';
import { UploadCloud, FileText, X, AlertCircle } from 'lucide-react';
import { cn } from '@/shared/utils/cn';

interface DropzoneProps {
  onFileSelect: (file: File | null) => void;
  selectedFile: File | null;
  acceptedTypes?: string[];
  maxSizeMb?: number;
  className?: string;
  error?: string;
}

export const Dropzone: React.FC<DropzoneProps> = ({
  onFileSelect,
  selectedFile,
  acceptedTypes = ['.pdf', '.docx', '.txt'],
  maxSizeMb = 25,
  className,
  error: customError,
}) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const [internalError, setInternalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const error = customError || internalError;

  const validateFile = (file: File): boolean => {
    const fileExt = `.${file.name.split('.').pop()?.toLowerCase()}`;
    if (!acceptedTypes.includes(fileExt)) {
      setInternalError(`Unsupported file format. Please upload ${acceptedTypes.join(', ').toUpperCase()} documents.`);
      return false;
    }

    if (file.size > maxSizeMb * 1024 * 1024) {
      setInternalError(`File size exceeds the ${maxSizeMb}MB maximum limit.`);
      return false;
    }

    setInternalError(null);
    return true;
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);

    const droppedFile = e.dataTransfer.files[0];
    if (droppedFile && validateFile(droppedFile)) {
      onFileSelect(droppedFile);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && validateFile(file)) {
      onFileSelect(file);
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className={cn('space-y-2 text-start', className)}>
      <input
        ref={fileInputRef}
        type="file"
        accept={acceptedTypes.join(',')}
        onChange={handleChange}
        className="sr-only"
        id="document-file-input"
        aria-label="Upload clinical document file"
      />

      {!selectedFile ? (
        <div
          role="button"
          tabIndex={0}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          className={cn(
            'flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center cursor-pointer transition focus-ring',
            isDragOver
              ? 'border-teal-500 bg-teal-500/10'
              : 'border-[var(--border-default)] hover:border-teal-500 hover:bg-[var(--surface-subtle)]',
            error && 'border-rose-500 bg-rose-500/5'
          )}
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-500/10 text-teal-600 dark:text-teal-400 mb-3">
            <UploadCloud className="h-6 w-6" />
          </div>

          <h4 className="text-sm font-bold text-[var(--text-primary)]">
            Click to upload or drag & drop guideline
          </h4>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Allowed formats: <strong className="font-semibold text-[var(--text-primary)]">{acceptedTypes.join(', ').toUpperCase()}</strong> (max {maxSizeMb}MB)
          </p>
        </div>
      ) : (
        <div className="flex items-center justify-between rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 shadow-xs">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-500/10 text-teal-600 dark:text-teal-400 shrink-0">
              <FileText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate">
                {selectedFile.name}
              </p>
              <p className="text-[11px] font-mono text-[var(--text-muted)]">
                {formatFileSize(selectedFile.size)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onFileSelect(null);
              if (fileInputRef.current) fileInputRef.current.value = '';
            }}
            className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-rose-600 focus-ring transition"
            aria-label="Remove attached file"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400 font-medium" role="alert">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
};

