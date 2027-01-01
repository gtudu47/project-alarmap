import { expect, test } from '@playwright/test';
import { createDemoWorld } from '../../packages/map-model/src/index';

test('découvrir une carte publique puis ouvrir sa copie publiée', async ({ page }) => {
  const world = createDemoWorld(); world.name = 'Atlas public'; world.status = 'public';
  await page.route('**/api/v1/links/public/catalog', route => route.fulfill({ status: 404 }));
  await page.route('**/api/v1/public/worlds', route => {
    expect(route.request().headers()['authorization']).toBeUndefined();
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ slug: world.slug, name: world.name, revision: world.revision }]) });
  });
  await page.route('**/api/v1/public/worlds/' + world.slug, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(world) }));
  await page.goto('/?page=accueil');
  await page.getByRole('link', { name: 'Cartes publiques', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Cartes publiques', exact: true })).toBeVisible();
  await expect(page.getByText('Révision publiée ' + world.revision)).toBeVisible();
  await expect(page.getByTestId('map-host').locator('canvas')).toHaveCount(0);
  await page.getByRole('link', { name: 'Consulter Atlas public' }).click();
  await expect(page.getByRole('heading', { name: 'Atlas public', exact: true })).toBeVisible();
  await expect(page.getByText('Révision publiée en lecture seule.')).toBeVisible();
});

test('refuser un catalogue invalide puis afficher un catalogue vide après réessai', async ({ page }) => {
  let attempts = 0;
  await page.route('**/api/v1/links/public/catalog', route => {
    attempts++; const body = attempts === 1 ? [{ slug: 'https://example.test', name: 'Invalide', revision: 0 }] : [];
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('/viewer/?catalogue=1');
  await expect(page.getByRole('alert')).toContainText('Impossible de charger');
  await expect(page.getByRole('link', { name: /Consulter Invalide/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByText('Aucune carte publique pour le moment.')).toBeVisible();
});

test('le catalogue reste lisible sur mobile', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route('**/api/v1/links/public/catalog', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ slug: 'atlas-public', name: 'Un atlas public', revision: 1 }]) }));
  await page.goto('/viewer/?catalogue=1');
  await expect(page.getByRole('link', { name: 'Consulter Un atlas public' })).toBeVisible();
  const widths = await page.evaluate(() => ({ viewport: window.innerWidth, content: document.documentElement.scrollWidth }));
  expect(widths.content).toBeLessThanOrEqual(widths.viewport);
});


test('le catalogue ouvre l’adresse opaque d’un monde publié', async ({ page }) => {
  const world = createDemoWorld(); world.name = 'Atlas masqué'; world.status = 'public';
  const ownerKey = 'a'.repeat(50); const worldKey = 'b'.repeat(50);
  await page.route('**/api/v1/links/public/catalog', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ slug: world.slug, name: world.name, revision: world.revision, ownerKey, worldKey }]) }));
  await page.route('**/api/v1/links/public/resolve/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ world }) }));
  await page.goto('/viewer/?catalogue=1');
  await page.getByRole('link', { name: 'Consulter Atlas masqué' }).click();
  await expect(page.getByRole('heading', { name: 'Atlas masqué', exact: true })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/viewer/' + ownerKey + '/monde/' + worldKey);
});

test('poursuivre le catalogue après un échec sans perdre les cartes déjà affichées', async ({ page }) => {
  let failed = false;
  const cursor = '2026-01-02T03:04:05.123456Z~' + 'a'.repeat(50);
  await page.route('**/api/v1/links/public/catalog*', route => {
    const next = new URL(route.request().url()).searchParams.get('cursor');
    if (!next) return route.fulfill({ headers: { 'X-Next-Cursor': cursor }, json: [{ name: 'Atlas nord', slug: 'nord', revision: 1 }] });
    expect(next).toBe(cursor);
    if (!failed) { failed = true; return route.fulfill({ status: 503 }); }
    return route.fulfill({ json: [{ name: 'Atlas sud', slug: 'sud', revision: 2 }] });
  });
  await page.goto('/viewer/?catalogue=1');
  const more = page.getByRole('button', { name: 'Afficher plus de cartes' });
  await more.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Atlas nord' })).toBeVisible();
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Atlas nord', 'Atlas sud']);
  await expect(more).toHaveCount(0);
});
