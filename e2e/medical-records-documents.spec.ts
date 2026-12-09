import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

async function setLanguage(page: Page, language: 'en' | 'ar') {
  await page.addInitScript((selectedLanguage) => {
    localStorage.setItem('medassist_dev_settings_v1', JSON.stringify({ role: 'doctor', language: selectedLanguage }));
  }, language);
}

test.describe('Marwan medical documents', () => {
  for (const language of ['en', 'ar'] as const) {
    test(`upload, list, detail and retry in ${language}`, async ({ page }) => {
      await setLanguage(page, language);
      await page.goto('/medical-records');
      const expectedHeading = language === 'en' ? 'Medical documents' : 'المستندات الطبية';
      await expect(page.getByRole('heading', { name: expectedHeading })).toBeVisible();

      const fileInput = page.locator('input[type="file"]');
      await fileInput.setInputFiles({
        name: `task2-${language}.pdf`,
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4 synthetic fixture'),
      });
      const uploadButton = page.getByRole('button', { name: language === 'en' ? 'Upload document' : 'رفع المستند' });
      await uploadButton.click();
      const uploadStatus = page.locator('[role="status"][aria-atomic="true"]');
      await expect(uploadStatus).toContainText(language === 'en' ? 'Upload complete' : 'اكتمل الرفع', { timeout: 10000 });
      const uploadedDocument = page.getByRole('row').filter({ hasText: `task2-${language}.pdf` });
      await expect(uploadedDocument).toBeVisible();
      await uploadedDocument.getByRole('link', { name: language === 'en' ? /Open details for/ : /فتح تفاصيل/ }).click();
      await expect(page.getByRole('heading', { name: `task2-${language}.pdf` })).toBeVisible();
      await page.getByRole('link', { name: language === 'en' ? 'Back to documents' : 'العودة إلى المستندات' }).click();

      const failedDocument = page.getByRole('row').filter({ hasText: 'sample-failed-upload.pdf' });
      await expect(failedDocument).toBeVisible();
      await failedDocument.getByRole('link').click();
      await expect(page.getByRole('heading', { name: 'sample-failed-upload.pdf' })).toBeVisible();
      await page.getByRole('button', { name: language === 'en' ? 'Retry processing' : 'إعادة محاولة المعالجة' }).click();
      // The retry confirmation is a polite live region on the detail page, not the upload panel.
      await expect(page.getByRole('status').filter({ hasText: language === 'en' ? 'Uploaded' : 'تم الرفع' })).toBeVisible();
    });
  }

  test('patient role is redirected from a direct doctor route to a localised access-denied state', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('medassist_dev_settings_v1', JSON.stringify({ role: 'patient', language: 'ar' }));
    });
    await page.goto('/medical-records/lab-review?documentId=mdoc_demo_001');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('alert')).toHaveText('هذه الصفحة متاحة للأطباء ومسؤولي النظام فقط.');
  });

});
