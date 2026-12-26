import { randomUUID } from 'node:crypto';
import { baseURL } from './origin';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { accountB, api, brandColor, expectAccessibleControls, login, setupHousehold, twoContexts } from './helpers';

// WebKit otherwise sends the event POST through the service worker, bypassing page.route.
test.use({ serviceWorkers: 'block' });

test.describe.serial('два независимых пользователя', () => {
  let contextA: BrowserContext;
  let contextB: BrowserContext;
  let pageA: Page;
  let pageB: Page;
  let users: Array<{ id: number; name: string }>;
  let categories: Array<{ id: number; name: string; kind: string }>;

  test.beforeAll(async ({ browser }) => {
    if (process.env.E2E_BASE_URL) throw new Error('Unset E2E_BASE_URL for isolated household tests');
    ({ contextA, contextB, pageA, pageB } = await twoContexts(browser));
    await pageA.setViewportSize({ width: 390, height: 844 });
    await pageB.setViewportSize({ width: 390, height: 844 });
    await setupHousehold(pageA);

    await test.step('Первое дело: добавить без оценок, закрепить и отметить без редактора', async () => {
      await pageA.getByRole('button', { name: 'Выбрать стартовые действия' }).click();
      await pageA.getByRole('checkbox', { name: 'Вынести мусор' }).check();
      const submit = pageA.getByRole('button', { name: 'Добавить выбранные · 1' });
      await expect(submit).toHaveCSS('background-color', brandColor('green'));
      await submit.hover();
      await expect(submit).toHaveCSS('background-color', brandColor('action-8'));
      await contextA.setOffline(true);
      try {
        await submit.click();
        const dialog = pageA.getByRole('dialog');
        const alert = dialog.getByRole('alert');
        await expect(alert).toContainText('Нет связи');
        await expect(dialog).toHaveCSS('background-color', brandColor('surface'));
        await expect(alert).toHaveCSS('background-color', brandColor('error-soft'));
        await expect(alert).toHaveCSS('color', brandColor('error-ink'));
        await pageA.keyboard.press('Escape');
        await expect(pageA.getByRole('dialog')).toBeHidden();
      } finally {
        await contextA.setOffline(false);
      }
      await pageA.getByRole('button', { name: 'Выбрать стартовые действия' }).click();
      await expect(pageA.getByRole('checkbox', { name: 'Вынести мусор' })).toBeChecked();
      await pageA.getByRole('button', { name: 'Добавить выбранные · 1' }).click();
      await expect(pageA.getByText('Добавлено: 1')).toBeVisible();
      const { items } = await api<any>(contextA, '/presets');
      expect(items).toMatchObject([{ title: 'Вынести мусор', favorite: false, ratings: {}, active_agreed_weight: null }]);
      expect((await api<any>(contextA, '/events')).total).toBe(0);
      await pageA.getByRole('button', { name: 'В быстрые отметки: Вынести мусор' }).click();
      await expect(pageA.getByRole('button', { name: 'Убрать из быстрых: Вынести мусор', pressed: true })).toBeVisible();
      await pageA.getByRole('button', { name: 'Отметить сейчас: Вынести мусор' }).click();
      await expect(pageA.getByRole('status')).toContainText('«Вынести мусор» отмечено');
      await pageA.reload();
      await expect(pageA.getByRole('button', { name: 'Отметить: Вынести мусор' })).toBeVisible();
    });

    await test.step('Неполная ссылка не предлагает регистрацию', async () => {
      await pageB.goto('/join');
      await expect(pageB.getByRole('heading', { name: 'Ссылка неполная', level: 1 })).toBeVisible();
      await expect(pageB.getByText(/новую ссылку.*«Мы»/)).toBeVisible();
      await expect(pageB.getByLabel('Ваше имя')).toHaveCount(0);
      await pageB.getByRole('link', { name: 'Войти' }).click();
      await expect(pageB.getByRole('heading', { name: 'Вход', level: 1 })).toBeVisible();
    });
    await pageA.getByRole('link', { name: 'Мы' }).click();
    const createInvite = pageA.getByRole('button', { name: 'Создать приглашение' });
    await expect(createInvite).toBeInViewport();
    await createInvite.click();
    const invite = await pageA.getByLabel('Ссылка действует 48 часов').inputValue();
    const copy = pageA.getByRole('button', { name: 'Скопировать ссылку' });
    await pageA.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async () => { throw new Error('denied'); } },
    }));
    await copy.click();
    await expect(pageA.getByRole('status')).toContainText('Скопируйте ссылку вручную');
    await pageA.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async () => {} },
    }));
    await copy.click();
    await expect(pageA.getByRole('status')).toContainText('Ссылка скопирована');
    await pageB.goto(invite);
    await expect(pageB.getByRole('heading', { name: 'Присоединиться к пространству', level: 1 })).toBeVisible();
    await expect(pageB.getByText('Не меньше 12 символов')).toBeVisible();
    await pageB.getByLabel('Ваше имя').fill(accountB.name);
    await pageB.getByLabel('Логин').fill(accountB.login);
    await pageB.getByLabel('Пароль').fill(accountB.password);
    await pageB.getByRole('button', { name: 'Присоединиться' }).click();
    await expect(pageB).toHaveURL(/\/today$/);

    const meA = await api<any>(contextA, '/auth/me');
    users = [meA.user, meA.partner];
    await test.step('Партнёр отмечает общее дело со своим избранным', async () => {
      await expect(pageB.getByRole('button', { name: 'Выбрать стартовые действия' })).toHaveCount(0);
      await pageB.getByRole('link', { name: 'Выбрать из общих действий' }).click();
      await expect(pageB.getByText('Выполняет Тимофей')).toBeVisible();
      const favorite = pageB.getByRole('button', { name: 'В быстрые отметки: Вынести мусор' });
      await expect(favorite).toHaveAttribute('aria-pressed', 'false');
      await pageB.getByRole('button', { name: 'Отметить: Вынести мусор' }).click();
      await expect(pageB.getByRole('status')).toContainText('«Вынести мусор» отмечено');
      const { items: presets } = await api<any>(contextB, '/presets');
      expect(presets).toMatchObject([{ favorite: false, ratings: {} }]);
      expect((await api<any>(contextA, '/presets')).items).toMatchObject([{ favorite: true }]);
      await favorite.click();
      await expect(pageB.getByRole('button', { name: 'Убрать из быстрых: Вынести мусор', pressed: true })).toBeVisible();
      const { items: events } = await api<any>(contextB, '/events');
      expect(events).toHaveLength(2);
      for (const user of users) {
        expect(events).toContainEqual(expect.objectContaining({
          preset_id: presets[0].id, recorded_by: user.id, allocations: { [user.id]: 10000 },
        }));
      }
      const undo = pageB.getByRole('button', { name: 'Отменить отметку: Вынести мусор' });
      await expect(undo).toBeVisible();
      await undo.click();
      await expect(undo).toBeHidden();
      const remaining = await api<any>(contextA, '/events');
      expect(remaining.items).toMatchObject([{ recorded_by: users[0].id }]);
      await pageB.goto('/today');
      await expect(pageB.getByRole('button', { name: 'Отметить: Вынести мусор' })).toBeVisible();
      const [event] = remaining.items;
      await api(contextA, `/events/${event.id}/cancel`, { method: 'POST', data: { expected_version: event.version } });
      for (const context of [contextA, contextB]) {
        await api(context, `/presets/${presets[0].id}/favorite`, { method: 'PUT', data: { favorite: false } });
      }
      await api(contextA, `/presets/${presets[0].id}/archive`, { method: 'POST', data: { expected_version: presets[0].version } });
    });
    categories = (await api<any>(contextA, '/categories')).items;
  });

  test.afterAll(async () => {
    await contextA?.close();
    await contextB?.close();
  });

  test('оба участника переключают вкладки и фильтры, закрывают панель с клавиатуры', async ({ browserName }) => {
    // Safari on macOS uses Option-Tab to include buttons in keyboard navigation.
    const tab = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
    for (const page of [pageA, pageB]) {
      await page.goto('/tasks');
      const tasks = page.getByRole('tab', { name: 'Задачи', selected: true });
      const taskPanel = page.getByRole('tabpanel', { name: 'Задачи' });
      await expect(taskPanel).toBeVisible();
      await expect(taskPanel.getByRole('button', { name: 'Открытые', pressed: true })).toBeVisible();
      await tasks.focus();
      await page.keyboard.press(tab);
      await expect(taskPanel.getByRole('button', { name: 'Открытые' })).toBeFocused();
      await page.keyboard.press(tab);
      await page.keyboard.press('Enter');
      await expect(taskPanel.getByRole('button', { name: 'Сегодня', pressed: true })).toBeVisible();
      await expect(taskPanel.getByRole('button', { name: 'Открытые', exact: true, pressed: false })).toBeVisible();
      await tasks.press('ArrowRight');
      const presets = page.getByRole('tabpanel', { name: 'Сохранённые действия' });
      await expect(presets).toBeVisible();
      await expect(taskPanel).toBeHidden();
      await presets.getByRole('button', { name: 'Архив', pressed: false }).press('Enter');
      await expect(presets.getByRole('button', { name: 'Архив', pressed: true })).toBeVisible();
      await expectAccessibleControls(page);

      await page.goto('/shopping');
      const add = page.getByRole('button', { name: 'Добавить покупку' });
      await add.press('Enter');
      const drawer = page.getByRole('dialog', { name: 'Добавить в список' });
      await expect(drawer.getByRole('button', { name: 'Закрыть' })).toBeVisible();
      await expect(drawer).toHaveCSS('opacity', '1');
      await expectAccessibleControls(page);
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await expect(add).toBeFocused();
    }
  });

  test('A — оценки, согласование, быстрая отметка, реакция, отчёты и отмена', async () => {
    await pageA.goto('/tasks?tab=presets');
    await pageA.getByRole('button', { name: 'Добавить сохранённое действие' }).click();
    await pageA.getByLabel('Название').fill('Приготовить длинный семейный ужин для уютного вечера');
    await pageA.getByLabel('Единица выполнения').fill('Один ужин');
    await pageA.getByRole('textbox', { name: 'Категория' }).click();
    await pageA.getByRole('option', { name: 'Быт' }).click();
    await pageA.getByLabel('Показывать в быстрых отметках').check();
    await pageA.getByRole('button', { name: 'Сохранить действие' }).click();
    await expect(pageA.getByText('Приготовить длинный семейный ужин')).toBeVisible();

    const presets = (await api<any>(contextA, '/presets')).items;
    const preset = presets.find((p: any) => p.title.startsWith('Приготовить'));
    expect(preset).toBeTruthy();
    await api(contextA, `/presets/${preset.id}/favorite`, { method: 'PUT', data: { favorite: true, position: 0 } });

    await pageA.getByRole('button', { name: `Изменить: ${preset.title}` }).click();
    await pageA.locator('.formSection').filter({ hasText: 'Моя личная оценка' }).getByRole('button', { name: '5', exact: true }).click();
    await expect.poll(async () => (await api<any>(contextA, `/presets/${preset.id}`)).ratings[String(users[0].id)]).toBe(5);

    await pageB.goto('/us');
    const rate = pageB.getByRole('link', { name: `Оценить: ${preset.title}` });
    await expect(rate).toBeVisible();
    await expectAccessibleControls(pageB);
    await rate.press('Enter');
    await expect(pageB).toHaveURL(new RegExp(`/presets/${preset.id}$`));
    await expect(pageB.getByRole('button', { name: 'Переместить в архив' })).toBeVisible();
    await expectAccessibleControls(pageB);
    await pageB.locator('.formSection').filter({ hasText: 'Моя личная оценка' }).getByRole('button', { name: '2', exact: true }).click();
    await expect.poll(async () => (await api<any>(contextB, `/presets/${preset.id}`)).ratings[String(users[1].id)]).toBe(2);

    await pageA.getByRole('button', { name: 'Предложить общий вес 4' }).click();
    await pageB.goto('/us');
    await expect(pageB.getByRole('heading', { name: 'На решение · 1' })).toBeInViewport();
    await expect(pageB.getByText('предлагает вес 4')).toBeInViewport();
    await pageB.getByRole('button', { name: 'Принять' }).click();
    await expect.poll(async () => (await api<any>(contextA, `/presets/${preset.id}`)).active_agreed_weight).toBe(4);

    await pageA.setViewportSize({ width: 390, height: 844 });
    await pageA.goto('/today');
    await pageA.getByRole('button', { name: `Отметить: ${preset.title}` }).click();
    await expect.poll(async () => (await api<any>(contextA, '/events')).total).toBe(1);
    await pageA.reload();
    await expect(pageA.getByRole('button', { name: `Отметить: ${preset.title}` })).toBeVisible();
    await expectAccessibleControls(pageA);
    expect((await api<any>(contextA, '/events')).total).toBe(1);

    await pageB.goto('/today');
    await expect(pageB.getByText(preset.title)).toBeVisible();
    await expect(pageB.getByRole('img', { name: /Полина.*100,0%/ })).toBeVisible();
    const reactions = pageB.getByRole('group', { name: 'Благодарности за действие' });
    for (const label of ['Спасибо', 'Выручил', 'Супер']) {
      await expect(reactions.getByRole('button', { name: new RegExp(`^${label}`), pressed: false })).toBeVisible();
    }
    await expectAccessibleControls(pageB);
    await reactions.getByRole('button', { name: /^Выручил/ }).press('Enter');
    await expect(reactions.getByRole('button', { name: /^Выручил/, pressed: true })).toBeVisible();
    await expect.poll(async () => (await api<any>(contextA, '/events')).items[0].reactions?.length ?? 0).toBe(1);

    await pageA.goto('/contribution');
    await expect(pageA.getByLabel(/Полина: 100,0%/)).toBeVisible();
    await pageA.getByRole('textbox', { name: 'Как считаем' }).click();
    await pageA.getByRole('option', { name: 'По моей шкале' }).click();
    await expect(pageA.getByText('Учтено 1 из 1 действий')).toBeVisible();
    await pageA.getByRole('textbox', { name: 'Как считаем' }).click();
    await pageA.getByRole('option', { name: /По шкале Тимофей/ }).click();
    await expect(pageA.getByText('Учтено 1 из 1 действий')).toBeVisible();

    await pageA.getByText(preset.title).click();
    const cancel = pageA.getByRole('button', { name: 'Отменить запись' });
    await expect(cancel).toBeVisible();
    await expectAccessibleControls(pageA);
    await cancel.press('Enter');
    const dialog = pageA.getByRole('dialog', { name: 'Отменить запись?' });
    await expect(dialog.getByRole('button', { name: 'Закрыть' })).toBeVisible();
    await expect(dialog).toHaveCSS('opacity', '1');
    await expectAccessibleControls(pageA);
    await dialog.getByRole('button', { name: 'Отменить запись' }).click();
    await expect.poll(async () => (await api<any>(contextA, '/events')).total).toBe(0);
    await pageB.goto('/contribution');
    await expect(pageB.getByText('Пока нет оценённых действий')).toBeVisible();
  });

  test('A — повтор по расписанию не создаёт дубль, отдельная отметка создаёт', async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow' }).format(new Date());
    const date = new Date(`${today}T12:00:00Z`);
    const weekday = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() + 1);
    const tomorrow = date.toISOString().slice(0, 10);
    const preset = await api<any>(contextA, '/presets', { method: 'POST', data: {
      title: 'Полить все домашние растения', unit: 'Один полив', category_id: categories[0].id,
      mode: 'base', default_allocations: [{ user_id: users[0].id, share_bps: 10000 }],
      schedule: { type: 'weekdays', weekdays: [weekday], start_date: today },
    } });
    await api(contextA, `/presets/${preset.id}/favorite`, { method: 'PUT', data: { favorite: true, position: 1 } });
    const agenda = await api<{ items: { preset: { id: number }; version: number }[] }>(contextB, `/agenda?from=${today}&to=${tomorrow}`);
    const occurrence = agenda.items.find(item => item.preset.id === preset.id);
    expect(occurrence).toBeDefined();
    await pageA.goto('/today');
    await pageA.getByRole('button', { name: `Отметить: ${preset.title}` }).click();
    await expect.poll(async () => (await api<any>(contextA, '/events')).total).toBe(1);
    const body = { expected_version: occurrence!.version, expected_preset_version: preset.version, use_defaults: true, intent: 'quick', idempotency_key: randomUUID() };
    const duplicate = await contextB.request.post(`/api/agenda/${preset.id}/${today}/complete`, {
      data: body, headers: { Origin: baseURL, 'X-CSRF-Token': (await api<any>(contextB, '/auth/me')).csrf_token },
    });
    expect([200, 409]).toContain(duplicate.status());
    expect((await api<any>(contextA, '/events')).total).toBe(1);
    // The agenda and report above the button reflow after the scheduled mark.
    // Activate the focused control and verify the standalone POST before checking storage.
    const again = pageA.getByRole('button', { name: 'Отметить ещё раз', exact: true });
    await expect(again).toBeVisible();
    await expect(again).toBeEnabled();
    const [standalone] = await Promise.all([
      pageA.waitForResponse(response => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/events'
        && response.request().postDataJSON().intent === 'standalone'),
      again.press('Enter'),
    ]);
    expect(standalone.ok()).toBe(true);
    await expect.poll(() => api(contextA, `/events?preset_id=${preset.id}`)).toMatchObject({
      total: 2,
      items: expect.arrayContaining([
        expect.objectContaining({ occurrence_date: today }),
        expect.objectContaining({ occurrence_date: null }),
      ]),
    });
  });

  test('B — поздние личная оценка и согласованный backfill', async () => {
    const preset = await api<any>(contextA, '/presets', { method: 'POST', data: { title: 'Разобрать старые документы', unit: 'Один разбор', category_id: categories[1].id, mode: 'base', default_allocations: [{ user_id: users[0].id, share_bps: 10000 }] } });
    const event = await api<any>(contextA, '/events', { method: 'POST', data: { preset_id: preset.id, expected_preset_version: preset.version, use_defaults: true, intent: 'standalone', idempotency_key: randomUUID() } });
    const before = await api<any>(contextA, `/reports/contribution?from=2020-01-01&to=2030-01-01&view=agreed`);
    expect(before.coverage.included).toBe(0);
    await api(contextA, `/events/${event.id}/rating/me`, { method: 'PUT', data: { value: 5, expected_version: event.version } });
    const afterA = await api<any>(contextA, `/events/${event.id}`);
    await api(contextB, `/events/${event.id}/rating/me`, { method: 'PUT', data: { value: 2, expected_version: afterA.version } });
    const proposal = await api<any>(contextA, `/presets/${preset.id}/weight-proposals`, { method: 'POST', data: { value: 3, scope: 'future_and_selected', target_definition_revision: 1, backfill_event_ids: [event.id], expected_version: preset.version } });
    await api(contextB, `/weight-proposals/${proposal.id}/accept`, { method: 'POST', data: { expected_version: proposal.version } });
    const updated = await api<any>(contextA, `/events/${event.id}`);
    expect(updated.agreed_weight).toBe(3);
    expect(updated.ratings_snapshot).toMatchObject({ [users[0].id]: 5, [users[1].id]: 2 });
    expect((await api<any>(contextA, `/events/${event.id}/history`)).items.length).toBeGreaterThanOrEqual(4);
  });

  test('C — два клиента завершают одну задачу только один раз, отмена открывает её', async () => {
    const preset = (await api<any>(contextA, '/presets')).items[0];
    const task = await api<any>(contextA, '/tasks', { method: 'POST', data: { preset_id: preset.id, due_date: null, note: 'Один слот', assignee: 'any' } });
    const complete = (context: BrowserContext) => api<any>(context, `/tasks/${task.id}/complete`, { method: 'POST', data: { expected_version: task.version, use_defaults: true, intent: 'quick', idempotency_key: randomUUID() }, failOnStatusCode: false });
    const [one, two] = await Promise.all([complete(contextA), complete(contextB)]);
    const ids = new Set([one.id, two.id].filter(Boolean));
    expect(ids.size).toBe(1);
    const completion = one.id ? one : two;
    const authorContext = completion.recorded_by === users[0].id ? contextA : contextB;
    await api(authorContext, `/events/${completion.id}/cancel`, { method: 'POST', data: { expected_version: completion.version } });
    const reopened = (await api<any>(contextA, '/tasks')).items.find((x: any) => x.id === task.id);
    expect(reopened.status).toBe('open');
  });

  test('D — общий список покупок не начисляет баллы', async () => {
    const before = await api<any>(contextA, '/reports/contribution?from=2020-01-01&to=2030-01-01&view=agreed');
    await pageA.goto('/shopping');
    await pageA.getByRole('button', { name: 'Добавить покупку' }).click();
    await pageA.getByLabel('Что купить').fill('Оливковое масло extra virgin 0,75 л');
    await pageA.getByLabel('Количество').fill('2 бутылки');
    await pageA.getByRole('button', { name: 'Добавить', exact: true }).click();
    await pageB.goto('/shopping');
    await expect(pageB.getByText('Оливковое масло extra virgin 0,75 л')).toBeVisible();
    await pageB.getByRole('checkbox', { name: /Куплено: Оливковое масло/ }).click();
    await expect(pageB.getByText('Куплено вами')).toBeVisible();
    await pageA.reload();
    await expect(pageA.getByText('Куплено партнёром')).toBeVisible();
    const bought = (await api<any>(contextA, '/shopping')).items.find((x: any) => x.title.startsWith('Оливковое'));
    expect(bought.purchased_by).toBe(users[1].id);
    const after = await api<any>(contextA, '/reports/contribution?from=2020-01-01&to=2030-01-01&view=agreed');
    expect(after.coverage).toEqual(before.coverage);
  });

  test('D — синхронизация покупки не подменяет версию открытого черновика', async () => {
    const item = await api<{ id: number; version: number }>(contextA, '/shopping', {
      method: 'POST', data: { title: 'Кофе', quantity: '1 пачка' },
    });
    for (const page of [pageA, pageB]) {
      await page.goto('/shopping');
      await page.getByRole('button', { name: 'Изменить: Кофе' }).click();
    }
    const draft = pageA.getByRole('dialog', { name: 'Изменить покупку' });
    await draft.getByLabel('Заметка').fill('В зёрнах');
    await pageB.getByLabel('Количество').fill('2 пачки');
    await pageB.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(pageB.getByText('2 пачки', { exact: true })).toBeVisible();

    // Wait for the real background refresh behind the still-open drawer.
    await expect(pageA.locator('.row .meta').filter({ hasText: /^2 пачки$/ })).toBeVisible({ timeout: 22_000 });
    await expect(draft.getByLabel('Количество')).toHaveValue('1 пачка');
    const patch = pageA.waitForResponse(r => r.url().endsWith(`/api/shopping/${item.id}`) && r.request().method() === 'PATCH');
    await draft.getByRole('button', { name: 'Сохранить', exact: true }).click();
    const conflict = await patch;
    expect(conflict.request().postDataJSON().expected_version).toBe(item.version);
    expect(conflict.status()).toBe(409);
    await expect(draft.getByRole('alert')).toContainText('Пункт уже изменён');
    await expect(draft.getByLabel('Заметка')).toHaveValue('В зёрнах');
    await draft.getByRole('button', { name: 'Сверить изменения' }).click();
    await expect(draft.getByLabel('Количество')).toHaveValue('2 пачки');
    await expect(draft.getByLabel('Заметка')).toHaveValue('В зёрнах');
    await draft.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(draft).toBeHidden();
    await pageB.reload();
    for (const page of [pageA, pageB]) {
      await expect(page.getByText('2 пачки · В зёрнах')).toBeVisible();
    }
  });

  test('E — источник финансов и extra не меняют основной процент', async () => {
    const finance = categories.find(c => c.kind === 'finance')!;
    const p = await api<any>(contextA, '/presets', { method: 'POST', data: { title: 'Оплатить месячный пакет терапии', unit: 'Один пакет', category_id: finance.id, mode: 'base', amount_minor: 123456, beneficiary: users[0].id, default_allocations: [{ user_id: users[1].id, share_bps: 10000 }] } });
    const proposal = await api<any>(contextA, `/presets/${p.id}/weight-proposals`, { method: 'POST', data: { value: 4, scope: 'future_and_selected', target_definition_revision: 1, backfill_event_ids: [], expected_version: p.version } });
    await api(contextB, `/weight-proposals/${proposal.id}/accept`, { method: 'POST', data: { expected_version: proposal.version } });
    await api(contextA, '/events', { method: 'POST', data: { preset_id: p.id, expected_preset_version: (await api<any>(contextA, `/presets/${p.id}`)).version, use_defaults: true, intent: 'standalone', idempotency_key: randomUUID() } });
    const base = await api<any>(contextA, '/reports/contribution?from=2020-01-01&to=2030-01-01&view=agreed');
    const extra = await api<any>(contextA, '/presets', { method: 'POST', data: { title: 'Неожиданный особенный поступок', unit: 'Один поступок', category_id: categories[0].id, mode: 'extra', default_allocations: [{ user_id: users[0].id, share_bps: 10000 }] } });
    await api(contextA, '/events', { method: 'POST', data: { preset_id: extra.id, expected_preset_version: extra.version, use_defaults: true, intent: 'standalone', idempotency_key: randomUUID() } });
    const after = await api<any>(contextA, '/reports/contribution?from=2020-01-01&to=2030-01-01&view=agreed');
    expect(after.members.map((m: any) => m.pct)).toEqual(base.members.map((m: any) => m.pct));
    const financialEvent = (await api<any>(contextA, '/events')).items.find((e: any) => e.preset_id === p.id);
    expect(financialEvent.amount_minor).toBe(123456);
    expect(financialEvent.allocations[String(users[1].id)]).toBe(10000);
    expect(financialEvent.recorded_by).toBe(users[0].id);
  });

  test('F — вход и повтор кнопкой после потери ответа не дублируют быструю отметку', async ({ page }) => {
    const preset = await api<{ id: number; title: string }>(contextB, '/presets', { method: 'POST', data: {
      title: 'Проверить почтовый ящик', unit: 'Одна проверка', category_id: categories[0].id,
      mode: 'base', default_allocations: 'recorder',
    } });
    await api(contextB, `/presets/${preset.id}/favorite`, { method: 'PUT', data: { favorite: true, position: 0 } });
    const events = () => api<{ total: number; items: { id: number }[] }>(contextA, `/events?preset_id=${preset.id}`);
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, accountB);
    const first = page.waitForRequest('**/api/events');
    await page.route('**/api/events', async route => {
      // Commit the real write, then drop only its response to the browser.
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      await route.abort('internetdisconnected');
    }, { times: 1 });
    await page.getByRole('button', { name: `Отметить: ${preset.title}` }).click();
    await expect(page.getByRole('alert')).toContainText('Нет связи с сервером');
    await page.screenshot({ path: '.impeccable/review/e2e-offline-error-390.png', fullPage: true });
    const original = (await first).postDataJSON();
    expect(original.intent).toBe('quick');
    expect(original.idempotency_key).toBeTruthy();
    const committed = await events();
    expect(committed.total).toBe(1);

    const retry = page.waitForResponse('**/api/events');
    await page.getByRole('button', { name: 'Повторить отправку' }).click();
    const response = await retry;
    expect(response.request().postDataJSON()).toEqual(original);
    expect((await response.json()).id).toBe(committed.items[0].id);
    await expect(page.getByRole('status')).toContainText(`«${preset.title}» отмечено`);
    await expect(page.getByRole('alert')).toBeHidden();
    expect((await events()).total).toBe(1);
  });

  test('главная устойчиво показывает четыре быстрых карточки сеткой 2×2', async () => {
    for (const [position, title] of [[2, 'Проверить семейный календарь'], [3, 'Разобрать чистое бельё']] as const) {
      const preset = await api<any>(contextA, '/presets', { method: 'POST', data: {
        title, unit: 'Одно выполнение', category_id: categories[position === 2 ? 1 : 0].id,
        mode: 'base', default_allocations: [{ user_id: users[0].id, share_bps: 10000 }],
      } });
      await api(contextA, `/presets/${preset.id}/favorite`, { method: 'PUT', data: { favorite: true, position } });
    }
    await pageA.setViewportSize({ width: 390, height: 844 });
    await pageA.goto('/today');
    await expect(pageA.getByRole('button', { name: /^Отметить:/ })).toHaveCount(4);
    await expect(pageA.locator('.quickGrid')).toHaveCSS('grid-template-columns', /\d+(\.\d+)?px \d+(\.\d+)?px/);
    await pageA.goto('/tasks?tab=presets');
    await expect(pageA.getByRole('button', { name: 'В быстрые отметки: Разобрать старые документы' })).toBeDisabled();
    await expect(pageA.getByRole('button', { name: 'Отметить: Разобрать старые документы' })).toBeEnabled();
  });

  test('Недействительное приглашение: запрос новой ссылки вместо повторной регистрации', async ({ page }) => {
    await page.goto('/join#token=invalid-invite');
    await page.getByLabel('Ваше имя').fill(accountB.name);
    await page.getByLabel('Логин').fill(accountB.login);
    await page.getByLabel('Пароль').fill(accountB.password);
    await page.getByRole('button', { name: 'Присоединиться' }).click();
    await expect(page.getByRole('heading', { name: 'Приглашение недействительно' })).toBeVisible();
    await expect(page.getByText(/новую ссылку.*«Мы»/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Войти' })).toBeVisible();
    await expect(page.getByLabel('Ваше имя')).toHaveCount(0);
  });

  test('защита SPA/API — неизвестный API остаётся JSON 404', async () => {
    const response = await contextA.request.get('/api/definitely-missing');
    expect(response.status()).toBe(404);
    expect(response.headers()['content-type']).toContain('application/json');
    expect(await response.json()).toMatchObject({ code: 'not_found' });
  });
});
