import { describe, it, expect, beforeEach } from 'vitest';
import i18n from '@/core/i18n/i18n';
import { render, screen, fireEvent } from '@testing-library/react';
import { LockScreenSimulator } from './LockScreenSimulator';
import type { ReminderItem } from '../models/reminder';

const mockReminder: ReminderItem = {
  reminder_id: 'rem_test_001',
  type: 'medication',
  source_id: null,
  scheduled_at: '2026-11-04T20:00:00+02:00',
  format: 'visual',
  lock_screen_text: 'You have a scheduled health reminder.',
  title: 'Metformin 500mg',
  body_text: 'Take 1 tablet with dinner to control blood sugar.',
  icon: 'pill',
  actions: ['taken', 'snooze'],
  status: 'pending',
};

describe('LockScreenSimulator (Rule 2.7 Privacy)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('displays ONLY generic lock_screen_text while locked (masks drug/diagnosis)', () => {
    render(<LockScreenSimulator reminder={mockReminder} />);

    // Generic text must be present
    expect(screen.getByText('You have a scheduled health reminder.')).toBeInTheDocument();
    expect(screen.getByText(/privacy rule active/i)).toBeInTheDocument();

    // Sensitive title & body must NOT be visible on lock screen
    expect(screen.queryByText('Metformin 500mg')).not.toBeInTheDocument();
    expect(screen.queryByText(/Take 1 tablet with dinner/i)).not.toBeInTheDocument();
  });

  it('reveals clinical details only after authenticating/unlocking', () => {
    render(<LockScreenSimulator reminder={mockReminder} />);

    // Click unlock button
    const unlockBtn = screen.getByRole('button', { name: /tap to unlock screen/i });
    fireEvent.click(unlockBtn);

    // Clinical title & body are now revealed
    expect(screen.getByText('Metformin 500mg')).toBeInTheDocument();
    expect(screen.getByText(/Take 1 tablet with dinner/i)).toBeInTheDocument();
  });
});
