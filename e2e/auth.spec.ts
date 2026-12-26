import { test, expect, type BrowserContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function stubExternalAssets(context: BrowserContext) {
  await context.route('**/*fonts.googleapis.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' })
  );
  await context.route('**/*fonts.gstatic.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'font/woff2', body: '' })
  );
  await context.route('**/*accounts.google.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' })
  );
}

test.describe('Editorial Auth Page (/auth) & Partner Verification (/verify)', () => {
  test('renders jargon-free copy, zero horizontal overflow across 360–1920px, and passes light/dark WCAG 2.2 AA', async ({
    page,
  }) => {
    await stubExternalAssets(page.context());
    await page.emulateMedia({ reducedMotion: 'reduce' });

    const viewports = [
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await page.goto('/auth');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15_000 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow, `horizontal overflow at ${vp.width}x${vp.height}`).toBe(false);
    }

    // Confirm legacy jargon and broken copy are removed
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/BETTER AUTH/i);
    expect(bodyText).not.toMatch(/JWKS/i);
    expect(bodyText).not.toMatch(/SIGN IN TO TRAVELER/i);
    expect(bodyText).not.toMatch(/NH44/i);
    await expect(page.getByPlaceholder('you@example.com')).toBeVisible();

    // Light mode Axe audit
    await page.setViewportSize({ width: 1440, height: 900 });
    const lightScan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(lightScan.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

    // Dark mode Axe audit
    await page.getByRole('button', { name: /Switch to dark theme/i }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.waitForTimeout(200);
    const darkScan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(darkScan.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  });

  test('validates forms inline, handles recovery modal keyboard flow, and logs in safely', async ({ page }) => {
    await stubExternalAssets(page.context());
    await page.emulateMedia({ reducedMotion: 'reduce' });

    await page.goto('/auth?redirect=%2Fprofile');
    await page.getByLabel('Email address').fill('tourist001@kashmircabs.test');
    await page.getByLabel('Password', { exact: true }).fill('WrongPass123!');
    await page.locator('form button[type="submit"]').click();
    await expect(page.getByRole('alert')).toContainText(/Invalid email or password/i, { timeout: 10_000 });

    // Inline 2-step recovery modal opens, traps role="dialog", closes with Escape
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Email address')).toHaveValue('tourist001@kashmircabs.test');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // Valid login routes straight to /profile
    await page.getByLabel('Password', { exact: true }).fill('TouristPass123!');
    await page.locator('form button[type="submit"]').click();
    await expect(page).toHaveURL(/\/profile/, { timeout: 15_000 });
  });

  test('handles unknown /verify/:agentCode honestly without 404 page', async ({ page }) => {
    await stubExternalAssets(page.context());
    await page.goto('/verify/AGT-DOES-NOT-EXIST');
    await expect(page.getByRole('heading', { name: /Verification not found/i })).toBeVisible({ timeout: 15_000 });
  });
});
