import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { signInAs as signIn } from './helpers/auth';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(results.violations.flatMap((violation) => violation.nodes.map((node) => `${violation.id}: ${node.target.join(' ')}`))).toEqual([]);
}

const text = {
  en: { myLabs: 'My Validated Lab Results', verify: 'Verify result', verified: 'Doctor verified', explainerLink: 'Open lab explainer', generate: 'Generate explanation draft', edit: 'Edit draft', editLabel: 'Edit explanation text', save: 'Save and approve', approved: 'Doctor approved', loading: 'Loading…' },
  ar: { myLabs: 'نتائج تحاليلي المعتمدة', verify: 'التحقق من النتيجة', verified: 'تم التحقق بواسطة الطبيب', explainerLink: 'فتح شرح التحاليل', generate: 'إنشاء مسودة شرح', edit: 'تعديل المسودة', editLabel: 'تعديل نص الشرح', save: 'حفظ واعتماد', approved: 'معتمد من الطبيب', loading: 'جارٍ التحميل…' },
} as const;

for (const language of ['en', 'ar'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    const t = text[language];

    test(`patient /my-labs passes axe in ${language}/${theme}`, async ({ page }) => {
      await signIn(page, 'patient', language, theme);
      await page.goto('/my-labs');
      await expect(page.getByRole('heading', { level: 1, name: t.myLabs })).toBeVisible();
      await expect(page.getByText(t.loading, { exact: true })).toHaveCount(0);
      await expectNoAxeViolations(page);
    });

    test(`explanation editor: edit, save and approve, passes axe in ${language}/${theme}`, async ({ page }) => {
      await signIn(page, 'doctor', language, theme);
      await page.goto('/medical-records/lab-review?documentId=mdoc_demo_001');
      await page.getByRole('button', { name: t.verify }).first().click();
      await expect(page.getByText(t.verified, { exact: true }).first()).toBeVisible();
      await page.getByRole('link', { name: t.explainerLink }).click();
      await page.getByRole('button', { name: t.generate }).click();
      await page.getByRole('button', { name: t.edit }).click();

      const editor = page.getByRole('textbox', { name: t.editLabel });
      await expect(editor).toBeVisible();
      await expectNoAxeViolations(page);

      await editor.fill('Synthetic wording reviewed by the doctor.');
      await page.getByRole('button', { name: t.save }).click();
      await expect(page.getByText(t.approved, { exact: true })).toBeVisible();
      await expect(page.getByText('Synthetic wording reviewed by the doctor.')).toBeVisible();
      await expect(editor).toHaveCount(0);
    });
  }
}

test('the explanation editor opens from the keyboard', async ({ page }) => {
  await signIn(page, 'doctor', 'en', 'light');
  await page.goto('/medical-records/lab-review?documentId=mdoc_demo_001');
  await page.getByRole('button', { name: text.en.verify }).first().click();
  await page.getByRole('link', { name: text.en.explainerLink }).click();
  await page.getByRole('button', { name: text.en.generate }).click();
  const editButton = page.getByRole('button', { name: text.en.edit });
  await expect(editButton).toBeVisible();
  await editButton.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: text.en.editLabel })).toBeVisible();
});
