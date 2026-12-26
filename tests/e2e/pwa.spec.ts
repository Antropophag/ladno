import { expect, test } from '@playwright/test';

test.skip(({ browserName }) => browserName !== 'chromium', 'Проверяем Service Worker в Chromium');

test('Холодный старт «Сегодня» <500 кБ JS, затем первый переход в «Покупки» без сети', async ({ page, context }) => {
  const responses: Record<string, unknown> = {
    '/api/setup/status': { setup_required: false },
    '/api/auth/me': {
      user: { id: 1, name: 'Полина' }, partner: null,
      household: { id: 1, name: 'Дом', version: 1 }, csrf_token: 'test',
    },
    '/api/tasks': {
      items: [{ id: 1, title: 'Почта', due_date: new Date().toISOString().slice(0, 10), status: 'open', version: 1 }],
      total: 1,
    },
    '/api/activity/progress': { streak: 0, week: [], achievements: [] },
    '/api/reports/contribution': { members: [], coverage: { included: 0, total: 0 } },
  };
  await page.route('**/api/**', route => route.fulfill({
    json: responses[new URL(route.request().url()).pathname] ?? { items: [], total: 0 },
  }));
  await page.goto('/today');
  await expect(page.getByRole('button', { name: 'Готово: Почта' })).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });

  // Count every script loaded by the page (including modulepreloads), not SW precache traffic.
  const scripts = await page.evaluate(() => performance.getEntriesByType('resource')
    .filter(entry => new URL(entry.name).pathname.endsWith('.js'))
    .map(entry => (entry as PerformanceResourceTiming).decodedBodySize));
  expect(scripts.length).toBeGreaterThan(0);
  expect(Math.min(...scripts)).toBeGreaterThan(0);
  expect(scripts.reduce((sum, size) => sum + size, 0)).toBeLessThan(500_000);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Сегодня', exact: true })).toBeVisible();
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  const cachedScripts: string[] = [];
  page.on('response', response => {
    if (response.fromServiceWorker() && response.ok() && response.url().endsWith('.js')) cachedScripts.push(response.url());
  });
  await page.getByRole('link', { name: 'Покупки' }).click();
  await expect(page.getByRole('heading', { name: 'Покупки', exact: true })).toBeVisible();
  expect(cachedScripts.length).toBeGreaterThan(0);
});

test.describe('Без установленного сервис-воркера', () => {
  test.use({ serviceWorkers: 'block' });

  test('Если модуль не загрузился, можно вернуться на Сегодня', async ({ page }) => {
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/auth/me') return route.fulfill({ json: {
        user: { id: 1, name: 'Полина' }, partner: null,
        household: { id: 1, name: 'Дом', version: 1 }, csrf_token: 'test',
      } });
      if (path === '/api/setup/status') return route.fulfill({ json: { setup_required: false } });
      return route.fulfill({ status: 503, json: {} });
    });
    await page.route('**/Shopping-*.js', route => route.abort());
    await page.goto('/shopping');
    await expect(page.getByRole('alert')).toContainText('Не удалось открыть раздел');
    await expect(page.getByRole('button', { name: 'Перезагрузить страницу' })).toBeVisible();
    await page.getByRole('link', { name: 'Сегодня' }).click();
    await expect(page.getByRole('heading', { name: 'Сегодня', exact: true })).toBeVisible();
  });
});

test('Новая версия ждёт подтверждения, затем обновляет страницу', async ({ page }) => {
  // Install the production worker under a different URL before the app registers /sw.js.
  await page.goto('/offline.html');
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js?previous');
    await navigator.serviceWorker.ready;
  });
  await page.goto('/login');
  await expect(page.getByText('Доступна новая версия')).toBeVisible();
  const controller = () => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL);
  expect(await controller()).toMatch(/\/sw\.js\?previous$/);
  await Promise.all([
    page.waitForEvent('load'),
    page.getByRole('button', { name: 'Обновить', exact: true }).click(),
  ]);
  expect(await controller()).toMatch(/\/sw\.js$/);
  await expect(page.getByText('Доступна новая версия')).toBeHidden();
});
