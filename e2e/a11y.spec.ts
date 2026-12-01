import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('MedAssist Clinic Accessibility Audits (WCAG 2.2 AA)', () => {
  test('Public clinic landing page passes axe accessibility scan', async ({ page }) => {
    await page.goto('/');
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test('Doctors directory passes accessibility scan', async ({ page }) => {
    await page.goto('/doctors');
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test('Login page passes accessibility scan', async ({ page }) => {
    await page.goto('/login');
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test('Education library passes accessibility scan', async ({ page }) => {
    await page.goto('/education');
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });
});


type AxeViolations = Awaited<ReturnType<AxeBuilder['analyze']>>['violations'];

/** Compact, readable summary so a failing run shows rule, ratio, colours and target instead of 400 lines. */
function summarizeViolations(violations: AxeViolations) {
  return violations.flatMap((violation) =>
    violation.nodes.map((node) => {
      const data = (node.any[0]?.data ?? {}) as Record<string, unknown>;
      return {
        rule: violation.id,
        target: node.target.join(' '),
        ...(violation.id === 'color-contrast'
          ? { ratio: data.contrastRatio, fg: data.fgColor, bg: data.bgColor, size: data.fontSize }
          : { problem: node.failureSummary?.split('\n')[1]?.trim() }),
      };
    }),
  );
}

test.describe('Medical Records accessibility — EN/AR, light/dark', () => {
  const routes = [
    { path: '/medical-records', en: 'Medical documents', ar: 'المستندات الطبية' },
    { path: '/medical-records/document/mdoc_demo_001', en: 'sample-cbc-report.pdf', ar: 'sample-cbc-report.pdf' },
    { path: '/medical-records/lab-review?documentId=mdoc_demo_001', en: 'Lab extraction review', ar: 'مراجعة نتائج التحاليل المستخرجة' },
    { path: '/medical-records/lab-explainer', en: 'Lab report explainer', ar: 'شرح تقرير التحاليل' },
  ] as const;

  for (const language of ['en', 'ar'] as const) {
    for (const theme of ['light', 'dark'] as const) {
      for (const route of routes) {
        test(`${route.path} passes axe in ${language}/${theme}`, async ({ page }) => {
          await page.addInitScript(({ selectedLanguage, selectedTheme }) => {
            localStorage.setItem('medassist_dev_settings_v1', JSON.stringify({
              role: 'doctor',
              language: selectedLanguage,
              theme: selectedTheme,
            }));
            localStorage.setItem('medassist_auth_user', JSON.stringify({
              user_id: 'usr_doc_003',
              email: 'dr.tarek@clinic.medassist.local',
              full_name: 'Dr Tarek Test',
              role: 'doctor',
              patient_id: null,
              doctor_id: 'doc_003',
              preferred_language: selectedLanguage,
            }));
            localStorage.setItem('medassist_auth_token', 'mock_jwt_doctor_e2e');
          }, { selectedLanguage: language, selectedTheme: theme });
          await page.goto(route.path);
          await expect(page.getByRole('heading', { name: language === 'en' ? route.en : route.ar }).first()).toBeVisible();

          const results = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
            .analyze();
          expect(summarizeViolations(results.violations)).toEqual([]);
        });
      }
    }
  }
});
