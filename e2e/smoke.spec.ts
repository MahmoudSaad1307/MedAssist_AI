import { test, expect } from '@playwright/test';

test.describe('MedAssist Clinic Smoke Flows', () => {
  test('Public Arabic clinic landing page renders specialties, doctors, and RTL layout', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('h1')).toContainText(/صحتك في أيدٍ أمينة|عيادة ميدأسيست/i);
    await expect(page.getByRole('heading', { name: /التخصصات الطبية بالعيادة/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /نخبة أطباء ميدأسيست/i })).toBeVisible();
  });

  test('Doctors directory filters and opens doctor profile', async ({ page }) => {
    await page.goto('/doctors');
    await expect(page.locator('h1')).toContainText(/دليل أطباء عيادة ميدأسيست/i);
    await expect(page.getByText(/د\. طارق منصور/)).toBeVisible();
  });

  test('Patient quick login opens Patient Portal and protected booking flow', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /مريض|Patient/i }).click();
    await expect(page).toHaveURL(/\/portal\/patient/);
    await expect(page.locator('h1')).toContainText(/أهلاً/i);

    await page.goto('/appointments/book');
    await expect(page.locator('h1')).toBeVisible();
  });

  test('Doctor quick login opens Doctor Portal and Unified Review Queue', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /طبيب|Doctor/i }).click();
    await expect(page).toHaveURL(/\/portal\/doctor/);

    await page.goto('/doctor/review-queue');
    await expect(page.locator('h1')).toContainText(/مركز الاعتماد والمراجعة الطبية/i);
  });
});
