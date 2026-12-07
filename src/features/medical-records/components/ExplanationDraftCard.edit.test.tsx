import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from '@/core/i18n/i18n';
import { ApiError } from '@/core/api/api-error';
import type { Explanation } from '../models/medical-records';
import { ExplanationDecisionRequestSchema } from '../models/medical-records.schemas';
import { ExplanationDraftCard } from './ExplanationDraftCard';

const draft = (id = 'explanation_test_001'): Explanation => ({
  explanation_id: id, patient_id: 'patient_demo_001', document_id: 'mdoc_demo_001', language: 'en',
  text: 'Synthetic draft.', sources: [], review_status: 'pending', reviewed_by: null, reviewed_at: null,
});

const card = (explanation: Explanation, onDecide = vi.fn().mockResolvedValue(undefined)) =>
  <ExplanationDraftCard explanation={explanation} generating={false} deciding={false} noSources={false} audience="doctor" onGenerate={vi.fn()} onDecide={onDecide} />;

const editor = () => screen.getByRole('textbox', { name: 'Edit explanation text' });
const save = () => screen.getByRole('button', { name: 'Save and approve' });

beforeEach(async () => { await i18n.changeLanguage('en'); });
afterEach(() => { cleanup(); });

describe('editing an explanation draft', () => {
  it('sends the trimmed text once and blocks approving the unedited draft meanwhile', async () => {
    const user = userEvent.setup();
    const decide = vi.fn().mockResolvedValue(undefined);
    render(card(draft(), decide));
    await user.click(screen.getByRole('button', { name: 'Edit draft' }));
    expect(save()).toBeDisabled();
    await user.clear(editor());
    await user.type(editor(), '  Doctor wording.  ');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    await user.click(save());
    expect(decide).toHaveBeenCalledExactlyOnceWith('edit', null, 'Doctor wording.');
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Edit explanation text' })).not.toBeInTheDocument());
  });

  it('refuses empty and over-long text', async () => {
    const user = userEvent.setup();
    render(card(draft()));
    await user.click(screen.getByRole('button', { name: 'Edit draft' }));
    await user.clear(editor());
    expect(save()).toBeDisabled();
    fireEvent.change(editor(), { target: { value: 'a'.repeat(4001) } });
    expect(save()).toBeDisabled();
  });

  it('keeps the typed text when saving fails', async () => {
    const user = userEvent.setup();
    render(card(draft(), vi.fn().mockRejectedValue(new ApiError(409, 'EXPLANATION_STALE', 'Stale'))));
    await user.click(screen.getByRole('button', { name: 'Edit draft' }));
    await user.type(editor(), ' More.');
    await user.click(save());
    expect(await screen.findByText(/could not be saved/)).toBeInTheDocument();
    expect(editor()).toHaveValue('Synthetic draft. More.');
  });

  it('closes the editor when a different draft is shown', async () => {
    const user = userEvent.setup();
    const { rerender } = render(card(draft()));
    await user.click(screen.getByRole('button', { name: 'Edit draft' }));
    rerender(card(draft('explanation_test_002')));
    expect(screen.queryByRole('textbox', { name: 'Edit explanation text' })).not.toBeInTheDocument();
  });

  it('accepts edited_text only together with the edit decision', () => {
    const base = { explanation_id: 'e1', reason: null };
    expect(ExplanationDecisionRequestSchema.safeParse({ ...base, decision: 'edit' }).success).toBe(false);
    expect(ExplanationDecisionRequestSchema.safeParse({ ...base, decision: 'approve', edited_text: 'x' }).success).toBe(false);
    expect(ExplanationDecisionRequestSchema.safeParse({ ...base, decision: 'edit', edited_text: 'x' }).success).toBe(true);
  });
});
