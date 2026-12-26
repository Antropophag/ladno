import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow } from './helpers';

test.use({ serviceWorkers: 'block', timezoneId: 'UTC' });

test('Сегодня: три ближайших открытых дела и переход ко всем просроченным за 30 дней', async ({ page }) => {
  const responses: Record<string, unknown> = {
    '/api/setup/status': { setup_required: false },
    '/api/auth/me': {
      user: { id: 1, name: 'Полина' }, partner: null,
      household: { id: 1, name: 'Дом', version: 1 }, csrf_token: 'test',
    },
    '/api/activity/progress': { streak: 0, week: [], achievements: [] },
    '/api/reports/contribution': { members: [], coverage: { included: 0, total: 0 } },
  };
  await page.route('**/api/**', route => route.fulfill({
    json: responses[new URL(route.request().url()).pathname] ?? { items: [], total: 0 },
  }));
  await page.clock.setFixedTime(new Date('2028-02-29T21:00:00Z')); // 1 марта в Москве
  const tasks = [
    { id: 1, title: 'Почта', due_date: '2028-02-28', status: 'open', version: 1 },
    { id: 2, title: 'Ключи', due_date: '2028-03-01', status: 'open', version: 1 },
    { id: 3, title: 'Ремонт', due_date: '2028-01-30', status: 'open', version: 1 },
  ];
  const slots = ['2028-01-30', '2028-01-31', '2028-02-29', '2028-03-02'].map(due_date => ({
    preset: { id: 1, title: 'Полив', version: 1 }, due_date, status: 'open', version: 1,
  }));
  await page.route('**/api/tasks?*', route => route.fulfill({ json: { items: tasks, total: tasks.length } }));
  await page.route('**/api/agenda?*', route => {
    const params = new URL(route.request().url()).searchParams;
    const items = slots.filter(slot => slot.due_date >= params.get('from')! && slot.due_date < params.get('to')!);
    return route.fulfill({ json: { items } });
  });

  await page.goto('/today');
  const all = page.getByRole('link', { name: 'Все дела · 4' });
  await expect(all).toBeVisible();
  const preview = page.locator('section').filter({ has: all });
  await expect(preview.getByRole('button', { name: /^Готово:/ })).toHaveCount(3);
  await expect(preview).toContainText(/Ключи.*2028-03-01.*Полив.*2028-02-29.*Почта.*2028-02-28/s);
  await expectNoHorizontalOverflow(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page);
  await all.click();
  const oldest = page.locator('.row').filter({ hasText: '2028-01-31' });
  await expect(oldest.getByRole('button', { name: 'Готово: Полив' })).toBeVisible();
});
