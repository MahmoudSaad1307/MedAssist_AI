import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '@/core/i18n/i18n';
import { useMockSettingsStore } from '@/core/api/mock-settings.store';
import { SourceViewer } from './SourceViewer';

const initialSettings = useMockSettingsStore.getState();
const createObjectURL = vi.fn(() => 'blob:synthetic');
const revokeObjectURL = vi.fn();
const originalCreate = URL.createObjectURL;
const originalRevoke = URL.revokeObjectURL;

const imageResponse = () => ({ ok: true, status: 200, headers: new Headers(), blob: async () => new Blob(['synthetic'], { type: 'image/png' }) });

function renderViewer(fileName = 'synthetic-report.png') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><main><SourceViewer documentId="mdoc_demo_001" page={1} excerpt="Synthetic excerpt" testName="Hemoglobin" fileName={fileName} /></main></QueryClientProvider>);
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  useMockSettingsStore.setState({ endpointModes: { F3: 'real' }, latencyMs: 0, forcedErrorCode: null });
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
});
afterEach(async () => {
  cleanup();
  useMockSettingsStore.setState(initialSettings, true);
  URL.createObjectURL = originalCreate;
  URL.revokeObjectURL = originalRevoke;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  await i18n.changeLanguage('en');
});

describe('SourceViewer original image', () => {
  it('requests nothing until asked, sends cookies, and revokes the blob URL on close', async () => {
    const fetchMock = vi.fn().mockResolvedValue(imageResponse());
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderViewer();
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Show original image' }));
    expect(await screen.findByRole('img', { name: /Hemoglobin/ })).toHaveAttribute('src', 'blob:synthetic');
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/files/mdoc_demo_001'), expect.objectContaining({ credentials: 'include' }));
    expect(screen.getByText('Synthetic excerpt')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Hide original image' }));
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:synthetic'));
  });

  it('shows a safe error with retry and keeps the excerpt', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: false, status: 404 }).mockResolvedValue(imageResponse()));
    const user = userEvent.setup();
    renderViewer();
    await user.click(screen.getByRole('button', { name: 'Show original image' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
    expect(screen.getByText('Synthetic excerpt')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('img', { name: /Hemoglobin/ })).toBeInTheDocument();
  });

  it('does not offer an inline preview for a PDF', () => {
    renderViewer('synthetic-report.pdf');
    expect(screen.queryByRole('button', { name: 'Show original image' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open original at page 1' })).toBeInTheDocument();
  });

  it('has Arabic labels and no structural axe violations', async () => {
    await i18n.changeLanguage('ar');
    const { container } = renderViewer();
    expect(screen.getByRole('button', { name: 'عرض صورة التقرير الأصلي' })).toBeInTheDocument();
    const result = await axe.run(container, { runOnly: { type: 'rule', values: ['aria-valid-attr-value', 'button-name', 'region'] } });
    expect(result.violations).toEqual([]);
  });
});
