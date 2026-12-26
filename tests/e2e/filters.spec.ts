import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalOverflow } from './helpers';

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const actions = [
  { id: 1, title: 'Помыть пол', mode: 'base', category_id: 1, unit: 'Одна уборка' },
  { id: 2, title: 'Купить цветы', mode: 'extra', category_id: 2, unit: 'Один букет' },
];

async function mockLists(page: Page, presets: unknown[] = actions) {
  const responses: Record<string, unknown> = {
    '/api/setup/status': { setup_required: false },
    '/api/auth/me': {
      user: { id: 1, name: 'Полина' }, partner: null,
      household: { id: 1, name: 'Дом', version: 1 }, csrf_token: 'test',
    },
    '/api/categories': { items: [{ id: 1, name: 'Дом' }, { id: 2, name: 'Подарки' }], total: 2 },
    '/api/presets': { items: presets, total: presets.length },
    '/api/tasks': { items: [{ id: 1, title: 'Почта', status: 'open', version: 1 }], total: 1 },
    '/api/agenda': { items: [{ preset: actions[0], due_date: '2028-03-01', status: 'open' }] },
  };
  await page.route('**/api/**', route => route.fulfill({
    json: responses[new URL(route.request().url()).pathname] ?? { items: [], total: 0 },
  }));
  await page.clock.setFixedTime(new Date('2028-03-01T10:00:00Z'));
}

async function expectReachable(controls: Locator) {
  const clipped = await controls.evaluateAll(elements => elements.filter(element => {
    const rect = element.getBoundingClientRect();
    return rect.width < 44 || rect.height < 44 || rect.left < 0 || rect.right > innerWidth
      || element.scrollWidth > element.clientWidth + 1;
  }).map(element => element.outerHTML));
  expect(clipped).toEqual([]);
}

test('Разовые задачи: пустая история и возврат не меняют период повторений', async ({ page }) => {
  await mockLists(page);
  await page.goto('/tasks');
  await expect(page.getByRole('heading', { name: 'Открытые задачи · 1' })).toBeVisible();
  const filters = page.getByRole('group', { name: 'Разовые задачи' });
  await expect(filters.getByRole('button')).toHaveCount(5);
  const dates = page.getByRole('group', { name: 'Период повторений' });
  await dates.getByLabel('До').fill('2028-03-10');
  await filters.getByRole('button', { name: 'Сегодня' }).click();
  await expect(page.getByText('На сегодня задач нет')).toBeVisible();
  await filters.getByRole('button', { name: 'История' }).click();
  await expect(page.getByRole('heading', { name: 'Выполненные и пропущенные задачи · 0' })).toBeVisible();
  await expect(page.getByText('Нет выполненных или пропущенных задач')).toBeVisible();
  await expect(page.getByText('Нет открытых задач')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Готово: Помыть пол' })).toBeVisible();
  await page.getByRole('button', { name: 'Показать все открытые задачи' }).click();
  await expect(page.getByText('Почта')).toBeVisible();
  await expect(dates.getByLabel('До')).toHaveValue('2028-03-10');
});

test('Каталог: пустой архив, поиск с категорией и сброс к полному списку', async ({ page }) => {
  await mockLists(page);
  await page.goto('/tasks?tab=presets');
  const filters = page.getByRole('group', { name: 'Сохранённые действия' });
  await filters.getByRole('button', { name: 'Архив' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Действия в архиве · 0' })).toBeVisible();
  await expect(page.getByText('Архив пуст')).toBeVisible();
  await filters.getByRole('button', { name: 'Основные' }).click();
  const category = page.getByRole('combobox', { name: 'Категория' });
  await category.selectOption({ label: 'Подарки' });
  await expect(page.getByText('В этой категории нет подходящих действий')).toBeVisible();
  await filters.getByRole('button', { name: 'Экстра' }).click();
  const search = page.getByRole('textbox', { name: 'Поиск сохранённых действий' });
  await search.fill('  ЦВЕТЫ ');
  await expect(page.getByRole('heading', { name: 'Экстра-действия · 1' })).toBeVisible();
  await expect(page.getByText('Купить цветы')).toBeVisible();
  await search.fill('молоко');
  await expect(page.getByText('По запросу «молоко» ничего не найдено')).toBeVisible();
  await filters.getByRole('button', { name: 'Сбросить фильтры' }).click();
  await expect(search).toHaveValue('');
  await expect(category).toHaveValue('');
  await expect(filters.getByRole('button', { name: 'Активные', pressed: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Активные действия · 2' })).toBeVisible();
  await expect(page.getByText('Купить цветы')).toBeVisible();
  await expect(page.getByText('Помыть пол')).toBeVisible();
});

for (const [width, scale] of [[390, 100], [390, 200], [320, 200]]) {
  test(`Фильтры и архив без горизонтальной прокрутки: ${width} px, текст ${scale}%`, async ({ page }) => {
    await mockLists(page, [...actions, { ...actions[0], id: 3, title: 'Уборка', archived_at: '2027-01-01' }]);
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/tasks');
    await page.addStyleTag({ content: `html {font-size:${scale}%}` });
    const tasks = page.getByRole('group', { name: 'Разовые задачи' });
    await expect(tasks).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expectReachable(page.getByRole('tab'));
    await expectReachable(tasks.getByRole('button'));
    await expectNoHorizontalOverflow(page);
    await page.getByRole('tab', { name: 'Сохранённые действия' }).click();
    const presets = page.getByRole('group', { name: 'Сохранённые действия' });
    await expect(presets.getByRole('button')).toHaveCount(4);
    await expectReachable(presets.getByRole('button'));
    await expectReachable(page.getByRole('combobox', { name: 'Категория' }));
    await expectNoHorizontalOverflow(page);
    await presets.getByRole('button', { name: 'Архив' }).click();
    await expect(page.getByText('Уборка', { exact: true })).toBeVisible();
    await expect(page.getByText('Помыть пол')).toHaveCount(0);
    await expectReachable(presets.getByRole('button'));
    await expectNoHorizontalOverflow(page);
  });
}
