import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow } from './helpers';

test.use({ serviceWorkers: 'block', timezoneId: 'UTC', viewport: { width: 390, height: 844 } });

const user = { id: 1, name: 'Полина' };
const partner = { id: 2, name: 'Тимофей' };
const event = {
  id: 7, preset_id: 3, title_snapshot: 'Помыть посуду', occurred_on: '2026-12-26',
  recorded_by: user.id, allocations: { 2: 10000 }, ratings_snapshot: { 2: 3 }, version: 1,
};
const finance = { total: 0, with_amount: 0, amount_minor: 0 };

test.beforeEach(async ({ page }) => {
  const responses: Record<string, unknown> = {
    '/api/setup/status': { setup_required: false },
    '/api/auth/me': { user, partner, household: { id: 1, name: 'Дом', version: 1 }, csrf_token: 'test' },
    '/api/activity/progress': { streak: 0, week: [], achievements: [] },
    '/api/reports/extras': { items: [], count: 0, unrated: 0, score_units: {}, amount_minor: 0, finance },
  };
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    const id = path.match(/^\/api\/events\/(\d+)$/)?.[1];
    const json = id ? { ...event, id: Number(id), preset_id: Number(id) - 4 } : responses[path];
    return route.fulfill({ json: json ?? { items: [], total: 0 } });
  });
});

for (const [included, total] of [[0, 0], [0, 1], [4, 13]]) {
  test(`Сегодня и Вклад: учтено ${included} из ${total}, причины по каждой шкале`, async ({ page }) => {
    const missing = total - included;
    await page.route('**/api/reports/contribution?*', route => {
      const params = new URL(route.request().url()).searchParams;
      const points = params.get('viewer_id') === '1' ? [1, 2] : params.get('viewer_id') === '2' ? [5, 11] : [9, 4];
      return route.fulfill({ json: {
        view: params.get('view'), coverage: { included, total }, finance,
        excluded: Array.from({ length: missing }, (_, i) => i + 7),
        members: [user, partner].map((m, i) => ({
          user_id: m.id, name: m.name, points: included ? points[i] : 0,
          pct: included ? +(100 * points[i] / (points[0] + points[1])).toFixed(1) : null,
        })),
      } });
    });
    const coverage = page.getByText(`Учтено ${included} из ${total} действий`);
    const reason = page.getByText(`Для ${missing} ${missing === 1 ? 'действия' : 'действий'} ещё не согласован вес.`);
    const details = 'Какие записи не вошли?';
    await page.goto('/today');
    await expect(coverage).toBeVisible();
    if (included) await expect(page.getByRole('img', { name: 'Полина: 69,2%; Тимофей: 30,8%' })).toBeVisible();
    await expect(page.getByText(/0 из 0 финансовых/)).toHaveCount(0);
    if (missing) {
      await expect(reason).toBeVisible();
      await page.getByRole('link', { name: details }).click();
      await expect(page.getByRole('heading', { name: 'Не вошли в расчёт' })).toBeFocused();
      await expect(page.getByRole('link', { name: 'Проверить предложения общего веса' })).toHaveAttribute('href', '/us');
      await expect(page.getByRole('link', { name: 'Предложить общий вес' }).first()).toHaveAttribute('href', '/presets/3');
      await page.getByRole('button', { name: 'Скрыть записи' }).click();
    } else {
      await expect(page.getByText('За этот период нет основных действий.')).toBeVisible();
      await page.getByRole('link', { name: 'Открыть журнал' }).click();
      await expect(page.getByRole('heading', { name: 'Журнал за период' })).toBeFocused();
    }
    await page.setViewportSize({ width: 320, height: 568 });
    for (const [scale, first, second] of [
      ['По договорённости', '9 баллов', '4 балла'], ['По моей шкале', '1 балл', '2 балла'], ['По шкале Тимофей', '5 баллов', '11 баллов'],
    ]) {
      const personal = scale !== 'По договорённости';
      if (personal) {
        await page.getByRole('textbox', { name: 'Как считаем' }).click();
        await page.getByRole('option', { name: scale }).click();
      }
      await expect(coverage).toBeVisible();
      await expect(page.getByText(/0 из 0 финансовых/)).toHaveCount(0);
      if (included) {
        await expect(page.getByText(first, { exact: true })).toBeVisible();
        await expect(page.getByText(second, { exact: true })).toBeVisible();
      } else {
        await expect(page.getByText('Пока нет оценённых действий')).toBeVisible();
        await expect(page.getByRole('img', { name: /%/ })).toHaveCount(0);
      }
      if (!missing) {
        await expect(page.getByText('За этот период нет основных действий.')).toBeVisible();
        await expect(page.getByRole('button', { name: details })).toHaveCount(0);
      } else if (personal) {
        await expect(page.getByText(/не хватает одной или обеих личных оценок/)).toBeVisible();
        await page.getByRole('button', { name: details }).click();
        await expect(page.getByText('Не хватает личной оценки: Полина')).toHaveCount(missing);
        await expect(page.getByRole('link', { name: 'Поставить мою оценку' }).first()).toHaveAttribute('href', '/events/7');
        await page.getByRole('button', { name: 'Скрыть записи' }).click();
      } else await expect(reason).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }
  });
}

test('Вклад: полное покрытие, суммы и параметры на широком экране', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/reports/contribution?*', route => route.fulfill({ json: {
    view: 'agreed', coverage: { included: 6, total: 6 }, finance: { total: 2, with_amount: 1, amount_minor: 50000 },
    members: [{ user_id: 1, name: user.name, points: 21, pct: 84 }, { user_id: 2, name: partner.name, points: 4, pct: 16 }],
  } }));
  await page.goto('/contribution');
  await expect(page.getByText('21 балл', { exact: true })).toBeVisible();
  await expect(page.getByText(/сумма есть у 1 из 2 финансовых/)).toBeVisible();
  await expect(page.getByText('Какие записи не вошли?')).toHaveCount(0);
  const tops = await Promise.all(['Период', 'Как считаем', 'Категории отчёта'].map(name =>
    page.getByRole('textbox', { name }).evaluate(el => el.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  await expectNoHorizontalOverflow(page);
});

test('История: автор не исполнитель, московское время, переводы и неизвестный автор', async ({ page }) => {
  const actions = ['create', 'update', 'rating', 'rating_backfill', 'weight_backfill', 'cancel', 'unknown_action'];
  await page.route('**/api/events/7/history', route => route.fulfill({ json: {
    items: actions.map((action, id) => ({ id, action, actor_id: id === 6 ? null : id % 2 + 1, created_at: '2026-12-26T22:30:00+00:00' })),
  } }));
  await page.goto('/events/7');
  await expect(page.getByText(/^26 декабря 2026/)).toBeVisible();
  await expect(page.locator('.performer')).toContainText('Тимофей');
  const rows = page.locator('section').filter({ has: page.getByRole('heading', { name: 'История' }) }).locator('.row');
  await expect(rows).toContainText([
    'Запись создана', 'Запись исправлена', 'Личная оценка сохранена', 'Добавлена личная оценка за прошлое действие',
    'Применён согласованный вес', 'Запись отменена', 'Изменение записи',
  ]);
  await expect(rows.first().locator('.meta')).toHaveText(/^Полина · 27 декабря 2026.*01:30/);
  await expect(rows.nth(1).locator('.meta')).toHaveText(/^Тимофей · /);
  await expect(rows.last().locator('.meta')).toHaveText(/^27 декабря/);
  await expectNoHorizontalOverflow(page);
});
