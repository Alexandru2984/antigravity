import { expect, test as base, type Page } from '@playwright/test';

/** Every test also fails on errors in the console, which is how CSP violations show up. */
const test = base.extend<{ page: Page }>({
  page: async ({ page }, run) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
      const noise = /Failed to load resource|WebSocket connection/.test(message.text());
      if (message.type() === 'error' && !noise) problems.push(message.text());
    });
    await run(page);
    expect(problems).toEqual([]);
  },
});

const email = () => `e2e-${crypto.randomUUID()}@example.com`;

async function join(page: Page) {
  await expect(page.getByRole('heading', { name: 'Fă-ți cont' })).toBeVisible();
  await page.getByLabel('E-mail').fill(email());
  await page.getByLabel('Parolă', { exact: true }).fill('o parola destul de lunga');
  await page.getByRole('button', { name: 'Creează contul' }).click();
}

test('people browse, filter and open a listing', async ({ page, isMobile }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('main').getByRole('navigation', { name: 'Categorii' }).getByRole('link', { name: /Sport/ }).click();
  await expect(page).toHaveURL('/anunturi/sport');
  await expect(page.getByText('15 anunțuri')).toBeVisible();

  if (isMobile) await page.getByRole('button', { name: /Filtre/ }).click();
  await page.getByLabel('Preț maxim').filter({ visible: true }).fill('500');
  await page.getByRole('button', { name: 'Aplică' }).filter({ visible: true }).click();
  await expect(page).toHaveURL('/anunturi/sport?pret_max=500');
  await expect(page.getByText('3 anunțuri')).toBeVisible();

  await page.getByRole('link', { name: 'Bicicletă de oraș 5' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bicicletă de oraș 5' })).toBeVisible();
  await expect(page.getByText('Rândul doi, cu <b>semne</b> & diacritice')).toBeVisible();
});

test('search ignores diacritics and survives an empty result', async ({ page }) => {
  await page.goto('/');
  const box = page.getByRole('combobox', { name: 'Caută în anunțuri' }).filter({ visible: true });
  await box.fill('masina');
  await box.press('Enter');
  await expect(page).toHaveURL(/\/anunturi\?q=masina/);
  await expect(page.getByRole('link', { name: 'Mașină de familie 2', exact: true })).toBeVisible();
  await page.goto('/anunturi?q=zeppelin');
  await expect(page.getByText('Nimic', { exact: false }).first()).toBeVisible();
});

test('guests sign up and come back to the listing they wanted', async ({ page }) => {
  await page.goto('/anunt/000000000000000000000001');
  await page.getByRole('button', { name: 'Trimite mesaj' }).click();
  await expect(page).toHaveURL(/\/autentificare\?spre=/);
  await page.getByRole('link', { name: 'Fă-ți unul acum' }).click();
  await join(page);
  await expect(page).toHaveURL(/\/anunt\/.*000000000000000000000001$/);

  await page.getByRole('button', { name: 'Salvează' }).first().click();
  await expect(page.getByRole('button', { name: /Salvat/ }).first()).toBeVisible();
});

test('a wrong password is explained', async ({ page }) => {
  await page.goto('/autentificare');
  await page.getByLabel('E-mail').fill(email());
  await page.getByLabel('Parolă', { exact: true }).fill('gresita');
  await page.getByRole('button', { name: 'Intră în cont' }).last().click();
  await expect(page.getByRole('alert').filter({ hasText: 'parola' })).toBeVisible();
});

test('the sell form says what is missing and keeps the draft', async ({ page }) => {
  await page.goto('/inregistrare?spre=/vinde');
  await join(page);
  await page.getByRole('button', { name: 'Publică anunțul' }).click();
  await expect(page.getByText('Alege o categorie.')).toBeVisible();
  await expect(page.getByText('Alege județul.')).toBeVisible();

  await page.getByRole('button', { name: 'Sport și timp liber' }).click();
  await expect(page.getByText('cer între 200 lei și 450 lei')).toBeVisible();
  await page.getByLabel('Titlu').fill('Bicicletă pliabilă');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('pm_draft'))).toContain('Bicicletă pliabilă');
});

test('nothing is wider than the screen', async ({ page }) => {
  for (const path of ['/', '/anunturi', '/anunt/000000000000000000000002', '/autentificare', '/siguranta', '/despre', '/laborator', '/compara', `/vanzator/11111111-1111-4111-8111-111111111111`]) {
    await page.goto(path);
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(extra, path).toBeLessThanOrEqual(0);
  }
});

test('the theme is remembered', async ({ page }) => {
  await page.goto('/');
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const before = await theme();
  await page.getByRole('button', { name: /tem/i }).first().click();
  expect(await theme()).not.toBe(before);
  const after = await theme();
  await page.reload();
  expect(await theme()).toBe(after);
});

test('search engines get what they need', async ({ page, request, baseURL }) => {
  await page.goto('/anunt/000000000000000000000002');
  await expect(page).toHaveURL('/anunt/masina-de-familie-2-000000000000000000000002');
  expect(await page.locator('link[rel=canonical]').getAttribute('href')).toBe(page.url());
  const data = await page.locator('script[type="application/ld+json"]').allTextContents();
  const product = data.map((text) => JSON.parse(text) as Record<string, unknown>).find((item) => item['@type'] === 'Product');
  expect(product).toMatchObject({ name: 'Mașină de familie 2', offers: { price: '200.00', priceCurrency: 'RON' } });

  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toContain(`${baseURL}/anunt/masina-de-familie-2-000000000000000000000002`);
  expect(await (await request.get('/robots.txt')).text()).toContain(`Sitemap: ${baseURL}/sitemap.xml`);
  expect((await request.get('/anunt/ffffffffffffffffffffffff')).status()).toBe(404);
  expect((await request.get('/anunturi/nu-exista')).status()).toBe(404);
  expect((await request.get('/opengraph-image')).headers()['content-type']).toBe('image/png');
});

test('scripts without a nonce are refused', async ({ request }) => {
  const policy = (await request.get('/')).headers()['content-security-policy'] ?? '';
  expect(policy).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  expect(policy).not.toContain('unsafe-eval');
  expect(policy).toContain("frame-ancestors 'none'");
});
