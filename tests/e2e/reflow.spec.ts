import { expect, test, type Page } from '@playwright/test';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce', hasTouch: true });

async function mockHousehold(page: Page) {
  const user = { id: 1, name: 'Полина' };
  const partner = { id: 2, name: 'Саша' };
  const category = { id: 1, name: 'Дом', kind: 'chore', version: 1 };
  const preset = {
    id: 1, title: 'Поменять постельное бельё', unit: 'комплект', favorite: true, mode: 'base',
    category_id: 1, kind: 'chore', version: 1, schedule: { type: 'weekdays', weekdays: [1, 3] },
  };
  const list = (items: unknown[]) => ({ items, total: items.length });
  const data: Record<string, unknown> = {
    '/setup/status': { setup_required: false },
    '/auth/me': { user, partner, household: { id: 1, name: 'Наш дом', version: 1 }, csrf_token: 'mock' },
    '/categories': list([category]),
    '/presets': list([preset]),
    '/presets/1': preset,
    '/presets/1/history': { definitions: [], proposals: [] },
    '/agenda': list([]),
    '/tasks': list([{ id: 1, title: 'Забрать заказ', status: 'open', version: 1 }]),
    '/events': list([]),
    '/events/1': { id: 1, title_snapshot: preset.title, unit_snapshot: preset.unit, occurred_on: '2026-03-01', recorded_by: 1, version: 1 },
    '/events/1/history': list([]),
    '/shopping': list([
      { id: 1, title: 'Помидоры', version: 1 },
      { id: 2, title: 'Молоко', purchased_at: '2026-03-01T10:00:00Z', purchased_by: 2, version: 1 },
    ]),
    '/activity/reactions': { ...list([]), unread: 0 },
    '/activity/progress': {
      streak: 0, best_streak: 0, achievements: [],
      week: Array.from({ length: 7 }, (_, i) => ({ date: `2026-03-0${i + 1}`, done: false })),
    },
    '/reports/contribution': { members: [], coverage: { included: 0, total: 0 } },
    '/reports/extras': { items: [], count: 0, unrated: 0, amount_minor: 0, score_units: {} },
  };
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname.slice('/api'.length);
    expect(route.request().method()).toBe('GET');
    expect(data, path).toHaveProperty(path);
    return route.fulfill({ json: data[path] });
  });
}

async function checkLayout(page: Page, width: number, scale: number) {
  const issues = await page.evaluate(async scale => {
    const root = document.documentElement;
    root.style.fontSize = `${scale}%`;
    await document.fonts.ready;
    const errors: string[] = [];
    if (root.scrollWidth > root.clientWidth) errors.push(`document: ${root.scrollWidth}/${root.clientWidth}`);
    const controls = 'button, a[href], input, textarea, [role="option"], .mantine-Button-label, .mantine-Tabs-tabLabel';
    const targets = new Map<Element, DOMRect[]>();
    for (const el of document.querySelectorAll<HTMLElement>(controls)) {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height || getComputedStyle(el).visibility === 'hidden') continue;
      const name = el.getAttribute('aria-label') || el.innerText || el.className;
      if (!el.matches('input, textarea') &&
          (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) {
        errors.push(`${name}: обрезка`);
      }
      if (el.matches('.mantine-Button-label, .mantine-Tabs-tabLabel')) continue;
      if (rect.width < 44 || rect.height < 44) errors.push(`${name}: ${rect.width}×${rect.height}`);
      const row = el.closest('.row, .quick, .rating, .sectionHead, .topbar, .bottomNav, .mantine-NumberInput-controls, [role="tablist"]');
      if (!row) continue;
      const siblings = targets.get(row) ?? [];
      if (siblings.some(r => r.left < rect.right && r.right > rect.left && r.top < rect.bottom && r.bottom > rect.top)) {
        errors.push(`${name}: перекрытие`);
      }
      siblings.push(rect);
      targets.set(row, siblings);
    }
    return errors;
  }, scale);
  expect(issues, `${page.url()}, ${width}px, ${scale}%`).toEqual([]);
}

for (const [path, ready] of [
  ['/today', 'Подробнее'],
  ['/tasks', 'Забрать заказ'],
  ['/tasks?tab=presets', 'Поменять постельное бельё'],
  ['/shopping', 'Очистить'],
  ['/contribution', 'Перейти к быстрым отметкам'],
  ['/us', 'Ваша личная оценка не выставлена'],
  ['/activity', 'Выбрать дело в журнале'],
  ['/presets/1', 'Дни недели'],
  ['/events/new', 'Записать действие'],
  ['/events/1', 'Повторить сегодня'],
  ['/join#token=test', 'Присоединиться'],
]) {
  test(`${path}: текст до 200%, перенос и цели касания`, async ({ page }) => {
    await mockHousehold(page);
    await page.goto(path);
    await expect(page.getByText(ready, { exact: true }).first()).toBeVisible();
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      for (const scale of [100, 125, 200]) await checkLayout(page, width, scale);
    }
  });
}

test('узкий экран: панель покупки, разбивка и выбор категории', async ({ page }) => {
  await mockHousehold(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/shopping');
  await page.getByRole('button', { name: 'Добавить покупку' }).tap();
  await expect(page.getByRole('dialog')).toBeVisible();
  for (const scale of [100, 125, 200]) await checkLayout(page, 320, scale);
  await page.getByRole('button', { name: 'Закрыть' }).tap();
  await page.goto('/contribution');
  await page.getByRole('button', { name: 'Показать разбивку по категориям' }).tap();
  await expect(page.getByRole('button', { name: 'Скрыть разбивку по категориям' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Категории отчёта' }).tap();
  await expect(page.getByRole('option', { name: 'Дом' })).toBeVisible();
  await checkLayout(page, 320, 100);
  await page.getByRole('option', { name: 'Дом' }).tap();
  for (const scale of [100, 125, 200]) await checkLayout(page, 320, scale);
});

test('узкий экран: раздельные кнопки изменения числа месяца', async ({ page }) => {
  await mockHousehold(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/presets/1');
  await page.getByRole('textbox', { name: 'Повторение' }).tap();
  await page.getByRole('option', { name: 'Раз в месяц' }).tap();
  for (const scale of [100, 125, 200]) await checkLayout(page, 320, scale);
  await page.locator('button[data-direction="up"]').tap();
  await expect(page.getByLabel('Число месяца')).toHaveValue('2');
});
