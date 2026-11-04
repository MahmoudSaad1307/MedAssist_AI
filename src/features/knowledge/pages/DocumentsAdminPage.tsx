import React, { useState } from 'react';
import { useDocuments } from '../api/knowledge.queries';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { DocumentMetadataForm } from '../components/DocumentMetadataForm';
import { DocumentRow } from '../components/DocumentRow';
import { DeleteDocumentDialog } from '../components/DeleteDocumentDialog';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import {
  FileText,
  Plus,
  RefreshCw,
  FolderOpen,
  Filter,
} from 'lucide-react';
import type { KnowledgeDocument, DocumentPipelineStatus } from '../models/knowledge';

const DocumentsAdminPage: React.FC = () => {
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [statusFilter, setStatusFilter] = useState<DocumentPipelineStatus | 'all'>('all');
  const [deletingDoc, setDeletingDoc] = useState<KnowledgeDocument | null>(null);

  const documentsQuery = useDocuments({
    status: statusFilter === 'all' ? null : statusFilter,
    limit: 50,
  });

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--border-default)] pb-4 text-start">
        <div>
          <div className="flex items-center gap-2">
            <FolderOpen className="h-5 w-5 text-teal-600 dark:text-teal-400" />
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              Document Management
            </h1>
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Administer guideline ingestion, PDF extraction, vector embeddings, and chunk indexing (N2–N6)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => documentsQuery.refetch()}
            leftIcon={
              <RefreshCw
                className={`h-3.5 w-3.5 ${documentsQuery.isFetching ? 'animate-spin' : ''}`}
              />
            }
          >
            Refresh
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={() => setShowUploadForm((prev) => !prev)}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            {showUploadForm ? 'Close Upload Form' : 'Ingest New Guideline'}
          </Button>
        </div>
      </div>

      {/* Upload Form Accordion/Panel */}
      {showUploadForm && (
        <DocumentMetadataForm onSuccess={() => setShowUploadForm(false)} />
      )}

      {/* Filter Chips Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 text-start">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
          <Filter className="h-4 w-4 text-teal-600" />
          <span>Filter Pipeline Status:</span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              'all',
              'stored',
              'embedding',
              'chunking',
              'extracting',
              'uploaded',
              'failed',
            ] as const
          ).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition focus-ring capitalize cursor-pointer ${
                statusFilter === st
                  ? 'bg-teal-600 text-white shadow-2xs'
                  : 'border border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-card)]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Document Records List with live auto-polling */}
      <QueryBoundary
        query={documentsQuery}
        errorTitle="Unable to load knowledge documents"
      >
        {(data) => {
          if (data.items.length === 0) {
            return (
              <EmptyState
                icon={FileText}
                title="No Documents Found"
                description={
                  statusFilter !== 'all'
                    ? `There are no documents in "${statusFilter}" status.`
                    : 'No medical documents have been ingested yet. Click "Ingest New Guideline" to begin.'
                }
                action={
                  !showUploadForm
                    ? {
                        label: 'Ingest First Guideline',
                        onClick: () => setShowUploadForm(true),
                      }
                    : undefined
                }
              />
            );
          }

          return (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)] px-2">
                <span>
                  Showing {data.items.length} document{data.items.length !== 1 ? 's' : ''}
                </span>
                <span className="flex items-center gap-1.5 font-medium text-teal-700 dark:text-teal-400">
                  <span className="h-2 w-2 rounded-full bg-teal-500 animate-pulse" />
                  <span>Pipeline auto-polling active (N4)</span>
                </span>
              </div>

              <div className="space-y-4">
                {data.items.map((doc) => (
                  <DocumentRow
                    key={doc.document_id}
                    document={doc}
                    onDelete={(target) => setDeletingDoc(target)}
                  />
                ))}
              </div>
            </div>
          );
        }}
      </QueryBoundary>

      {/* Delete Document Dialog */}
      <DeleteDocumentDialog
        document={deletingDoc}
        isOpen={Boolean(deletingDoc)}
        onClose={() => setDeletingDoc(null)}
      />
    </div>
  );
};

export default DocumentsAdminPage;
