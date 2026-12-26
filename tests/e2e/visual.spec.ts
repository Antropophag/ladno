import { expect, test } from '@playwright/test';
import { accountA, api, expectNoHorizontalOverflow, login, watchPageErrors } from './helpers';

test.describe('реальное приложение: адаптивность и браузерная совместимость', () => {
  let authCookies: Awaited<ReturnType<import('@playwright/test').BrowserContext['cookies']>>;

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ locale: 'ru-RU', timezoneId: 'Europe/Moscow' });
    const page = await context.newPage();
    await login(page, accountA);
    authCookies = await context.cookies();
    await context.close();
  });

  test.beforeEach(async ({ context, page }) => {
    await context.addCookies(authCookies);
    await page.goto('/today');
    await expect(page.getByRole('heading', { name: 'Сегодня', exact: true })).toBeVisible();
  });

  test('шесть обязательных скриншотов реальных экранов', async ({ page, browserName }) => {
    const errors = watchPageErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const presets = (await api<any>(page.context(), '/presets')).items;
    const editorPath = presets.length ? `/presets/${presets[0].id}` : '/presets/new';
    const shots = [
      { path: '/today', width: 390, height: 844, name: 'home-390' },
      { path: editorPath, width: 390, height: 844, name: 'preset-editor-390' },
      { path: '/shopping', width: 390, height: 844, name: 'shopping-390' },
      { path: '/contribution', width: 390, height: 844, name: 'contribution-390' },
      { path: '/today', width: 1440, height: 900, name: 'home-1440' },
      { path: '/contribution', width: 1440, height: 900, name: 'contribution-1440' },
    ];
    for (const shot of shots) {
      await page.setViewportSize({ width: shot.width, height: shot.height });
      await page.goto(shot.path);
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.getByText('Загружаем общее пространство…')).toBeHidden();
      await expect(page.getByLabel('Загрузка отчёта')).toBeHidden();
      await page.evaluate(() => document.fonts.ready);
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: `.impeccable/review/e2e-${shot.name}${browserName === 'chromium' ? '' : `-${browserName}`}.png`,
        fullPage: true,
      });
    }
    expect(errors).toEqual([]);
  });

  for (const width of [320, 360, 390, 430, 768, 1440]) {
    test(`нет горизонтального переполнения при ${width}px`, async ({ page }) => {
      const errors = watchPageErrors(page);
      await page.setViewportSize({ width, height: width < 600 ? 700 : 900 });
      for (const path of ['/today', '/tasks?tab=presets', '/shopping', '/contribution', '/us']) {
        await page.goto(path);
        await expect(page.locator('h1')).toBeVisible();
        await expectNoHorizontalOverflow(page);
      }
      expect(errors).toEqual([]);
    });
  }

  test('увеличенный текст, reduced motion, фокус и открытая мобильная панель', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/shopping');
    await page.addStyleTag({ content: 'html { font-size: 125% !important; }' });
    await page.getByRole('button', { name: 'Добавить покупку' }).click();
    await expect(page.getByRole('dialog', { name: 'Добавить в список' })).toBeVisible();
    await page.getByLabel('Что купить').focus();
    await expect(page.getByLabel('Что купить')).toBeFocused();
    await page.getByLabel('Что купить').fill('Очень длинное название продукта для проверки переноса на узком экране');
    await expectNoHorizontalOverflow(page);
    const nav = page.getByRole('navigation', { name: 'Основные разделы' });
    await expect(nav).toBeVisible();
    const box = await nav.boundingBox();
    expect(box && box.y + box.height <= 568).toBeTruthy();
  });

  test('страница входа стабильна без сессии и после её истечения', async ({ browser }) => {
    const signedOut = await browser.newContext({ locale: 'ru-RU' });
    const page = await signedOut.newPage();
    let documents = 0;
    page.on('request', request => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame() && request.resourceType() === 'document') documents += 1;
    });
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Войти' })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: '.impeccable/review/e2e-login-390.png', fullPage: true });
    documents = 0;
    await page.waitForTimeout(1_500);
    expect(documents).toBe(0);
    await page.getByLabel('Логин').fill(accountA.login);
    await page.getByLabel('Пароль').fill('неправильный пароль');
    await page.getByRole('button', { name: 'Войти' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByLabel('Логин')).toHaveValue(accountA.login);
    expect(documents).toBe(0);

    await page.getByLabel('Пароль').fill(accountA.password);
    await page.getByRole('button', { name: 'Войти' }).click();
    await expect(page).toHaveURL(/\/today$/);
    await signedOut.clearCookies();
    documents = 0;
    await page.goto('/today');
    await expect(page).toHaveURL(/\/login(?:\?|$)/);
    await page.waitForTimeout(1_500);
    expect(documents).toBeLessThanOrEqual(2);
    await signedOut.close();
  });
});
