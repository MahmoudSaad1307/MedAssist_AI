import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * Opens a page and waits until it has settled: the data has loaded and every fade-in has finished. Content fades in
 * over 0.7 s (ScrollAnimation), and scanning half-way through measures half-transparent text as too faint, so the
 * same page used to pass or fail depending on timing.
 */
async function openSettled(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined)))
  );
}

test.describe('MedAssist Clinic Accessibility Audits (WCAG 2.2 AA)', () => {
  test('Public clinic landing page passes axe accessibility scan', async ({ page }) => {
    await openSettled(page, '/');
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test('Doctors directory passes accessibility scan', async ({ page }) => {
    await openSettled(page, '/doctors');
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test('Login page passes accessibility scan', async ({ page }) => {
    await openSettled(page, '/login');
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test('Education library passes accessibility scan', async ({ page }) => {
    await openSettled(page, '/education');
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });
});
