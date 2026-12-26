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
      await expect(page.getByRole('link', { name: 'Предложить общий вес' }).first()).toHaveAttribute('href', '/presets/3?backfill=7');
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


for (const revision of [1, 2]) {
  test(`Вес из отчёта: только исключённая запись версии ${revision}, без изменений на будущее`, async ({ page }) => {
    const target = { ...event, definition_revision: revision, agreed_weight: null };
    await page.route('**/api/reports/contribution?*', route => route.fulfill({ json: {
      view: 'agreed', coverage: { included: 0, total: 1 }, excluded: [7],
      members: [user, partner].map(m => ({ user_id: m.id, name: m.name, points: 0, pct: null })),
    } }));
    await page.route('**/api/events/7', route => route.fulfill({ json: target }));
    await page.route('**/api/presets/3', route => route.fulfill({ json: { id: 3, version: 5, definition_revision: 2 } }));
    await page.route('**/api/presets/3/history', route => route.fulfill({ json: {
      definitions: [1, 2].map(n => ({ revision: n, title: event.title_snapshot, description: `Описание ${n}`, unit: 'Один раз', kind: 'chore', mode: 'base' })),
      proposals: [],
    } }));
    await page.route('**/api/events?preset_id=3&*', route => route.fulfill({ json: {
      items: [{ ...target, id: 8, occurred_on: '2026-12-27' }, target], total: 2,
    } }));
    const proposals: unknown[] = [];
    await page.route('**/api/presets/3/weight-proposals', route => {
      proposals.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { id: 10 } });
    });
    await page.goto('/contribution#excluded');
    await page.getByRole('link', { name: 'Предложить общий вес' }).click();
    await expect(page.getByRole('region', { name: 'Заполнение прошлых оценок' })).toBeFocused();
    await expect(page.getByText(`Описание ${revision}`)).toBeVisible();
    await expect(page.getByText(/^26 декабря 2026/)).toBeVisible();
    const scope = page.getByRole('textbox', { name: 'Область договорённости' });
    await expect(scope).toHaveValue('Только прошлые');
    await expect(scope).toBeDisabled();
    await expect(page.getByText(/Текущий вес не изменится.*Выбрано прошлых записей: 1/)).toBeVisible();
    await expectNoHorizontalOverflow(page);
    expect(proposals).toEqual([]);
    await page.getByRole('button', { name: 'Общий вес 3' }).click();
    await page.getByRole('button', { name: 'Отправить партнёру' }).click();
    await expect.poll(() => proposals).toEqual([{
      scope: 'backfill_only', target_definition_revision: revision, backfill_event_ids: [7], value: 3, expected_version: 5,
    }]);
    await page.goto('/presets/3?backfill=999');
    await expect(page.getByRole('alert')).toContainText('Проверьте отчёт');
    await expect(page.getByRole('button', { name: 'Отправить партнёру' })).toHaveCount(0);
  });
}

test('Без партнёра: приглашение не скрывает исключённые записи и причины', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: {
    user, partner: null, household: { id: 1, name: 'Дом', version: 1 }, csrf_token: 'test',
  } }));
  await page.route('**/api/reports/contribution?*', route => route.fulfill({ json: {
    view: new URL(route.request().url()).searchParams.get('view'), coverage: { included: 0, total: 1 }, excluded: [7],
    members: [{ user_id: user.id, name: user.name, points: 0, pct: null }],
  } }));
  await page.route('**/api/events/7', route => route.fulfill({ json: { ...event, ratings_snapshot: { 1: 4 } } }));
  await page.goto('/today');
  const invite = page.getByRole('link', { name: 'Пригласить партнёра' });
  await expect(invite).toHaveAttribute('href', '/us');
  await page.getByRole('link', { name: 'Какие записи не вошли?' }).click();
  const entry = page.getByRole('link', { name: event.title_snapshot });
  await expect(entry).toHaveAttribute('href', '/events/7');
  await expect(page.getByText('Вес ещё не согласован')).toBeVisible();
  await page.getByRole('button', { name: 'Скрыть записи' }).click();
  await page.getByRole('textbox', { name: 'Как считаем' }).click();
  await page.getByRole('option', { name: 'По моей шкале' }).click();
  await expect(invite).toBeVisible();
  await expect(page.getByText('Для расчёта долей нужен второй участник.')).toBeVisible();
  await page.getByRole('button', { name: 'Почему так?' }).click();
  await expect(page.getByText(/Баллы — вес действия/)).toBeVisible();
  await expect(entry).toBeVisible();
  await expect(page.getByText('Нужна оценка второго участника.')).toBeVisible();
  await expect(page.getByText(/Не хватает личной оценки:/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Поставить мою оценку' })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
});
