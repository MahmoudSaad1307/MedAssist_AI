import React, { useMemo, useState } from 'react';
import { FileText, FolderOpen, UploadCloud } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Dropzone } from '@/shared/ui/Dropzone';
import { DocumentCategoryBadge } from '../components/DocumentCategoryBadge';
import { DocumentStatusBadge } from '../components/DocumentStatusBadge';
import {
  DOCUMENT_CATEGORY_LABELS,
  type MedicalDocument,
  type MedicalDocumentCategory,
} from '../models/medical-records';
import { INITIAL_MEDICAL_DOCUMENTS } from '../mocks/medical-records.data';

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(value));
}

const MedicalDocumentsPage: React.FC = () => {
  const [documents, setDocuments] = useState<MedicalDocument[]>(INITIAL_MEDICAL_DOCUMENTS);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<MedicalDocumentCategory>('laboratory');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MedicalDocumentCategory>('all');
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);
  const [dropzoneKey, setDropzoneKey] = useState(0);

  const filteredDocuments = useMemo(
    () => documents.filter((document) => categoryFilter === 'all' || document.category === categoryFilter),
    [categoryFilter, documents]
  );

  const handleAddDocument = () => {
    if (!selectedFile) return;

    const newDocument: MedicalDocument = {
      documentId: `local_${Date.now()}`,
      fileName: selectedFile.name,
      category: selectedCategory,
      uploadedAt: new Date().toISOString(),
      status: 'uploaded',
      fileSizeBytes: selectedFile.size,
      mimeType: selectedFile.type || 'application/octet-stream',
    };

    setDocuments((current) => [newDocument, ...current]);
    setSelectedFile(null);
    setDropzoneKey((current) => current + 1);
    setUploadMessage('Added to this demo session. The file has not been sent to a server.');
  };

  const reviewCount = documents.filter((document) => document.status === 'needs-review').length;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal-700 dark:text-teal-400">Marwan · Files & Lab Results</p>
          <h1 className="mt-2 text-2xl font-bold text-[var(--text-primary)]">Medical Documents</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--text-secondary)]">Upload and organize patient files by document type before extraction and clinical review.</p>
        </div>
        <Link to="/medical-records/lab-review" className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 focus-ring">
          <FileText className="h-4 w-4" /> Review lab results
        </Link>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4">
          <p className="text-xs text-[var(--text-secondary)]">Total documents</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-primary)]">{documents.length}</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4">
          <p className="text-xs text-[var(--text-secondary)]">Laboratory reports</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-primary)]">{documents.filter((document) => document.category === 'laboratory').length}</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4">
          <p className="text-xs text-[var(--text-secondary)]">Needs review</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-primary)]">{reviewCount}</p>
        </div>
      </div>

      <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 sm:p-6" aria-labelledby="upload-heading">
        <div className="mb-4 flex items-center gap-3">
          <div className="rounded-xl bg-teal-500/10 p-2.5 text-teal-700 dark:text-teal-300"><UploadCloud className="h-5 w-5" /></div>
          <div>
            <h2 id="upload-heading" className="font-bold text-[var(--text-primary)]">Add a medical document</h2>
            <p className="text-xs text-[var(--text-secondary)]">PDF, PNG or JPG · Synthetic/demo files only</p>
          </div>
        </div>
        <Dropzone
          key={dropzoneKey}
          selectedFile={selectedFile}
          onFileSelect={(file) => {
            setSelectedFile(file);
            setUploadMessage(null);
          }}
          acceptedTypes={['.pdf', '.png', '.jpg', '.jpeg']}
          maxSizeMb={15}
        />
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block flex-1 text-xs font-semibold text-[var(--text-secondary)]">
            Document category
            <select
              value={selectedCategory}
              onChange={(event) => setSelectedCategory(event.target.value as MedicalDocumentCategory)}
              className="mt-1.5 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2.5 text-sm text-[var(--text-primary)] focus-ring"
            >
              {Object.entries(DOCUMENT_CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <button type="button" onClick={handleAddDocument} disabled={!selectedFile} className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 focus-ring">
            <UploadCloud className="h-4 w-4" /> Add to demo list
          </button>
        </div>
        {uploadMessage && <p role="status" className="mt-3 text-xs font-medium text-emerald-700 dark:text-emerald-300">{uploadMessage}</p>}
        <p className="mt-3 rounded-xl bg-amber-500/10 p-3 text-xs leading-5 text-amber-800 dark:text-amber-200">
          Demo limitation: this page stores the selected file&apos;s metadata in temporary browser state only. Actual file upload, OCR/PDF extraction, Ollama classification and database storage still need the backend workflows.
        </p>
      </section>

      <section className="space-y-4" aria-labelledby="documents-heading">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2"><FolderOpen className="h-5 w-5 text-teal-700 dark:text-teal-300" /><h2 id="documents-heading" className="font-bold text-[var(--text-primary)]">Document library</h2></div>
          <label className="text-xs font-semibold text-[var(--text-secondary)]">Filter by category
            <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value as 'all' | MedicalDocumentCategory)} className="ms-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2 text-xs text-[var(--text-primary)] focus-ring">
              <option value="all">All categories</option>
              {Object.entries(DOCUMENT_CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        <div className="overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)]">
          {filteredDocuments.length === 0 ? (
            <p className="p-8 text-center text-sm text-[var(--text-secondary)]">No documents in this category.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-start text-sm">
                <thead className="bg-[var(--surface-subtle)] text-xs text-[var(--text-secondary)]">
                  <tr><th scope="col" className="px-4 py-3 text-start font-semibold">File</th><th scope="col" className="px-4 py-3 text-start font-semibold">Category</th><th scope="col" className="px-4 py-3 text-start font-semibold">Uploaded</th><th scope="col" className="px-4 py-3 text-start font-semibold">Size</th><th scope="col" className="px-4 py-3 text-start font-semibold">Status</th></tr>
                </thead>
                <tbody>
                  {filteredDocuments.map((document) => (
                    <tr key={document.documentId} className="border-t border-[var(--border-default)]">
                      <td className="px-4 py-3 font-semibold text-[var(--text-primary)]">{document.fileName}</td>
                      <td className="px-4 py-3"><DocumentCategoryBadge category={document.category} /></td>
                      <td className="px-4 py-3 text-[var(--text-secondary)]">{formatDate(document.uploadedAt)}</td>
                      <td className="px-4 py-3 text-[var(--text-secondary)]">{formatFileSize(document.fileSizeBytes)}</td>
                      <td className="px-4 py-3"><DocumentStatusBadge status={document.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

export default MedicalDocumentsPage;
