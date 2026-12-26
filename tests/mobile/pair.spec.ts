import { devices, expect, test, webkit } from '@playwright/test';
import { accountA, accountB, api, expectNoHorizontalOverflow, login, setupHousehold } from '../e2e/helpers';

test('мобильная пара: вход, быстрая отметка и синхронизация без перезагрузки', async ({ browser, baseURL }) => {
  const options = { baseURL, locale: 'ru-RU', timezoneId: 'Europe/Moscow' };
  const safari = await webkit.launch();
  const a = await browser.newContext({ ...devices['Pixel 7'], ...options });
  const b = await safari.newContext({ ...devices['iPhone 13'], ...options });
  try {
    const first = await a.newPage();
    const second = await b.newPage();
    await setupHousehold(first);
    const { token } = await api<{ token: string }>(a, '/invitations', { method: 'POST', data: {} });
    await second.goto(`/join#token=${token}`);
    await second.getByLabel('Ваше имя').fill(accountB.name);
    await second.getByLabel('Логин').fill(accountB.login);
    await second.getByLabel('Пароль').fill(accountB.password);
    await second.getByRole('button', { name: 'Присоединиться' }).tap();
    await expect(second).toHaveURL(/\/today$/);

    for (const [page, account] of [[first, accountA], [second, accountB]] as const) {
      await page.context().clearCookies();
      await login(page, account);
      await expectNoHorizontalOverflow(page);
      const manifest = await page.locator('link[rel=manifest]').getAttribute('href');
      expect(manifest).toBeTruthy();
      const response = await page.request.get(manifest!);
      expect(await response.json()).toMatchObject({ start_url: '/today', display: 'standalone' });
      await expect.poll(() => page.evaluate(async () =>
        (await navigator.serviceWorker.getRegistration())?.active?.state,
      )).toBe('activated');
    }

    const categories = await api<{ items: { id: number }[] }>(a, '/categories');
    const preset = await api<{ id: number }>(a, '/presets', { method: 'POST', data: {
      title: 'Полить мяту', unit: 'раз', category_id: categories.items[0].id, mode: 'base',
    } });
    await api(a, `/presets/${preset.id}/favorite`, { method: 'PUT', data: { favorite: true, position: 0 } });
    await first.reload();
    await first.getByRole('button', { name: 'Отметить: Полить мяту' }).tap();
    await expect.poll(async () => (await api<{ total: number }>(b, '/events')).total).toBe(1);

    await Promise.all([first.goto('/shopping'), second.goto('/shopping')]);
    await first.getByRole('button', { name: 'Добавить покупку' }).tap();
    await first.getByLabel('Что купить').fill('Лимоны');
    await first.getByRole('button', { name: 'Добавить', exact: true }).tap();
    const buy = second.getByRole('checkbox', { name: 'Куплено: Лимоны' });
    await expect(buy).toBeVisible({ timeout: 25_000 });
    await buy.tap();
    await expect(second.getByText('Куплено вами')).toBeVisible();
    await expect(first.getByText('Куплено партнёром')).toBeVisible({ timeout: 25_000 });
    await Promise.all([first, second].map(expectNoHorizontalOverflow));
  } finally {
    await Promise.all([a.close(), b.close()]);
    await safari.close();
  }
});
