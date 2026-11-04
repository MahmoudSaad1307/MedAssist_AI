import { test, expect } from '@playwright/test';

test.describe('MedAssist AI Smoke Flows', () => {
  test('Home Hub renders with section cards from feature registry', async ({ page }) => {
    await page.goto('/');

    // Check header
    await expect(page.locator('h1')).toContainText(/Clinical Intelligence|MedAssist/i);

    // Verify sections from feature registry
    await expect(page.getByRole('heading', { name: /Appointments and Care/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Knowledge and Education/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Coming Soon/i })).toBeVisible();

    // Verify feature cards
    await expect(page.getByRole('heading', { name: /Appointments Management/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Personalized Reminders/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Educational Content/i })).toBeVisible();
  });

  test('Appointments booking flow renders 4-step stepper', async ({ page }) => {
    await page.goto('/appointments/book');

    // Stepper checks (buttons in stepper)
    await expect(page.getByRole('button', { name: /Tell us when/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Confirm/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Pick a slot/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Complete/i })).toBeVisible();

    // Intent form check
    const textarea = page.getByRole('textbox', { name: /Your appointment request/i });
    await expect(textarea).toBeVisible();
  });

  test('Reminders center renders privacy simulator and format views', async ({ page }) => {
    await page.goto('/reminders');

    await expect(page.getByRole('heading', { name: /Reminders Center/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Privacy Simulator/i })).toBeVisible();
    await expect(page.getByText(/Rule 2.7 Privacy Rule/i)).toBeVisible();
  });

  test('Patient Education library lists verified sourced content', async ({ page }) => {
    await page.goto('/education');

    await expect(page.getByRole('heading', { name: /Patient Education Library/i })).toBeVisible();
    await expect(page.getByText(/What is HbA1c/i)).toBeVisible();

    // Navigate to article detail
    await page.getByRole('link', { name: /Open: What is HbA1c/i }).click();
    await expect(page.locator('h1')).toContainText('What is HbA1c');
    await expect(page.getByText(/Written from verified medical sources/i)).toBeVisible();
    await expect(page.getByText(/Narration Transcript/i)).toBeVisible();
  });

  test('Dev sandbox panel allows role switching and reflects in UI', async ({ page }) => {
    await page.goto('/');

    // Check dev panel toggle exists in development
    const devToggle = page.getByRole('button', { name: /Toggle Developer Panel/i });
    await expect(devToggle).toBeVisible();

    // Open dev panel
    await devToggle.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    // Switch role to Doctor inside dialog
    const doctorRoleBtn = dialog.getByRole('button', { name: 'doctor' });
    await doctorRoleBtn.click();

    // Close dev panel
    const doneBtn = dialog.getByRole('button', { name: 'Done' });
    await doneBtn.click();
    await expect(dialog).not.toBeVisible();

    // Doctor sees review queue button on education page
    await page.goto('/education');
    await expect(page.getByRole('button', { name: /Review Queue/i })).toBeVisible();
  });
});
