import { expect, test, type Browser, type Page } from '@playwright/test';

/** Two people meet on a real installation: PLAYWRIGHT_BASE_URL=https://… npx playwright test */
const RUN = Date.now().toString(36);
const PASSWORD = `parola lunga ${RUN}`;
const TITLE = `Bicicletă de probă ${RUN}`;

async function join(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (error) => expect.soft(error, 'uncaught error in the page').toBeNull());
  await page.goto('/inregistrare');
  await page.getByLabel('E-mail').fill(`e2e-${name}-${RUN}@example.com`);
  await page.getByLabel('Parolă', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Creează contul' }).click();
  await expect(page).toHaveURL(/\/cont$/);
  return page;
}

async function leave(page: Page) {
  await page.goto('/cont/securitate');
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByLabel('Parola ta').fill(PASSWORD);
  await page.getByRole('button', { name: 'Șterge contul definitiv' }).click();
  await expect(page).toHaveURL(/\/$/);
}

test('a bicycle is published, negotiated and sold', async ({ browser }) => {
  const [seller, buyer] = await Promise.all([join(browser, 'vanzator'), join(browser, 'cumparator')]);

  await test.step('the seller fills in a profile and publishes', async () => {
    await seller.goto('/cont/profil');
    await seller.getByLabel('Nume').fill('Ana Probă');
    await seller.getByLabel('Telefon').fill('0712345678');
    await seller.getByRole('button', { name: 'Salvează' }).click();
    await expect(seller.getByText('Profil salvat.')).toBeVisible();

    await seller.goto('/vinde');
    await seller.getByTestId('poze').setInputFiles(['public/icon-512.png', 'public/icon-maskable.png']);
    await expect(seller.getByAltText('Poza 2')).toBeVisible();
    await seller.getByLabel('Titlu').fill(TITLE);
    await seller.getByRole('button', { name: 'Sport' }).click();
    await seller.getByRole('button', { name: 'Folosit' }).click();
    await seller.getByLabel('Descriere').fill('Frâne noi, roți de 28.\nSe poate proba.');
    await seller.getByLabel('Suma').fill('1.250');
    await seller.getByLabel('Negociabil').check();
    await seller.getByLabel('Localitate').fill('Cluj-Napoca');
    await seller.getByLabel('Județ').selectOption('Cluj');
    await seller.getByRole('button', { name: 'Publică anunțul' }).click();
    await expect(seller).toHaveURL(/\/anunt\/bicicleta-de-proba/);
    await expect(seller.getByRole('heading', { name: TITLE })).toBeVisible();
  });

  await test.step('the buyer finds it by searching', async () => {
    await expect(async () => {
      await buyer.goto(`/anunturi?q=${encodeURIComponent(`bicicleta ${RUN}`)}`);
      await expect(buyer.getByRole('link', { name: TITLE }).first()).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 30_000 });
    await buyer.getByRole('link', { name: TITLE }).first().click();
    await expect(buyer.getByRole('heading', { name: TITLE })).toBeVisible();
    await buyer.getByRole('button', { name: 'Arată telefonul' }).click();
    await expect(buyer.getByRole('link', { name: /712/ })).toBeVisible();
    await buyer.getByRole('button', { name: /favorite|Salvează/i }).first().click();
  });

  await test.step('they talk without reloading the page', async () => {
    await buyer.getByRole('button', { name: 'Trimite mesaj' }).click();
    await buyer.getByRole('textbox', { name: 'Mesaj' }).fill('Bună! Mai e disponibilă?');
    await buyer.getByRole('button', { name: 'Trimite', exact: true }).click();
    await expect(buyer).toHaveURL(/\/mesaje\//);

    await seller.goto('/mesaje');
    await seller.getByRole('link', { name: /Mai e disponibilă/ }).click();
    const messages = (page: Page) => page.getByRole('log', { name: 'Mesaje' });
    await expect(messages(seller).getByText('Mai e disponibilă?')).toBeVisible();
    await expect(buyer.getByLabel('Citit', { exact: true })).toBeVisible();
    await seller.getByRole('textbox', { name: 'Mesaj' }).fill('Da, vino când vrei.');
    await expect(buyer.getByText('Ana Probă scrie…')).toBeVisible();
    await seller.keyboard.press('Enter');
    await expect(messages(buyer).getByText('Da, vino când vrei.')).toBeVisible();
  });

  await test.step('they agree on a price', async () => {
    await buyer.getByRole('link', { name: TITLE }).last().click();
    await buyer.getByRole('button', { name: 'Fă o ofertă' }).click();
    await buyer.getByLabel('Suma ta (lei)').fill('1100');
    await buyer.getByRole('button', { name: 'Trimite oferta' }).click();
    await expect(buyer.getByText('Oferta a fost trimisă')).toBeVisible();

    await seller.goto('/notificari');
    await seller.getByRole('link', { name: /Ai primit o ofertă de 1\.100 lei/ }).click();
    await seller.getByRole('button', { name: 'Acceptă' }).click();
    await expect(seller.getByText('Acceptată', { exact: true })).toBeVisible();

    await buyer.goto('/notificari');
    await buyer.getByRole('link', { name: /a fost acceptată/ }).click();
    await buyer.getByRole('button', { name: 'Lasă o recenzie' }).click();
    await buyer.getByRole('radio', { name: 'Excelent' }).check({ force: true });
    await buyer.getByRole('dialog').getByRole('textbox').fill('Totul a fost cum scria în anunț.');
    await buyer.getByRole('dialog').getByRole('button', { name: /Trimite|Publică/ }).click();
    await expect(buyer.getByRole('dialog')).toBeHidden();
  });

  await test.step('the review is on the page of the seller', async () => {
    await buyer.goto('/cont/oferte');
    await buyer.getByRole('link', { name: 'Ana Probă' }).click();
    await expect(buyer.getByText('Totul a fost cum scria în anunț.')).toBeVisible();
  });

  await test.step('a lower price reaches those who saved the listing', async () => {
    await seller.goto('/cont');
    await seller.getByRole('link', { name: 'Modifică' }).click();
    await seller.getByLabel('Suma').fill('999,50');
    await seller.getByRole('button', { name: 'Salvează' }).click();
    await expect(seller.getByRole('heading', { name: 'Istoricul prețului' })).toBeVisible();
    await buyer.goto('/notificari');
    // Shown in the list and, when it arrives just now, as a message on the screen.
    await expect(buyer.getByText(/s-a ieftinit de la 1\.250 lei la 999,50 lei/).first()).toBeVisible();
  });

  await test.step('both delete their accounts and everything is gone', async () => {
    await leave(buyer);
    await leave(seller);
    await expect(async () => {
      await buyer.goto(`/anunturi?q=${encodeURIComponent(`bicicleta ${RUN}`)}`);
      await expect(buyer.getByRole('link', { name: TITLE })).toHaveCount(0, { timeout: 1000 });
    }).toPass({ timeout: 30_000 });
  });
});
