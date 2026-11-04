import React from 'react';
import type { KnowledgeDocument } from '../models/knowledge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from '@/shared/ui/Dialog';
import { Button } from '@/shared/ui/Button';
import { Trash2 } from 'lucide-react';
import { useDeleteDocument } from '../api/knowledge.queries';
import { useToast } from '@/shared/ui/use-toast';
import { getErrorMessage } from '@/core/api/error-messages';

interface DeleteDocumentDialogProps {
  document: KnowledgeDocument | null;
  isOpen: boolean;
  onClose: () => void;
}

export const DeleteDocumentDialog: React.FC<DeleteDocumentDialogProps> = ({
  document,
  isOpen,
  onClose,
}) => {
  const { toast } = useToast();
  const deleteMutation = useDeleteDocument();

  if (!document) return null;

  const handleDelete = async () => {
    try {
      await deleteMutation.mutateAsync(document.document_id);
      toast.success(
        'Document Removed',
        `"${document.title}" and its vector passages have been purged from the knowledge base (N5).`
      );
      onClose();
    } catch (err: unknown) {
      toast.error('Deletion Failed', getErrorMessage(err));
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 shrink-0">
              <Trash2 className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle>Delete Clinical Document?</DialogTitle>
              <DialogDescription>
                Document ID: <span className="font-mono">{document.document_id}</span>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-3 text-xs sm:text-sm text-[var(--text-secondary)]">
          <p>
            Are you sure you want to delete{' '}
            <strong className="text-[var(--text-primary)]">&ldquo;{document.title}&rdquo;</strong>?
          </p>
          <div className="rounded-xl bg-rose-500/10 p-3 text-xs text-rose-800 dark:text-rose-300 border border-rose-500/20">
            Deleting this document will purge all <strong>{document.chunk_count} vector chunks</strong>. Any future RAG queries or patient content relying on this source will lose citation coverage.
          </div>
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary" disabled={deleteMutation.isPending}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            variant="danger"
            isLoading={deleteMutation.isPending}
            onClick={handleDelete}
          >
            Confirm Permanent Deletion
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

