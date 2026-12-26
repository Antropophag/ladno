import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { accountB, api, brandColor, login, setupHousehold, twoContexts, expectNoHorizontalOverflow } from './helpers';

test('исполнители, благодарности, прочтение и достижения на двух аккаунтах', async ({ browser, browserName }) => {
  const { contextA, contextB, pageA, pageB } = await twoContexts(browser);
  const setup = await contextA.request.get('/api/setup/status');
  if ((await setup.json()).setup_required) {
    await setupHousehold(pageA);
    const invite = await api<any>(contextA, '/invitations', { method: 'POST', data: {} });
    await pageB.goto(`/join#token=${invite.token}`);
    await pageB.getByLabel('Ваше имя').fill(accountB.name);
    await pageB.getByLabel('Логин').fill(accountB.login);
    await pageB.getByLabel('Пароль').fill(accountB.password);
    await pageB.getByRole('button', { name: 'Присоединиться' }).click();
    await expect(pageB).toHaveURL(/\/today$/);
  } else {
    await login(pageA);
    await login(pageB, accountB);
  }
  const me = await api<any>(contextA, '/auth/me');
  const categories = await api<any>(contextA, '/categories');
  const previous = await api<any>(contextA, '/presets');
  for (const p of previous.items.filter((p: any) => p.favorite)) await api(contextA, `/presets/${p.id}/favorite`, { method: 'PUT', data: { favorite: false } });
  const titles = ['Помыть посуду', 'Приготовить ужин', 'Полить растения', 'Запустить стирку'];
  let first: any;
  for (const [index, title] of titles.entries()) {
    const p = await api<any>(contextA, '/presets', { method: 'POST', data: { title, unit: 'Одно выполнение', category_id: categories.items[0].id, mode: 'base', default_allocations: 'recorder' } });
    await api(contextA, `/presets/${p.id}/favorite`, { method: 'PUT', data: { favorite: true, position: index } });
    if (!index) first = p;
  }
  const task = await api<any>(contextA, '/tasks', { method: 'POST', data: { preset_id: first.id, assignee: me.partner.id } });
  await api(contextA, `/tasks/${task.id}/complete`, { method: 'POST', data: { expected_version: task.version, use_defaults: true, intent: 'quick', idempotency_key: randomUUID() } });
  await pageA.goto('/tasks');
  await pageA.getByRole('button', { name: 'История', exact: true }).click();
  await expect(pageA.locator('.performer').filter({ hasText: me.user.name }).first()).toBeVisible();
  await pageB.goto('/today');
  const row = pageB.locator('.eventRow').filter({ hasText: first.title }).first();
  await expect(row.locator('.performer')).toContainText(me.user.name);
  await row.getByRole('button', { name: /^Спасибо/ }).click();
  await expect(row.getByRole('button', { name: /^Спасибо/ })).toHaveAttribute('aria-pressed', 'true');
  await pageA.goto('/today');
  await expect(pageA.getByText('Вашу заботу заметили')).toBeVisible();
  await expect(pageA.locator('.thanksPreview')).toHaveCSS('background-color', brandColor('gratitude-soft'));
  await expect(pageA.locator('.thanksPreview')).toHaveCSS('color', brandColor('gratitude-ink'));
  await expect(pageA.getByText(/\d+ (день|дня|дней) подряд/)).toBeVisible();
  await pageA.emulateMedia({ reducedMotion: 'reduce' });
  await mkdir('.impeccable/review', { recursive: true });
  for (const width of [390, 1440, 320]) {
    await pageA.setViewportSize({ width, height: 900 });
    await pageA.evaluate(() => document.fonts.ready);
    await expectNoHorizontalOverflow(pageA);
    if (browserName === 'chromium') await pageA.screenshot({ path: `.impeccable/review/${width === 390 ? 'mobile' : width === 1440 ? 'desktop' : 'narrow'}.png`, fullPage: true });
  }
  await pageA.goto('/activity');
  await expect(pageA.getByRole('heading', { name: 'Первый шаг' })).toBeVisible();
  const thanks = pageA.locator('.thanksItem').filter({ hasText: first.title }).first();
  await expect(thanks).toContainText(me.partner.name);
  await expect(thanks).toContainText('Новое');
  await pageA.getByRole('button', { name: /Прочитано/ }).click();
  await expect(thanks.getByText('Новое')).toHaveCount(0);
  await pageA.reload();
  await expect(pageA.getByRole('button', { name: /Прочитано/ })).toHaveCount(0);
  await pageA.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(pageA);
  if (browserName === 'chromium') await pageA.screenshot({ path: '.impeccable/review/activity-mobile.png', fullPage: true });
  await pageA.goto('/today');
  const quick = pageA.getByRole('button', { name: `Отметить: ${first.title}` });
  const card = pageA.locator('.quick').filter({ has: quick });
  await pageA.mouse.move(0, 0);
  await expect(card).toHaveCSS('background-color', brandColor('action-soft'));
  await pageA.keyboard.press('Tab');
  await quick.focus();
  await expect(quick).toBeFocused();
  await expect(card).toHaveCSS('outline-color', brandColor('green'));
  await quick.hover();
  await expect(card).toHaveCSS('background-color', brandColor('action-hover'));
  await pageA.mouse.down();
  await expect(quick).toHaveCSS('background-color', brandColor('action-pressed'));
  await pageA.mouse.up();
  await expect(pageA.getByRole('status')).toContainText('Ещё одно дело позади');
  await contextA.close(); await contextB.close();
});
