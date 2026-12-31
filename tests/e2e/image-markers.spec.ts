import { expect, test, type Page } from '@playwright/test';
import { createDemoWorld, type MapObject, type World } from '../../packages/map-model/src/index';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
const user = { id: '00000000-0000-4000-8000-000000000050', email: 'alice@example.test', displayName: 'Alice', isAdmin: false };
const image = { id: '10000000-0000-4000-8000-000000000099', name: 'Image témoin', byteSize: Buffer.from(png, 'base64').length, width: 1, height: 1 };
type Role = 'owner' | 'editor' | 'viewer';

async function installMock(page: Page, role: Role, options: { initialMarker?: boolean; delayImage?: boolean } = {}) {
  const world = createDemoWorld();
  const other = structuredClone(world);
  other.id = '10000000-0000-4000-8000-000000000010'; other.name = 'Autre monde'; other.slug = 'autre-monde';
  world.objects = []; other.objects = [];
  if (options.initialMarker) world.objects.push({
    id: '10000000-0000-4000-8000-000000000077', layerId: world.layers[0]!.id, name: 'Repère privé',
    kind: 'image_marker', geometry: { type: 'Point', coordinates: [0, 0] },
    style: { color: '#e6b96c', opacity: 1 }, properties: { assetId: image.id },
  });
  let images = options.initialMarker ? [image] : [];
  let reads = 0; let writes = 0; let releaseImage: (() => void) | undefined;
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url()); const path = url.pathname; const method = route.request().method();
    let body: unknown = { initialized: true, status: 'ok' }; let status = 200;
    if (path === '/api/v1/auth/refresh') body = { user, accessToken: 'test' };
    else if (path === '/api/v1/auth/logout') { status = 204; body = undefined; }
    else if (path === '/api/v1/worlds') body = [{ ...world, role }, { ...other, role }];
    else if (path === '/api/v1/worlds/' + world.id || path === '/api/v1/worlds/' + other.id) {
      const selected: World = path.endsWith(other.id) ? other : world;
      body = { world: selected, role, objectsComplete: true, objectCount: selected.objects.length };
    } else if (path === '/api/v1/worlds/' + world.id + '/tiles' || path === '/api/v1/worlds/' + other.id + '/tiles') {
      const selected: World = path.includes(other.id) ? other : world;
      body = { revision: selected.revision, objects: selected.objects, total: selected.objects.length, reduced: false };
    } else if (path === '/api/v1/worlds/' + world.id + '/assets/' + image.id) {
      expect(route.request().headers()['authorization']).toBe('Bearer test');
      reads++;
      if (options.delayImage) await new Promise<void>(resolve => { releaseImage = resolve; });
      body = { ...image, data: png };
    } else if (path === '/api/v1/worlds/' + world.id + '/assets' && method === 'POST') {
      expect(role).not.toBe('viewer');
      expect(route.request().postDataJSON()).toEqual({ name: image.name, data: png });
      images = [image]; body = image; status = 201;
    } else if (path === '/api/v1/worlds/' + world.id + '/assets') body = images;
    else if (path === '/api/v1/worlds/' + other.id + '/assets') body = [];
    else if (path === '/api/v1/worlds/' + world.id + '/points' && method === 'POST') {
      expect(role).not.toBe('viewer'); expect(url.searchParams.get('compact')).toBe('1');
      const input = route.request().postDataJSON();
      expect(input).toMatchObject({ name: 'Repère privé', kind: 'image_marker', assetId: image.id, revision: world.revision, layerId: world.layers[0]!.id });
      expect(input.longitude).toBeCloseTo(0, 5); expect(input.latitude).toBeCloseTo(0, 5);
      const created: MapObject = { id: '10000000-0000-4000-8000-000000000077', layerId: input.layerId, name: input.name,
        kind: input.kind, geometry: { type: 'Point', coordinates: [input.longitude, input.latitude] }, style: { color: '#e6b96c', opacity: 1 }, properties: { assetId: input.assetId } };
      world.objects.push(created); world.revision++; writes++;
      body = { world: { ...world, objects: [created] }, role, objectsComplete: false, objectCount: world.objects.length }; status = 201;
    } else if (path === '/api/v1/links/private/worlds/' + world.id || path === '/api/v1/links/private/worlds/' + other.id) body = { ownerKey: 'a'.repeat(50), worldKey: 'b'.repeat(50) };
    else if (path.includes('/links/private/worlds/') && path.includes('/objects/')) body = { ownerKey: 'a'.repeat(50), worldKey: 'b'.repeat(50), objectKey: 'c'.repeat(50) };
    try { await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }); } catch { /* Une requête retardée peut être annulée au changement de monde. */ }
  });
  async function open(name: RegExp) {
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name }).click();
  }
  await page.goto('/'); await open(/^Monde de démonstration/);
  return { world, other, open, reads: () => reads, writes: () => writes, releaseImage: () => releaseImage?.() };
}

async function expectImageHitbox(page: Page) {
  const canvas = page.getByTestId('map-host').locator('canvas');
  const bounds = (await canvas.boundingBox())!;
  // La pastille de remplacement mesure 10 px ; l’image chargée mesure 40 px.
  await expect.poll(async () => {
    await page.mouse.click(bounds.x + bounds.width / 2 + 15, bounds.y + bounds.height / 2);
    return page.getByRole('region', { name: 'Lieu sélectionné' }).count();
  }, { timeout: 20000 }).toBe(1);
  await expect(page.getByRole('region', { name: 'Lieu sélectionné' })).toContainText('Repère privé');
}

for (const role of ['owner', 'editor'] as const) {
  test('importer et placer un repère illustré privé : ' + role, async ({ page }) => {
    test.setTimeout(90000);
    const mock = await installMock(page, role);
    await page.getByText('Images du monde', { exact: true }).click();
    const library = page.locator('alarmap-asset-library');
    await expect(library.getByText('Aucune image dans ce monde.')).toBeVisible();
    await library.getByLabel('Nom de l’image').fill(image.name);
    await library.getByLabel('Fichier PNG').setInputFiles({ name: 'temoin.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await library.getByRole('button', { name: 'Importer l’image' }).click();
    await expect(library.getByText('Image importée dans ce monde.')).toBeVisible();
    await page.getByLabel('Type de repère').selectOption('image_marker');
    await expect(page.getByLabel('Image du repère').locator('option', { hasText: image.name })).toHaveCount(1);
    await page.getByLabel('Image du repère').selectOption(image.id);
    await page.getByLabel('Nom du lieu', { exact: true }).fill('Repère privé');
    await page.getByRole('button', { name: 'Placer sur la carte', exact: true }).click();
    const bounds = (await page.getByTestId('map-host').locator('canvas').boundingBox())!;
    await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    expect(mock.writes()).toBe(0);
    await page.getByRole('button', { name: 'Enregistrer le lieu', exact: true }).click();
    await expect(page.getByText('Repère illustré enregistré.', { exact: true })).toBeVisible();
    expect(mock.writes()).toBe(1);
    await expect.poll(mock.reads).toBeGreaterThan(0);
    await expectImageHitbox(page);
  });
}

test('un lecteur peut voir le repère privé sans pouvoir en créer', async ({ page }) => {
  test.setTimeout(90000);
  const mock = await installMock(page, 'viewer', { initialMarker: true });
  await expect(page.getByLabel('Type de repère')).toHaveCount(0);
  await expect.poll(mock.reads).toBeGreaterThan(0);
  await expectImageHitbox(page);
  expect(mock.writes()).toBe(0);
});

test('un chargement retardé ne réaffiche pas une image du monde précédent', async ({ page }) => {
  test.setTimeout(90000);
  const mock = await installMock(page, 'owner', { initialMarker: true, delayImage: true });
  await expect.poll(mock.reads).toBeGreaterThan(0);
  await mock.open(/^Autre monde/);
  await expect(page.getByRole('heading', { name: 'Autre monde', exact: true })).toBeVisible();
  const canvas = page.getByTestId('map-host').locator('canvas');
  const before = await canvas.screenshot();
  mock.releaseImage();
  await page.getByLabel('Type de repère').selectOption('image_marker');
  await expect(page.getByText('Aucune image disponible. Importez un PNG, JPEG ou WebP dans Images du monde.')).toBeVisible();
  await expect(page.getByLabel('Image du repère').locator('option', { hasText: image.name })).toHaveCount(0);
  const after = await canvas.screenshot();
  expect(before.equals(after)).toBe(true);
});

test('le repère illustré est visible et sélectionnable sur le globe', async ({ page }) => {
  test.setTimeout(90000);
  const mock = await installMock(page, 'viewer', { initialMarker: true });
  await expect.poll(mock.reads).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Globe 3D', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Globe 3D', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'Atlas', exact: true }).click();
  await page.getByRole('button', { name: 'Localiser Repère privé', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Lieu sélectionné' })).toContainText('Repère privé');
  await page.getByRole('button', { name: 'Fermer la fiche' }).click();
  await expectImageHitbox(page);
});


test('une image retardée ne réapparaît pas après déconnexion', async ({ page }) => {
  test.setTimeout(90000);
  const mock = await installMock(page, 'owner', { initialMarker: true, delayImage: true });
  await expect.poll(mock.reads).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Se déconnecter', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Mon espace', exact: true })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(page.getByText('Scène de référence partagée — aucune sauvegarde serveur à ce stade.', { exact: true })).toBeVisible();
  const canvas = page.getByTestId('map-host').locator('canvas');
  const before = await canvas.screenshot();
  mock.releaseImage();
  await expect(page.getByRole('heading', { name: 'Monde de démonstration', exact: true })).toBeVisible();
  expect(before.equals(await canvas.screenshot())).toBe(true);
});
test('une écriture commencée sous un compte ne repart pas sous un autre', async ({ page }) => {
  test.setTimeout(90000);
  await installMock(page, 'owner');
  const otherUser = { ...user, id: '00000000-0000-4000-8000-000000000051', displayName: 'Bob' };
  let attempts = 0;

  // Simule un cookie changé dans un autre onglet juste avant le renouvellement.
  await page.route('**/api/v1/auth/refresh', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ user: otherUser, accessToken: 'other-account-token' }),
  }));
  await page.route('**/api/v1/worlds/**/points?*', route => {
    attempts++;
    return route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
  });

  await page.getByLabel('Nom du lieu', { exact: true }).fill('Lieu privé');
  await page.getByRole('button', { name: 'Enregistrer le lieu', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Bob', exact: true })).toBeVisible();
  await expect(page.getByText('Scène de référence partagée — aucune sauvegarde serveur à ce stade.')).toBeVisible();
  expect(attempts).toBe(1);
  await expect(page.getByText('Lieu privé', { exact: true })).toHaveCount(0);
});