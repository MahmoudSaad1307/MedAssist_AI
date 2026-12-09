import React, { useState } from 'react';
import { Dropzone } from '@/shared/ui/Dropzone';
import { Input } from '@/shared/ui/Input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/shared/ui/Select';
import { Button } from '@/shared/ui/Button';
import { useCreateDocument, useUploadKnowledgeFile } from '../api/knowledge.queries';
import { useAuthStore } from '@/core/auth/auth.store';
import { useToast } from '@/shared/ui/use-toast';
import { getErrorMessage } from '@/core/api/error-messages';
import { UploadCloud, CheckCircle2 } from 'lucide-react';

interface DocumentMetadataFormProps {
  onSuccess: () => void;
}

export const DocumentMetadataForm: React.FC<DocumentMetadataFormProps> = ({ onSuccess }) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [organization, setOrganization] = useState('');
  const [year, setYear] = useState<number>(2024);
  const [topic, setTopic] = useState('diabetes');
  const [language, setLanguage] = useState<'ar' | 'en'>('en');
  const [fileError, setFileError] = useState<string | null>(null);

  const createMutation = useCreateDocument();
  const uploadMutation = useUploadKnowledgeFile();
  const { user } = useAuthStore();
  const { toast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedFile) {
      setFileError('Please select or drag a document file to upload.');
      return;
    }

    setFileError(null);

    try {
      const uploaded = await uploadMutation.mutateAsync(selectedFile);

      await createMutation.mutateAsync({
        file_url: uploaded.file_url,
        original_filename: uploaded.original_filename || selectedFile.name,
        title: title.trim(),
        organization: organization.trim(),
        year,
        topic: topic.trim(),
        language,
        uploaded_by: user?.user_id || 'adm_001',
      });

      toast.success(
        'Document Queued for Ingestion',
        `"${title}" has been uploaded. Pipeline extraction and chunking initialized (N2).`
      );

      // Reset form
      setSelectedFile(null);
      setTitle('');
      setOrganization('');
      onSuccess();
    } catch (err: unknown) {
      toast.error('Upload Failed', getErrorMessage(err));
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 text-start shadow-xs">
      <div className="space-y-1">
        <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
          <UploadCloud className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <span>Upload & Ingest Medical Document (N2)</span>
        </h3>
        <p className="text-xs text-[var(--text-secondary)]">
          Ingest published guidelines and clinical literature for grounded RAG search and patient education.
        </p>
      </div>

      {/* File Dropzone */}
      <Dropzone
        selectedFile={selectedFile}
        onFileSelect={(file) => {
          setSelectedFile(file);
          if (file && !title) {
            // Autocomplete title from filename
            const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
            setTitle(cleanName.charAt(0).toUpperCase() + cleanName.slice(1));
          }
          if (fileError) setFileError(null);
        }}
        acceptedTypes={['.pdf', '.txt', '.docx']}
        error={fileError || undefined}
      />

      {/* Metadata Fields */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input
          label="Document Title"
          placeholder="e.g. WHO Diagnostic Criteria for Diabetes Mellitus"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />

        <Input
          label="Publishing Organization"
          placeholder="e.g. WHO, AHA, Egyptian Ministry of Health"
          value={organization}
          onChange={(e) => setOrganization(e.target.value)}
          required
        />

        <div className="space-y-1.5">
          <label htmlFor="doc-year-input" className="block text-xs font-semibold text-[var(--text-primary)]">
            Publication Year
          </label>
          <input
            id="doc-year-input"
            type="number"
            min={1990}
            max={2030}
            value={year}
            onChange={(e) => setYear(parseInt(e.target.value, 10) || 2024)}
            className="w-full min-h-[44px] rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-xs text-[var(--text-primary)] focus-ring"
            required
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="doc-topic-input" className="block text-xs font-semibold text-[var(--text-primary)]">
            Clinical Topic
          </label>
          <input
            id="doc-topic-input"
            type="text"
            placeholder="e.g. diabetes, hypertension, oncology"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            className="w-full min-h-[44px] rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-xs text-[var(--text-primary)] focus-ring"
            required
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="doc-lang-select" className="block text-xs font-semibold text-[var(--text-primary)]">
          Document Language
        </label>
        <Select
          value={language}
          onValueChange={(val) => setLanguage(val as 'ar' | 'en')}
        >
          <SelectTrigger id="doc-lang-select" className="max-w-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="en">English (en)</SelectItem>
            <SelectItem value="ar">العربية (ar)</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex justify-end pt-2 border-t border-[var(--border-subtle)]">
        <Button
          type="submit"
          variant="primary"
          isLoading={uploadMutation.isPending || createMutation.isPending}
          disabled={!selectedFile || !title.trim() || !organization.trim()}
          leftIcon={<CheckCircle2 className="h-4 w-4" />}
        >
          Start Ingestion Pipeline
        </Button>
      </div>
    </form>
  );
};

