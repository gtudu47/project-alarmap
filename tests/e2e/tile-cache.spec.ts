import { expect, test, type Page } from '@playwright/test';
import { createDemoWorld } from '../../packages/map-model/src/index';

async function mockWorld(page: Page) {
  const world = { ...createDemoWorld(), name: 'Monde partagé', id: '00000000-0000-4000-8000-000000000051' };
  const user = { id: '00000000-0000-4000-8000-000000000050', email: 'alice@example.test', displayName: 'Alice', isAdmin: false };
  const api = { revoked: false, summaries: 0, tiles: 0 };
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url());
    const path = '/api/v1/worlds/' + world.id;
    let json: unknown = { initialized: true, status: 'ok' };
    if (url.pathname.endsWith('/auth/refresh')) json = { user, accessToken: 'tile-cache-test' };
    else if (url.pathname.endsWith('/worlds')) json = [{ ...world, role: 'viewer' }];
    else if (url.pathname === path || url.pathname === path + '/tiles') {
      expect(route.request().headers()['authorization']).toBe('Bearer tile-cache-test');
      if (url.pathname === path) {
        expect(url.searchParams.get('summary')).toBe('1');
        api.summaries++;
        json = { world: { ...world, objects: [] }, role: 'viewer', objectsComplete: false, objectCount: 2 };
      } else {
        api.tiles++;
        const objects = url.searchParams.get('detailKm') === '1' ? [world.objects[0]] : world.objects;
        json = { revision: world.revision, objects, total: objects.length, reduced: false };
      }
      if (api.revoked) return route.fulfill({ status: 404, json: { message: 'Monde introuvable.' } });
    }
    await route.fulfill({ json });
  });

  return api;
}

async function openWorld(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Monde partagé/ }).click();
}

async function countTiles(page: Page) {
  return page.evaluate(async () => {
    const databases = await indexedDB.databases();
    if (!databases.some(db => db.name === 'alarmap-private-tiles')) return 0;
    return new Promise<number>((resolve, reject) => {
      const open = indexedDB.open('alarmap-private-tiles');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const count = db.transaction('tiles').objectStore('tiles').count();
        count.onsuccess = () => resolve(count.result);
        count.onerror = () => reject(count.error);
        db.close();
      };
    });
  });
}

test('revalide les détails en cache et ferme la carte privée après révocation', async ({ page }) => {
  const api = await mockWorld(page);
  await openWorld(page);
  const wide = page.getByText('2 objet(s) chargé(s) dans cette zone', { exact: true });
  const zoom = page.getByRole('button', { name: 'Voir ce niveau de détail' });
  await expect(wide).toBeVisible();
  await page.getByText('Détail et tuiles', { exact: true }).click();
  await zoom.click();
  await expect(page.getByText('1 objet(s) chargé(s) dans cette zone', { exact: true })).toBeVisible();
  expect(api.tiles).toBe(2);

  await page.getByRole('button', { name: 'Recentrer', exact: true }).click();
  await expect(wide).toBeVisible();
  expect(api.tiles).toBe(2);
  expect(api.summaries).toBe(2);

  api.revoked = true;
  await zoom.click();
  await expect(page.getByText('Accès au monde indisponible.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Monde de démonstration' })).toBeVisible();
  expect(api.tiles).toBe(2);
  expect(api.summaries).toBe(3);
  await expect.poll(() => countTiles(page)).toBe(0);
});

test('réutilise une région après rechargement, vérifie les droits et purge à la déconnexion', async ({ page }) => {
  const api = await mockWorld(page);
  const wide = page.getByText('2 objet(s) chargé(s) dans cette zone', { exact: true });
  await openWorld(page);
  await expect(wide).toBeVisible();
  await expect.poll(() => countTiles(page)).toBe(1);
  expect(api.tiles).toBe(1);
  await openWorld(page);
  await expect(wide).toBeVisible();
  expect(api.tiles).toBe(1);
  expect(api.summaries).toBe(3);
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Se déconnecter', exact: true }).click();
  await expect.poll(() => countTiles(page)).toBe(0);
});

test('garde le cache mémoire si le navigateur interdit IndexedDB', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', {
      get() { throw new DOMException('Stockage interdit', 'SecurityError'); },
    });
  });
  const api = await mockWorld(page);
  await openWorld(page);
  const wide = page.getByText('2 objet(s) chargé(s) dans cette zone', { exact: true });
  await expect(wide).toBeVisible();
  await page.getByText('Détail et tuiles', { exact: true }).click();
  await page.getByRole('button', { name: 'Voir ce niveau de détail' }).click();
  await expect(page.getByText('1 objet(s) chargé(s) dans cette zone', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Recentrer', exact: true }).click();
  await expect(wide).toBeVisible();
  expect(api.tiles).toBe(2);
  expect(api.summaries).toBe(2);
});

test('remplace les régions invalides ou expirées et limite le nombre de régions persistées', async ({ page }) => {
  const api = await mockWorld(page);
  const wide = page.getByText('2 objet(s) chargé(s) dans cette zone', { exact: true });
  await openWorld(page);
  await expect(wide).toBeVisible();
  await expect.poll(() => countTiles(page)).toBe(1);

  // Simuler des données locales endommagées et une base dépassant la limite.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('alarmap-private-tiles');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('tiles', 'readwrite');
      const store = tx.objectStore('tiles');
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const first = cursor.result!;
        first.update({ ...first.value, payload: '{' });
        for (let i = 0; i < 35; i++) {
          store.put({ payload: '{}', expires: Date.now() + 60_000 }, 'ancienne-' + i);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  }));
  await openWorld(page);
  await expect(wide).toBeVisible();
  expect(api.tiles).toBe(2);
  await expect.poll(() => countTiles(page)).toBe(32);

  // Avancer l’horloge de la nouvelle page au-delà des cinq minutes du cache.
  await page.addInitScript(() => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + 6 * 60_000;
  });
  await openWorld(page);
  await expect(wide).toBeVisible();
  expect(api.tiles).toBe(3);
  await expect.poll(() => countTiles(page)).toBe(1);
});

test('refuse la région persistée si les droits changent après la réouverture du monde', async ({ page }) => {
  const api = await mockWorld(page);
  await openWorld(page);
  const wide = page.getByText('2 objet(s) chargé(s) dans cette zone', { exact: true });
  await expect(wide).toBeVisible();
  await expect.poll(() => countTiles(page)).toBe(1);

  let summaries = 0;
  let deny!: () => void;
  const decision = new Promise<void>(resolve => { deny = resolve; });
  await page.route(/\/worlds\/[^/]+\?summary=1$/, async route => {
    if (++summaries === 1) return route.fallback();
    await decision;
    await route.fulfill({ status: 403, json: { message: 'Accès révoqué.' } });
  });
  try {
    await openWorld(page);
    await expect.poll(() => summaries).toBe(2);
    await expect(wide).toHaveCount(0);
    await expect(page.getByText('Chargement des détails…', { exact: true })).toBeVisible();
  } finally {
    deny();
  }
  await expect(page.getByText('Accès au monde indisponible.', { exact: true })).toBeVisible();
  await expect(wide).toHaveCount(0);
  expect(api.tiles).toBe(1);
  await expect.poll(() => countTiles(page)).toBe(0);
});

test('pagine la carte, permet de réessayer et ne mélange pas deux révisions', async ({ page }) => {
  const world = createDemoWorld();
  await mockWorld(page);
  const calls: (string | null)[] = [];
  await page.route('**/worlds/*/tiles?*', async route => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    calls.push(cursor);
    if (calls.length === 2) return route.fulfill({ status: 503, json: {} });
    await route.fulfill({ json: {
      revision: world.revision + (cursor === 'fin' ? 1 : 0),
      objects: cursor ? world.objects : world.objects.slice(0, 1),
      nextCursor: cursor ? (cursor === 'suite' ? 'fin' : null) : 'suite',
      total: 3, reduced: false,
    } });
  });
  await openWorld(page);
  const more = page.getByRole('button', { name: 'Charger plus d’objets' });
  await expect(page.getByText('1 objet(s) chargé(s) · détails supplémentaires disponibles')).toBeVisible();
  await more.click();
  await expect(page.getByText(/Détails indisponibles/)).toBeVisible();
  await more.click();
  await expect(page.getByText('2 objet(s) chargé(s) · détails supplémentaires disponibles')).toBeVisible();
  await more.click();
  await expect(page.getByText(/Le monde a changé/)).toBeVisible();
  await expect(more).toHaveCount(0);
  expect(calls).toEqual([null, 'suite', 'suite', 'fin']);
});
