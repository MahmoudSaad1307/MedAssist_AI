import React, { useEffect, useState } from 'react';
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
import { Input } from '@/shared/ui/Input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/shared/ui/Select';
import { Button } from '@/shared/ui/Button';
import { Pencil } from 'lucide-react';
import { useUpdateDocument } from '../api/knowledge.queries';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { useToast } from '@/shared/ui/use-toast';
import { getErrorMessage } from '@/core/api/error-messages';

interface EditDocumentDialogProps {
  document: KnowledgeDocument | null;
  isOpen: boolean;
  onClose: () => void;
}

export const EditDocumentDialog: React.FC<EditDocumentDialogProps> = ({
  document,
  isOpen,
  onClose,
}) => {
  const { language: uiLang } = usePreferencesStore();
  const isAr = uiLang === 'ar';
  const { toast } = useToast();
  const updateMutation = useUpdateDocument();

  const [title, setTitle] = useState('');
  const [organization, setOrganization] = useState('');
  const [yearInput, setYearInput] = useState('2024');
  const [topic, setTopic] = useState('');
  const [language, setLanguage] = useState<'ar' | 'en'>('en');

  useEffect(() => {
    if (!document || !isOpen) return;
    setTitle(document.title ?? '');
    setOrganization(document.organization ?? '');
    setYearInput(String(document.year ?? 2024));
    setTopic(document.topic ?? '');
    setLanguage(document.language === 'ar' ? 'ar' : 'en');
  }, [document, isOpen]);

  if (!document) return null;

  const parsedYear = Number.parseInt(yearInput, 10);
  const yearValid = Number.isInteger(parsedYear) && parsedYear >= 1900 && parsedYear <= 2100;
  const canSubmit = Boolean(title.trim() && organization.trim() && topic.trim() && yearValid);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    try {
      await updateMutation.mutateAsync({
        document_id: document.document_id,
        title: title.trim(),
        organization: organization.trim(),
        year: parsedYear,
        topic: topic.trim(),
        language,
      });

      toast.success(
        isAr ? 'تم تحديث بيانات المستند' : 'Document Info Updated',
        isAr
          ? `تم حفظ التعديلات على "${title.trim()}".`
          : `Saved metadata changes for "${title.trim()}".`
      );
      onClose();
    } catch (err: unknown) {
      toast.error(isAr ? 'فشل تحديث المستند' : 'Update Failed', getErrorMessage(err));
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400 shrink-0">
              <Pencil className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle>{isAr ? 'تعديل بيانات المستند الطبي' : 'Edit Document Info'}</DialogTitle>
              <DialogDescription>
                {isAr ? 'معرّف المستند:' : 'Document ID:'}{' '}
                <span className="font-mono">{document.document_id}</span>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label={isAr ? 'عنوان المستند' : 'Document Title'}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />

          <Input
            label={isAr ? 'الجهة المُصدِرة' : 'Publishing Organization'}
            value={organization}
            onChange={(e) => setOrganization(e.target.value)}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 text-start">
              <label
                htmlFor="edit-doc-year"
                className="block text-xs sm:text-sm font-semibold text-[var(--text-primary)]"
              >
                {isAr ? 'سنة النشر' : 'Publication Year'}
              </label>
              <input
                id="edit-doc-year"
                type="number"
                min={1900}
                max={2100}
                value={yearInput}
                onChange={(e) => setYearInput(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-xs text-[var(--text-primary)] focus-ring"
                required
              />
            </div>

            <Input
              label={isAr ? 'الموضوع السريري' : 'Clinical Topic'}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5 text-start">
            <label
              htmlFor="edit-doc-language"
              className="block text-xs sm:text-sm font-semibold text-[var(--text-primary)]"
            >
              {isAr ? 'لغة المستند' : 'Document Language'}
            </label>
            <Select value={language} onValueChange={(val) => setLanguage(val as 'ar' | 'en')}>
              <SelectTrigger id="edit-doc-language">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="en">English (en)</SelectItem>
                <SelectItem value="ar">العربية (ar)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="secondary" disabled={updateMutation.isPending}>
                {isAr ? 'إلغاء' : 'Cancel'}
              </Button>
            </DialogClose>
            <Button
              type="submit"
              variant="primary"
              isLoading={updateMutation.isPending}
              disabled={!canSubmit}
            >
              {isAr ? 'حفظ التغييرات' : 'Save Changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
