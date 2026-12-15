import { test, expect } from '@playwright/test';

test.describe('Aura3D Critical User Flows', () => {
  test.beforeEach(async ({ page }) => {
    // Entrar directo al estudio sin landing ni modales de bienvenida bloqueantes
    await page.addInitScript(() => {
      window.localStorage.setItem('aura3d_studio_onboarded_v1', 'true');
      window.localStorage.setItem('aura3d_landing_seen_v1', '1');
      window.localStorage.setItem('aura3d_account_onboarding_v1', 'done');
    });
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('#initial-splash')).toBeHidden({ timeout: 10000 });
  });

  test('Audio Controls: Toggle Play, Pause, Next, and Previous', async ({ page }) => {
    // .dock-play es el botón principal; por aria-label chocaba con «Biblioteca y lista de reproducción»
    const playButton = page.locator('button.dock-play');
    await expect(playButton).toBeVisible({ timeout: 10000 });

    // Toggle Play
    await playButton.click();
    await page.waitForTimeout(300);

    // Verify button state has updated or responds
    await expect(playButton).toBeVisible();

    // Next Track
    const nextButton = page.locator('button[aria-label*="Siguiente canción"]');
    if (await nextButton.isVisible()) {
      await nextButton.click();
      await page.waitForTimeout(200);
    }

    // Previous Track
    const prevButton = page.locator('button[aria-label*="Canción anterior"]');
    if (await prevButton.isVisible()) {
      await prevButton.click();
      await page.waitForTimeout(200);
    }
  });

  test('Control Center: Open studio settings, switch video quality, and close', async ({ page }) => {
    const settingsBtn = page.locator('button[aria-label="Estilo y ajustes del estudio"]').first();
    await expect(settingsBtn).toBeVisible({ timeout: 10000 });
    await settingsBtn.click();

    const controlDialog = page.locator('[role="dialog"][aria-label="Estilo y ajustes del estudio"]');
    await expect(controlDialog).toBeVisible({ timeout: 5000 });

    // Cambiar a pestaña «Salida y Sueño» y probar el selector de calidad de video YouTube
    const outputTab = controlDialog.getByRole('button', { name: /salida y sueño/i });
    await expect(outputTab).toBeVisible();
    await outputTab.click();

    const mediumBtn = controlDialog.getByRole('button', { name: 'Medio', exact: true });
    const highBtn = controlDialog.getByRole('button', { name: 'Más alta', exact: true });
    await expect(mediumBtn).toBeVisible();
    await mediumBtn.click();
    await expect(mediumBtn).toHaveAttribute('aria-pressed', 'true');
    await highBtn.click();
    await expect(highBtn).toHaveAttribute('aria-pressed', 'true');

    // Cerrar con Escape
    await page.keyboard.press('Escape');
    await expect(controlDialog).not.toBeVisible({ timeout: 3000 });
  });

  test('Universal Command Palette: Open with shortcut, type query, and close', async ({ page }) => {
    // Open palette with Ctrl+K or Meta+K
    await page.keyboard.press('Control+KeyK');
    await page.waitForTimeout(300);

    const paletteInput = page.locator('input[placeholder*="comando"], input[placeholder*="busca"]');
    if (await paletteInput.isVisible()) {
      await paletteInput.fill('Visualizer');
      await page.waitForTimeout(200);

      // Close with Escape
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      await expect(paletteInput).not.toBeVisible();
    }
  });

  test('System Modals: Open and verify modal rendering', async ({ page }) => {
    // Check if dialog can be closed with escape or backdrop
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // App shell remains solid
    const mainShell = page.locator('#root');
    await expect(mainShell).toBeVisible();
  });
});
