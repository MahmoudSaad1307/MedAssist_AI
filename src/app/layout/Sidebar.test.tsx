import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18n from '@/core/i18n/i18n';
import { useDevStore } from '@/dev/dev-store';
import { Sidebar } from './Sidebar';

describe('Sidebar feature labels', () => {
  afterEach(async () => {
    cleanup();
    useDevStore.setState({ role: 'doctor' });
    await i18n.changeLanguage('en');
  });

  it.each([
    ['en', 'Medical Records'],
    ['ar', 'السجلات الطبية'],
  ] as const)('renders the Medical Records navigation label in %s without raw keys', async (language, label) => {
    useDevStore.setState({ role: 'doctor' });
    await i18n.changeLanguage(language);
    render(<MemoryRouter><Sidebar /></MemoryRouter>);

    expect(screen.getByRole('link', { name: new RegExp(label) })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/(?:^|\s)(?:nav|features)\.[\w.-]+/m);
  });
});
