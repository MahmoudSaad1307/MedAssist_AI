import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

async function setLanguage(page: Page, language: 'en' | 'ar') {
  await page.addInitScript((selectedLanguage) => {
    localStorage.setItem('medassist_dev_settings_v1', JSON.stringify({ role: 'doctor', language: selectedLanguage }));
  }, language);
}

test.describe('Marwan lab review and explainer', () => {
  for (const language of ['en', 'ar'] as const) {
    test(`review, generate a cited draft and approve in ${language}`, async ({ page }) => {
      await setLanguage(page, language);
      await page.goto('/medical-records/lab-review?documentId=mdoc_demo_001');
      await expect(page.getByRole('heading', { name: language === 'en' ? 'Lab extraction review' : 'مراجعة نتائج التحاليل المستخرجة' })).toBeVisible();
      const verify = page.getByRole('button', { name: language === 'en' ? 'Verify result' : 'التحقق من النتيجة' }).first();
      await verify.click();
      await expect(page.getByText(language === 'en' ? 'Doctor verified' : 'تم التحقق بواسطة الطبيب', { exact: true }).first()).toBeVisible();
      await page.getByRole('link', { name: language === 'en' ? 'Open lab explainer' : 'فتح شرح التحاليل' }).click();
      await expect(page.getByRole('heading', { name: language === 'en' ? 'Lab report explainer' : 'شرح تقرير التحاليل' })).toBeVisible();
      await expect(page.getByText(language === 'en' ? 'Doctor verified' : 'تم التحقق بواسطة الطبيب', { exact: true }).first()).toBeVisible();
      await page.getByRole('button', { name: language === 'en' ? 'Generate explanation draft' : 'إنشاء مسودة شرح' }).click();
      await expect(page.getByText(language === 'en' ? 'AI draft · pending doctor approval' : 'مسودة ذكاء اصطناعي · بانتظار اعتماد الطبيب', { exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: language === 'en' ? 'Sources' : 'المصادر', exact: true })).toBeVisible();
      await page.getByRole('button', { name: language === 'en' ? 'Approve' : 'اعتماد' }).click();
      await expect(page.getByText(language === 'en' ? 'Doctor approved' : 'معتمد من الطبيب', { exact: true })).toBeVisible();
    });
  }

  test('review is operable using keyboard only', async ({ page }) => {
    await setLanguage(page, 'en');
    await page.goto('/medical-records/lab-review?documentId=mdoc_demo_001');
    await expect(page.getByRole('heading', { name: 'Lab extraction review' })).toBeVisible();
    const verifyLabel = 'Verify result';
    let focused = false;
    for (let index = 0; index < 80 && !focused; index += 1) {
      await page.keyboard.press('Tab');
      focused = await page.evaluate((label) => document.activeElement?.textContent?.trim() === label, verifyLabel);
    }
    expect(focused).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.getByText('Doctor verified', { exact: true }).first()).toBeVisible();
  });
});
