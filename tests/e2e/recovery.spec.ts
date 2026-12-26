import { expect, test } from '@playwright/test';
import type { Preset } from '../../web/src/lib/api';
import { expectNoHorizontalOverflow } from './helpers';

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test.beforeEach(async ({ page }) => {
  await page.route('**/api/setup/status', route => route.fulfill({ json: { setup_required: false } }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: {
    household: { id: 1, name: 'Дом', version: 1 },
    user: { id: 1, name: 'Полина' }, partner: { id: 2, name: 'Тимофей' }, csrf_token: 'test',
  } }));
});

test('Покупки: только подтверждённая пустота, повтор и прошлый список при сбое обновления', async ({ page }) => {
  await page.clock.install();
  const first = Promise.withResolvers<void>();
  let response: 'failure' | 'item' | 'offline' | 'empty' = 'failure';
  await page.route('**/api/shopping?*', async route => {
    await first.promise;
    if (response === 'failure') return route.fulfill({ status: 503 });
    if (response === 'offline') return route.abort('internetdisconnected');
    const items = response === 'item' ? [{ id: 1, title: 'Кофе', version: 1 }] : [];
    await route.fulfill({ json: { items, total: items.length } });
  });
  await page.goto('/shopping');
  const empty = page.getByText('Всё куплено');
  const retry = page.getByRole('button', { name: 'Повторить' });
  await expect(page.getByRole('heading', { name: 'Покупки' })).toBeVisible();
  await expect(empty).not.toBeVisible();
  await expect(page.getByRole('status')).toContainText('Загружаем покупки');
  first.resolve();
  await expect(page.getByRole('alert')).toContainText('Не удалось загрузить покупки');
  await expect(empty).not.toBeVisible();
  response = 'item';
  await retry.click();
  await expect(page.getByText('Кофе')).toBeVisible();
  await expect(page.getByRole('alert')).not.toBeVisible();

  response = 'offline';
  await page.clock.fastForward(16_000);
  await expect(page.getByRole('alert')).toContainText('Показан прошлый список');
  await expect(page.getByRole('alert')).toContainText('Нет связи');
  await expect(page.getByText('Кофе')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  response = 'empty';
  await retry.click();
  await expect(empty).toBeVisible();
  await expect(page.getByText('Кофе')).not.toBeVisible();
  response = 'failure';
  await page.clock.fastForward(16_000);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(empty).not.toBeVisible();
});

test.describe('Редактор действия', () => {
  const preset: Preset = {
    id: 7, title: 'Постирать', unit: 'Одна стирка', category_id: 1, kind: 'chore', mode: 'base',
    ratings: { 1: 2, 2: 5 }, version: 1, definition_revision: 1,
  };
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/categories?*', route => route.fulfill({ json: { items: [{ id: 1, kind: 'chore', name: 'Быт' }] } }));
    await page.route('**/api/events?*', route => route.fulfill({ json: { items: [], total: 0 } }));
    await page.route('**/api/presets/7/history', route => route.fulfill({ json: { definitions: [], proposals: [] } }));
  });

  test('Личная оценка: конфликт, повтор с новой версией и очистка после сбоя связи', async ({ page, context }) => {
    let current = preset;
    await page.route('**/api/presets/7', route => route.fulfill({ json: current }));
    const save = Promise.withResolvers<void>();
    const writes: unknown[] = [];
    let offline = false;
    await page.route('**/api/presets/7/rating/me', async route => {
      // Chromium can reach mocked routes offline; WebKit fails before interception.
      if (offline) return route.abort('internetdisconnected');
      writes.push([route.request().method(), route.request().postDataJSON()]);
      if (writes.length === 1) {
        current = { ...preset, version: 2, ratings: { 1: 3, 2: 5 } };
        return route.fulfill({ status: 409, json: { code: 'version_conflict', message: 'Действие изменено' } });
      }
      if (writes.length === 2) {
        await save.promise;
        current = { ...preset, version: 3, ratings: { 1: 4, 2: 5 } };
      } else {
        current = { ...preset, version: 4, ratings: { 2: 5 } };
      }
      await route.fulfill({ json: current });
    });
    await page.goto('/presets/7');
    await page.getByLabel('Название').fill('Черновик');
    const four = page.getByRole('button', { name: '4', exact: true });
    await four.press('Enter');
    await expect(page.getByRole('alert')).toContainText('Действие изменено');
    const personal = page.getByRole('group', { name: 'Моя личная оценка' });
    await expect(personal.getByRole('alert')).toContainText('4');
    await personal.getByRole('button', { name: 'Обновить данные' }).click();
    await expect(personal.getByRole('button', { pressed: true })).toHaveText('3');
    const retry = personal.getByRole('button', { name: 'Повторить' });
    await retry.click();
    await expect(personal.getByRole('status')).toContainText('Сохраняем');
    await expect(four).toBeDisabled();
    await expect(four).toHaveAttribute('aria-pressed', 'false');
    save.resolve();
    await expect(personal.getByRole('status')).toContainText('Оценка сохранена: 4');
    await expect(four).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Название')).toHaveValue('Черновик');

    offline = true;
    await context.setOffline(true);
    await personal.getByRole('button', { name: 'Очистить мою оценку' }).click();
    await expect(personal.getByRole('alert')).toContainText('Нет связи');
    await expect(four).toHaveAttribute('aria-pressed', 'true');
    offline = false;
    await context.setOffline(false);
    await retry.click();
    await expect(personal.getByRole('status')).toContainText('Оценка удалена');
    await expect(personal.getByRole('button', { pressed: true })).toHaveCount(0);
    expect(writes).toEqual([
      ['PUT', { value: 4, expected_version: 1 }], ['PUT', { value: 4, expected_version: 2 }],
      ['DELETE', { expected_version: 3 }],
    ]);
  });

  test('Повтор не перезаписывает появившееся предложение партнёра', async ({ page }) => {
    let writes = 0;
    await page.route('**/api/presets/7', route => route.fulfill({ json: writes ? {
      ...preset, pending_proposal: { id: 8, value: 5, proposer_id: 2, version: 1 },
    } : preset }));
    await page.route('**/api/presets/7/weight-proposals', route => {
      writes++;
      return route.fulfill({ status: 503 });
    });
    await page.goto('/presets/7');
    const group = page.getByRole('group', { name: 'Предложить партнёру' });
    await group.getByRole('button', { name: 'Предложить общий вес 3' }).click();
    await group.getByRole('button', { name: 'Повторить' }).click();
    await expect(group.getByRole('status')).toContainText('Ожидает решения: 5');
    expect(writes).toBe(1);
  });

  test('Предложение веса и оценка: ошибка сервера, явный повтор только своего действия', async ({ page }) => {
    await page.route('**/api/presets/7', route => route.fulfill({ json: preset }));
    await page.route('**/api/presets/7/rating/me', route => route.fulfill({ status: 500 }));
    const proposed: number[] = [];
    await page.route('**/api/presets/7/weight-proposals', route => {
      proposed.push(route.request().postDataJSON().value);
      if (proposed.length === 1) return route.fulfill({ status: 500 });
      return route.fulfill({ status: 201, json: { id: 1, value: 3 } });
    });
    await page.goto('/presets/7');
    const personal = page.getByRole('group', { name: 'Моя личная оценка' });
    const proposal = page.getByRole('group', { name: 'Предложить партнёру' });
    await personal.getByRole('button', { name: '1', exact: true }).click();
    await expect(personal.getByRole('alert')).toContainText('1');
    await expect(personal.getByRole('button', { pressed: true })).toHaveText('2');
    await proposal.getByRole('button', { name: 'Предложить общий вес 3' }).click();
    await expect(proposal.getByRole('alert')).toContainText('3');
    await expectNoHorizontalOverflow(page);
    await proposal.getByRole('button', { name: 'Повторить' }).click();
    await expect(proposal.getByRole('status')).toContainText('Предложение отправлено');
    await expect(personal.getByRole('alert')).toContainText('1');
    expect(proposed).toEqual([3, 3]);
  });
});
