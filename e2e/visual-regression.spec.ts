import { test, expect, type Page } from '@playwright/test';

async function waitForAppReady(page: Page) {
  await page.goto('/');
  await expect(page.locator('#initial-splash')).toBeHidden();
  await expect(page.locator('main').first()).toBeVisible();
  await page.waitForFunction(
    () => (window as Window & { __auraShortcutsReady?: boolean }).__auraShortcutsReady === true
  );
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    window.focus();
  });
}

test.describe('Aura3D Visual Regression Test Suite', () => {
  test.beforeEach(async ({ page }) => {
    // Clear storage and enforce dark mode + completed onboarding for a deterministic test sandbox
    await page.addInitScript(() => {
      window.localStorage.clear();
      window.localStorage.setItem('aura3d_studio_onboarded_v1', 'true');
      window.localStorage.setItem('aura3d_theme_mode', 'dark');
      window.localStorage.setItem('aura3d_accent_color', 'cyan');
      document.documentElement.setAttribute('data-theme', 'dark');
    });
  });

  test('Landing and Studio Layout', async ({ page }) => {
    await waitForAppReady(page);

    // Snapshot Landing View across configured viewports
    await expect(page).toHaveScreenshot('landing.png', {
      maxDiffPixelRatio: 0.05,
      animations: 'disabled',
    });
  });

  test('Hero headline fits viewport without horizontal overflow', async ({ page }) => {
    await waitForAppReady(page);
    const hero = page.locator('#hero');
    await expect(hero).toBeVisible();
    const overflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth + 2;
    });
    expect(overflow).toBe(false);
  });

  test('Command Palette Visual Test', async ({ page }) => {
    await waitForAppReady(page);

    // Trigger Universal Command Palette via shortcut Ctrl+K
    await page.keyboard.press('Control+KeyK');
    const cmdPalette = page.locator('[role="combobox"]');
    await expect(cmdPalette).toBeVisible({ timeout: 15000 });

    await expect(page).toHaveScreenshot('command-palette.png', {
      maxDiffPixelRatio: 0.05,
      animations: 'disabled',
    });
  });
});
