import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18n from '@/core/i18n/i18n';
import { useAuthStore } from '@/core/auth/auth.store';
import { Sidebar } from './Sidebar';

describe('Sidebar feature labels', () => {
  afterEach(async () => {
    cleanup();
    useAuthStore.setState({ user: null });
    await i18n.changeLanguage('en');
  });

  it.each([
    ['en', 'Lab Review'],
    ['ar', 'مراجعة التحاليل'],
 ] as const)('renders the Lab Review navigation label in %s without raw keys', async (language, label) => {
    useAuthStore.setState({
      user: {
        user_id: 'usr_doc',
        email: 'doc@medassist.local',
        full_name: 'Doctor',
        role: 'doctor',
        patient_id: null,
        doctor_id: 'doc_test',
        preferred_language: language,
      },
    });
    await i18n.changeLanguage(language);
    render(<MemoryRouter><Sidebar /></MemoryRouter>);

    expect(screen.getByRole('link', { name: new RegExp(label) })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/(?:^|\s)(?:nav|features)\.[\w.-]+/m);
  });
});
