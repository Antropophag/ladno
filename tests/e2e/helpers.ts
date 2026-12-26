import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import axe from 'axe-core';
import { baseURL } from './origin';
import brand from '../../config/brand.json';

export const accountA = { name: 'Полина', login: 'polina-e2e', password: 'correct horse battery' };
export const accountB = { name: 'Тимофей', login: 'timofey-e2e', password: 'another correct horse' };

export function brandColor(name: keyof typeof brand.colors) {
  const hex = brand.colors[name];
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${channels.join(', ')})`;
}

export async function expectAccessibleControls(page: Page) {
  await page.evaluate(axe.source);
  const failures = await page.evaluate(async () => {
    const { violations } = await (window as Window & { axe: typeof axe }).axe.run({
      runOnly: ['aria-prohibited-attr', 'aria-valid-attr-value', 'button-name', 'link-name', 'label-content-name-mismatch', 'color-contrast'],
    });
    return violations.flatMap(rule => rule.nodes.map(node => `${rule.id}: ${node.target} ${node.failureSummary}`));
  });
  expect(failures).toEqual([]);
}

export async function setupHousehold(page: Page) {
  await page.goto('/');
  await page.getByLabel('Токен первого запуска').waitFor({ state: 'visible' });
  if (await page.getByLabel('Токен первого запуска').isVisible()) {
    await expectAccessibleControls(page);
    await page.getByLabel('Токен первого запуска').fill('e2e-bootstrap-token');
    await page.getByLabel('Название пространства').fill('Дом Полины и Тимофея');
    await page.getByLabel('Ваше имя').fill(accountA.name);
    await page.getByLabel('Логин').fill(accountA.login);
    await page.getByLabel('Пароль').fill(accountA.password);
    await page.getByRole('button', { name: 'Создать пространство' }).click();
  }
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole('heading', { name: 'Сегодня', exact: true })).toBeVisible();
}

export async function login(page: Page, account = accountA) {
  await page.goto('/login');
  if (!page.url().endsWith('/today')) {
    await page.getByLabel('Логин').fill(account.login);
    await page.getByLabel('Пароль').fill(account.password);
    await page.getByRole('button', { name: 'Войти' }).click();
  }
  await expect(page).toHaveURL(/\/today$/);
}

export async function twoContexts(browser: Browser) {
  const contextA = await browser.newContext({ locale: 'ru-RU', timezoneId: 'Europe/Moscow' });
  const contextB = await browser.newContext({ locale: 'ru-RU', timezoneId: 'Europe/Moscow' });
  return { contextA, contextB, pageA: await contextA.newPage(), pageB: await contextB.newPage() };
}

export async function csrf(context: BrowserContext) {
  const response = await context.request.get('/api/auth/me');
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()).csrf_token as string;
}

export async function api<T>(context: BrowserContext, path: string, options: {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  data?: unknown;
  failOnStatusCode?: boolean;
} = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {};
  if (method !== 'GET') {
    headers.Origin = baseURL;
    headers['X-CSRF-Token'] = await csrf(context);
  }
  const response = await context.request.fetch(`/api${path}`, {
    method,
    data: options.data,
    headers,
    failOnStatusCode: options.failOnStatusCode ?? true,
  });
  return response.json() as Promise<T>;
}

export async function expectNoHorizontalOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() =>
    Math.max(document.body.scrollWidth, document.documentElement.scrollWidth)
      <= document.documentElement.clientWidth,
  )).toBe(true);
}

export function watchPageErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  return errors;
}
