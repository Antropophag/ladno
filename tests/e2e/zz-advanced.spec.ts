import { randomUUID } from 'node:crypto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { accountA, accountB, api, login, setupHousehold, twoContexts } from './helpers';

test.describe.serial('расширенные обязательные сценарии', () => {
  let contextA: BrowserContext;
  let contextB: BrowserContext;
  let pageA: Page;
  let pageB: Page;
  let meA: any;
  let categories: any[];

  test.beforeAll(async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'Сценарии состояния выполняются один раз в Chromium');
    ({ contextA, contextB, pageA, pageB } = await twoContexts(browser));
    const status = await contextA.request.get('/api/setup/status');
    if ((await status.json()).setup_required) await setupHousehold(pageA);
    else await login(pageA, accountA);
    meA = await api<any>(contextA, '/auth/me');
    if (!meA.partner) {
      const invite = await api<any>(contextA, '/invitations', { method: 'POST', data: {} });
      const accepted = await contextB.request.post('/api/invitations/accept', {
        headers: { Origin: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173' },
        data: { token: invite.token, name: accountB.name, login: accountB.login, password: accountB.password },
      });
      expect(accepted.ok(), await accepted.text()).toBeTruthy();
      await pageB.goto('/today');
      meA = await api<any>(contextA, '/auth/me');
    } else await login(pageB, accountB);
    categories = (await api<any>(contextA, '/categories?limit=200')).items;
  });

  test.afterAll(async () => {
    await contextA?.close();
    await contextB?.close();
  });

  test('динамический исполнитель, 60/40 и исправление фактического распределения', async () => {
    const title = `Семейная сверка ${randomUUID().slice(0, 6)}`;
    await pageA.goto('/presets/new');
    await pageA.getByLabel('Название').fill(title);
    await pageA.getByLabel('Единица выполнения').fill('Одна сверка');
    await pageA.getByRole('textbox', { name: 'Категория' }).click();
    await pageA.getByRole('option', { name: 'Организация' }).click();
    await pageA.getByRole('textbox', { name: 'Кто выполняет' }).click();
    await pageA.getByRole('option', { name: 'Тот, кто отмечает' }).click();
    await pageA.getByRole('button', { name: 'Сохранить действие' }).click();
    await expect.poll(async () => (await api<any>(contextA, '/presets?limit=200')).items.some((p: any) => p.title === title)).toBe(true);
    let preset = (await api<any>(contextA, '/presets?limit=200')).items.find((p: any) => p.title === title);
    expect(preset.default_allocations).toBe('recorder');

    const first = await api<any>(contextB, '/events', { method: 'POST', data: { preset_id: preset.id, expected_preset_version: preset.version, use_defaults: true, intent: 'standalone', idempotency_key: randomUUID() } });
    expect(first.allocations[String(meA.partner.id)]).toBe(10000);

    await pageA.goto(`/presets/${preset.id}`);
    await pageA.getByRole('textbox', { name: 'Кто выполняет' }).click();
    await pageA.getByRole('option', { name: 'Другое распределение' }).click();
    await pageA.getByLabel(`Доля ${meA.user.name}, %`).fill('60');
    await pageA.setViewportSize({ width: 390, height: 844 });
    await pageA.screenshot({ path: '.impeccable/review/e2e-custom-allocation-390.png', fullPage: true });
    await pageA.getByRole('button', { name: 'Сохранить действие' }).click();
    await expect(pageA).toHaveURL(/\/tasks\?tab=presets$/);
    await expect.poll(async () => (await api<any>(contextA, `/presets/${preset.id}`)).default_allocations).toMatchObject({ [meA.user.id]: 6000, [meA.partner.id]: 4000 });
    preset = await api<any>(contextA, `/presets/${preset.id}`);
    expect(preset.default_allocations).toMatchObject({ [meA.user.id]: 6000, [meA.partner.id]: 4000 });
    const second = await api<any>(contextA, '/events', { method: 'POST', data: { preset_id: preset.id, expected_preset_version: preset.version, use_defaults: true, intent: 'standalone', idempotency_key: randomUUID() } });
    expect(second.allocations).toMatchObject({ [meA.user.id]: 6000, [meA.partner.id]: 4000 });
    const corrected = await api<any>(contextA, `/events/${second.id}`, { method: 'PATCH', data: { expected_version: second.version, allocations: [{ user_id: meA.user.id, share_bps: 2500 }, { user_id: meA.partner.id, share_bps: 7500 }], beneficiary: meA.partner.id } });
    expect(corrected.allocations).toMatchObject({ [meA.user.id]: 2500, [meA.partner.id]: 7500 });
    expect(corrected.beneficiary).toBe(meA.partner.id);
  });

  test('историческая версия: явный выбор, предложение партнёру и неизменный текущий вес', async () => {
    const title = `Исторический разбор ${randomUUID().slice(0, 6)}`;
    let preset = await api<any>(contextA, '/presets', { method: 'POST', data: { title, unit: 'Один разбор', description: 'Старый смысл', category_id: categories.find(c => c.kind === 'organization').id, mode: 'base', default_allocations: 'recorder' } });
    const old = await api<any>(contextA, '/events', { method: 'POST', data: { preset_id: preset.id, expected_preset_version: preset.version, use_defaults: true, intent: 'standalone', idempotency_key: randomUUID() } });
    preset = await api<any>(contextA, `/presets/${preset.id}`, { method: 'PATCH', data: { expected_version: preset.version, description: 'Новый смысл' } });
    const currentProposal = await api<any>(contextA, `/presets/${preset.id}/weight-proposals`, { method: 'POST', data: { expected_version: preset.version, value: 5, scope: 'future_and_selected', target_definition_revision: 2, backfill_event_ids: [] } });
    await api(contextB, `/weight-proposals/${currentProposal.id}/accept`, { method: 'POST', data: { expected_version: currentProposal.version } });

    await pageA.goto(`/presets/${preset.id}`);
    await pageA.getByRole('button', { name: 'Версия 1' }).click();
    await pageA.getByRole('checkbox', { name: /Выбрать все доступные/ }).check();
    await pageA.setViewportSize({ width: 390, height: 844 });
    await pageA.screenshot({ path: '.impeccable/review/e2e-backfill-selection-390.png', fullPage: true });
    await pageA.getByRole('button', { name: 'Оценка 3' }).click();
    await pageA.getByRole('button', { name: 'Применить мою оценку' }).click();
    await expect.poll(async () => (await api<any>(contextA, `/events/${old.id}`)).ratings_snapshot[String(meA.user.id)]).toBe(3);
    await pageA.getByRole('button', { name: 'Общий вес 2', exact: true }).click();
    await pageA.getByRole('button', { name: 'Отправить партнёру' }).click();

    await pageB.goto(`/presets/${preset.id}`);
    await expect(pageB.getByText(/Старый смысл/)).toBeVisible();
    await expect(pageB.getByText(new RegExp(old.occurred_on))).toBeVisible();
    await pageB.getByRole('button', { name: 'Принять' }).click();
    await expect.poll(async () => (await api<any>(contextA, `/events/${old.id}`)).agreed_weight).toBe(2);
    expect((await api<any>(contextA, `/presets/${preset.id}`)).active_agreed_weight).toBe(5);
  });

  test('задача из разового несохранённого действия видна в ближайших и создаёт один факт', async () => {
    const title = `Разовое дело ${randomUUID().slice(0, 6)}`;
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const task = await api<any>(contextA, '/tasks', { method: 'POST', data: { preset: { title, unit: 'Одно выполнение', description: 'Только для этой задачи', category_id: categories.find(c => c.kind === 'chore').id, mode: 'base', default_allocations: 'recorder' }, due_date: tomorrow, assignee: 'any', note: 'Проверка разового дела' } });
    await pageA.goto('/tasks');
    await pageA.getByRole('button', { name: '7 дней' }).click();
    await expect(pageA.getByText(title)).toBeVisible();
    await pageA.setViewportSize({ width: 390, height: 844 });
    await pageA.screenshot({ path: '.impeccable/review/e2e-tasks-7days-390.png', fullPage: true });
    await pageA.getByRole('button', { name: `Готово: ${title}` }).click();
    await expect.poll(async () => (await api<any>(contextA, '/tasks?limit=200')).items.find((x: any) => x.id === task.id)?.status).toBe('done');
    const facts = (await api<any>(contextA, `/events?preset_id=${task.preset_id}&limit=200`)).items;
    expect(facts).toHaveLength(1);
    const hidden = await api<any>(contextA, `/presets/${task.preset_id}`);
    expect(hidden.is_saved).toBe(false);
    await pageA.goto('/us');
    await pageA.screenshot({ path: '.impeccable/review/e2e-us-390.png', fullPage: true });
  });
});
