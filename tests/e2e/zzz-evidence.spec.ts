import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { accountA, accountB, api, login, setupHousehold, twoContexts } from './helpers';

test('конфликт версии сохраняет черновик, а истёкшая сессия возвращает ко входу один раз', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'Доказательные снимки создаются один раз в Chromium');
  let contextA: BrowserContext;
  let contextB: BrowserContext;
  let pageA: Page;
  let pageB: Page;
  ({ contextA, contextB, pageA, pageB } = await twoContexts(browser));
  const setup = await (await contextA.request.get('/api/setup/status')).json();
  if (setup.setup_required) {
    await setupHousehold(pageA);
    await pageA.goto('/us');
    await pageA.getByRole('button', { name: 'Создать приглашение' }).click();
    const invite = await pageA.getByLabel('Ссылка действует 48 часов').inputValue();
    await pageB.goto(invite);
    await pageB.getByLabel('Ваше имя').fill(accountB.name);
    await pageB.getByLabel('Логин').fill(accountB.login);
    await pageB.getByLabel('Пароль').fill(accountB.password);
    await pageB.getByRole('button', { name: 'Присоединиться' }).click();
    await expect(pageB).toHaveURL(/\/today$/);
  } else {
    await login(pageA, accountA);
    await login(pageB, accountB);
  }

  const me = await api<any>(contextA, '/auth/me');
  const categories = (await api<any>(contextA, '/categories')).items;
  // This isolated test family may already have favourites from scenarios A–F.
  for (const preset of (await api<any>(contextA, '/presets?limit=200')).items) {
    if (preset.favorite) await api(contextA, `/presets/${preset.id}/favorite`, {
      method: 'PUT', data: { favorite: false, position: 0 },
    });
  }
  const favoriteTitles = ['Приготовить ужин', 'Полить растения', 'Проверить календарь', 'Разобрать бельё'];
  const favorites: any[] = [];
  for (const [position, title] of favoriteTitles.entries()) {
    const preset = await api<any>(contextA, '/presets', { method: 'POST', data: {
      title, unit: 'Одно выполнение', category_id: categories[position % 2].id,
      mode: 'base', default_allocations: 'recorder',
    } });
    await api(contextA, `/presets/${preset.id}/favorite`, { method: 'PUT', data: { favorite: true, position } });
    favorites.push(preset);
  }

  await pageA.setViewportSize({ width: 390, height: 844 });
  await pageA.emulateMedia({ reducedMotion: 'reduce' });
  await pageA.goto('/today');
  await expect(pageA.getByRole('button', { name: /^Отметить:/ })).toHaveCount(4);
  for (const title of favoriteTitles) {
    await expect(pageA.getByRole('button', { name: `Отметить: ${title}` })).toBeVisible();
  }
  await expect(pageA.getByText(`Выполняет ${me.user.name}`).first()).toBeVisible();
  await pageA.evaluate(() => document.fonts.ready);
  await pageA.screenshot({ path: '.impeccable/review/e2e-home-390.png', fullPage: true });

  const target = favorites[0];
  await pageA.goto(`/presets/${target.id}`);
  await pageA.getByLabel('Название').fill('Черновик названия — не потерять');
  await api(contextB, `/presets/${target.id}`, { method: 'PATCH', data: {
    expected_version: target.version,
    title: 'Изменено партнёром',
  } });
  await pageA.getByRole('button', { name: 'Сохранить действие' }).click();
  await expect(pageA.getByRole('alert')).toContainText(/измен|обнов|конфликт/i);
  await expect(pageA.getByLabel('Название')).toHaveValue('Черновик названия — не потерять');
  await pageA.evaluate(() => document.fonts.ready);
  await pageA.screenshot({ path: '.impeccable/review/e2e-version-conflict-390.png', fullPage: true });

  async function reauthenticate(account: typeof accountA) {
    await expect(pageA).toHaveURL(/\/login\?returnTo=/);
    await expect(pageA.getByRole('status')).toContainText('тот же аккаунт');
    await expect(pageA.getByLabel('Пароль')).toHaveValue('');
    const stored = await pageA.evaluate(() => JSON.stringify([localStorage, sessionStorage, history.state]));
    expect(stored).not.toContain('Черновик');
    expect(stored).not.toContain(accountA.password);
    await pageA.getByLabel('Логин').fill(account.login);
    await pageA.getByLabel('Пароль').fill(account.password);
    await pageA.getByRole('button', { name: 'Войти' }).click();
  }

  await contextA.clearCookies();
  await pageA.getByRole('button', { name: 'Сохранить действие' }).click();
  await reauthenticate(accountA);
  await expect(pageA.getByLabel('Название')).toHaveValue('Черновик названия — не потерять');
  await pageA.getByRole('button', { name: 'Сохранить действие' }).click();
  await expect(pageA.getByRole('alert')).toContainText(/измен|обнов|конфликт/i);

  await pageA.goto('/shopping');
  const addShopping = pageA.getByRole('button', { name: 'Добавить покупку' });
  await addShopping.click();
  const shopping = pageA.getByRole('dialog', { name: 'Добавить в список' });
  await shopping.getByLabel('Что купить').fill('Кофе');
  await shopping.getByLabel('Заметка').fill('Черновик Полины');
  await contextA.clearCookies();
  await shopping.getByRole('button', { name: 'Добавить', exact: true }).click();
  await reauthenticate(accountA);
  await expect(shopping.getByLabel('Что купить')).toHaveValue('Кофе');
  await expect(shopping.getByLabel('Заметка')).toHaveValue('Черновик Полины');

  await contextA.clearCookies();
  await shopping.getByRole('button', { name: 'Добавить', exact: true }).click();
  await reauthenticate(accountB);
  await addShopping.click();
  await expect(shopping.getByLabel('Что купить')).toHaveValue('');
  await expect(shopping.getByLabel('Заметка')).toHaveValue('');
  await shopping.getByLabel('Заметка').fill('Черновик Тимофея');
  await pageA.keyboard.press('Escape');
  await pageA.getByRole('link', { name: 'Мы', exact: true }).click();
  await pageA.getByRole('button', { name: 'Выйти', exact: true }).click();
  await expect(pageA).toHaveURL(/\/login$/);
  await login(pageA, accountA);
  await pageA.getByRole('link', { name: 'Покупки', exact: true }).click();
  await addShopping.click();
  await expect(shopping.getByLabel('Заметка')).toHaveValue('');

  await pageA.goto('/today');
  await contextA.clearCookies();
  let documents = 0;
  pageA.on('request', request => {
    if (request.isNavigationRequest() && request.frame() === pageA.mainFrame() && request.resourceType() === 'document') documents += 1;
  });
  await pageA.reload();
  await expect(pageA).toHaveURL(/\/login\?returnTo=%2Ftoday$/);
  await expect(pageA.getByRole('status')).toBeVisible();
  await pageA.waitForTimeout(1_500);
  expect(documents).toBe(1);
  await pageA.evaluate(() => document.fonts.ready);
  await pageA.screenshot({ path: '.impeccable/review/e2e-expired-session-390.png', fullPage: true });

  await contextA.close();
  await contextB.close();
});
