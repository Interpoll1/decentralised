import { test, expect } from '@playwright/test';
import { makePoll, mockRelay, navigate } from './support/relay.mjs';

const PALETTE = {
  dark: { chrome: '#040506' },
  light: { chrome: '#f6f6f6' },
};

async function prepare(context, preference) {
  await mockRelay(context);
  await context.addInitScript(preference => {
    localStorage.setItem('theme', 'light'); // legacy key must not decide the theme
    if (preference) localStorage.setItem('interpoll_theme_preference_v2', preference);
    localStorage.setItem('theme-preservation-marker', 'keep-existing-data');
    localStorage.setItem('interpoll_onboarding_complete', 'true');
    localStorage.setItem('interpoll_bit_tour_v1', 'done');
    localStorage.setItem('interpoll_bit_navswap_v1', '1');
    localStorage.setItem('interpoll_moderation_onboarding_complete', 'skipped');
  }, preference);
}

// WCAG contrast of an element's text against its composited background.
async function contrastOf(locator, property = 'color') {
  return locator.evaluate((element, property) => {
    const channels = color => color.match(/[\d.]+/g).map(Number);
    const luminance = rgb => rgb.slice(0, 3).map(v => {
      v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const page = channels(getComputedStyle(document.body).backgroundColor);
    let background = page.slice(0, 3);
    const ancestors = []; for (let n = element.parentElement; n; n = n.parentElement) ancestors.unshift(n);
    for (const n of ancestors) {
      const c = channels(getComputedStyle(n).backgroundColor), alpha = c[3] ?? 1;
      background = background.map((value, i) => c[i] * alpha + value * (1 - alpha));
    }
    const own = channels(getComputedStyle(element).backgroundColor);
    const ownAlpha = own[3] ?? 1;
    const fill = background.map((value, i) => own[i] * ownAlpha + value * (1 - ownAlpha));
    // 'fill' compares the element's own background to what is behind it (a pill/button
    // must be visible); 'color' compares its text to its own fill.
    const a = luminance(property === 'fill' ? fill : channels(getComputedStyle(element).color));
    const b = luminance(property === 'fill' ? background : fill);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }, property);
}

async function checkTheme(page, theme) {
  const paint = await page.evaluate(() => ({
    dark: document.documentElement.classList.contains('dark'),
    chrome: document.querySelector('meta[name="theme-color"]').content,
  }));
  expect(paint.dark).toBe(theme === 'dark');
  expect(paint.chrome).toBe(PALETTE[theme].chrome);
}

for (const colorScheme of ['light', 'dark']) {
  test(`a fresh visitor starts in dark mode even with a ${colorScheme} OS`, async ({ context, page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await prepare(context);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto('/home');
    await expect(page.locator('.hp-root')).toBeVisible();
    await checkTheme(page, 'dark');
    expect(await page.evaluate(() => localStorage.getItem('interpoll_theme_preference_v2'))).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('theme-preservation-marker'))).toBe('keep-existing-data');
    expect(errors).toEqual([]);
  });
}

for (const theme of ['light', 'dark']) {
  for (const viewport of [{ width: 375, height: 812 }, { width: 1440, height: 1000 }]) {
    test(`${theme} Home keeps active controls readable at ${viewport.width}px`, async ({ context, page }, testInfo) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await prepare(context, theme === 'light' ? 'light' : undefined);
      await page.goto('/home');
      await expect(page.locator('.hp-root')).toBeVisible();
      await checkTheme(page, theme);
      const activePill = page.locator('.scope-pill.active:visible, .scope-tab.active:visible').first();
      expect(await contrastOf(activePill)).toBeGreaterThanOrEqual(4.5);
      if (viewport.width < 768) {
        // Phone pills are solid; the desktop segmented control uses a raised thumb instead.
        expect(await contrastOf(activePill, 'fill')).toBeGreaterThanOrEqual(3);
        expect(await contrastOf(page.locator('.nav-item.active:not(.nav-item--fab) .nav-label, .nav-item.active:not(.nav-item--fab)').first()))
          .toBeGreaterThanOrEqual(3);
      }
      const category = page.locator('.tag-chip.active:visible, .feed-cat-pill.active:visible').first();
      if (await category.count()) expect(await contrastOf(category)).toBeGreaterThanOrEqual(4.5);
      if (viewport.width >= 768) {
        const brand = page.locator('.atn-name');
        expect(await contrastOf(brand)).toBeGreaterThanOrEqual(4.5);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ animations: 'disabled', path: testInfo.outputPath(`home-${theme}.png`) });
    });
  }
}

test('theme switch works with the keyboard and persists across routes and reloads', async ({ context, page }) => {
  await prepare(context);
  await page.goto('/settings');
  const control = page.getByRole('switch', { name: 'Dark mode' });
  await expect(control).toBeChecked();
  await checkTheme(page, 'dark');
  await control.focus(); await page.keyboard.press('Space');
  await expect(control).not.toBeChecked(); await checkTheme(page, 'light');
  expect(await page.evaluate(() => localStorage.getItem('interpoll_theme_preference_v2'))).toBe('light');
  await page.reload(); await expect(control).not.toBeChecked(); await checkTheme(page, 'light');
  await navigate(page, '/home'); await checkTheme(page, 'light');
  await page.goto('/settings');
  await page.locator('.theme-toggle').click();
  await expect(control).toBeChecked();
  await page.reload(); await expect(control).toBeChecked(); await checkTheme(page, 'dark');
});

test('light poll page keeps the vote button readable once an answer is picked', async ({ context, page }) => {
  await prepare(context, 'light');
  await page.goto('/poll/' + makePoll().id);
  await page.getByText('Friday evening', { exact: true }).click();
  const submit = page.getByRole('button', { name: 'Submit Vote', exact: true });
  await expect(submit).toBeEnabled();
  await checkTheme(page, 'light');
});

const FLAVOR_IDS = ['mint', 'amber', 'sakura', 'ocean', 'ultraviolet', 'mono'];
for (const theme of ['dark', 'light']) {
  test(`every ${theme} flavor keeps the active pill readable and survives a reload`, async ({ context, page }) => {
    await prepare(context, theme === 'light' ? 'light' : undefined);
    await page.goto('/settings');
    for (const id of FLAVOR_IDS) {
      await page.locator(`[data-flavor-id="${id}"]`).click();
      await expect(page.locator(`[data-flavor-id="${id}"]`)).toHaveAttribute('aria-checked', 'true');
      const contrast = await contrastOf(page.locator('.settings-tab.active').first());
      expect(contrast, `${theme}/${id}`).toBeGreaterThanOrEqual(4.5);
    }
    await page.locator('[data-flavor-id="ocean"]').click();
    await page.reload();
    await expect(page.locator('[data-flavor-id="ocean"]')).toHaveAttribute('aria-checked', 'true');
    expect(await page.evaluate(() => document.documentElement.dataset.flavor)).toBe('ocean');
  });
}

test('the Konami code unlocks the secret Pocket flavor', async ({ context, page }) => {
  await prepare(context);
  await page.goto('/settings');
  await expect(page.locator('[data-flavor-id="mint"]')).toBeVisible();
  await expect(page.locator('[data-flavor-id="pocket"]')).toHaveCount(0);
  await page.waitForFunction(() => !!document.querySelector('.delight-layer'));
  for (const key of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a']) {
    await page.keyboard.press(key);
  }
  await expect(page.locator('[data-flavor-id="pocket"]')).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await expect(page.locator('[data-flavor-id="pocket"]')).toBeVisible();
});
