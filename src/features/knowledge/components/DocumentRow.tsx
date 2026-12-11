import React from 'react';
import type { KnowledgeDocument } from '../models/knowledge';
import { DocumentStatusStepper } from './DocumentStatusStepper';
import { Button } from '@/shared/ui/Button';
import { RotateCw, Trash2, Building2, Calendar, FileText, Pencil } from 'lucide-react';
import { useReingestDocument } from '../api/knowledge.queries';
import { useToast } from '@/shared/ui/use-toast';
import { getErrorMessage } from '@/core/api/error-messages';

interface DocumentRowProps {
  document: KnowledgeDocument;
  onEdit: (doc: KnowledgeDocument) => void;
  onDelete: (doc: KnowledgeDocument) => void;
}

export const DocumentRow: React.FC<DocumentRowProps> = ({ document, onEdit, onDelete }) => {
  const reingestMutation = useReingestDocument();
  const { toast } = useToast();

  const handleReingest = async () => {
    try {
      await reingestMutation.mutateAsync(document.document_id);
      toast.info(
        'Reingestion Started',
        `Re-processing "${document.title}". Pipeline restarted (N6).`
      );
    } catch (err: unknown) {
      toast.error('Reingest Failed', getErrorMessage(err));
    }
  };

  return (
    <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-4 text-start shadow-xs hover:border-teal-500/40 transition">
      {/* Top Details & Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] text-[var(--text-muted)] bg-[var(--surface-subtle)] px-2 py-0.5 rounded">
              {document.document_id}
            </span>
            <span className="rounded-md bg-teal-500/10 px-2 py-0.5 text-[10px] font-bold uppercase text-teal-800 dark:text-teal-300">
              {document.topic}
            </span>
            <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
              {document.language}
            </span>
          </div>

          <h4 className="text-sm font-bold text-[var(--text-primary)] leading-snug">
            {document.title}
          </h4>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)]">
            <span className="flex items-center gap-1">
              <Building2 className="h-3 w-3 text-teal-600" />
              <span>{document.organization}</span>
            </span>

            <span className="flex items-center gap-1">
              <Calendar className="h-3 w-3 text-teal-600" />
              <span>{document.year}</span>
            </span>

            <span className="flex items-center gap-1 font-mono">
              <FileText className="h-3 w-3 text-teal-600" />
              <span>{document.chunk_count} passages indexed</span>
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onEdit(document)}
            aria-label={`Edit ${document.title}`}
            leftIcon={<Pencil className="h-3.5 w-3.5" />}
          >
            Edit
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            isLoading={reingestMutation.isPending}
            onClick={handleReingest}
            leftIcon={<RotateCw className="h-3.5 w-3.5" />}
          >
            Re-process (N6)
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onDelete(document)}
            aria-label={`Delete ${document.title}`}
            className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-700"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Pipeline Status Stepper */}
      <div className="pt-2 border-t border-[var(--border-subtle)]">
        <DocumentStatusStepper
          status={document.status}
          errorMessage={document.error_message}
        />
      </div>
    </div>
  );
};

