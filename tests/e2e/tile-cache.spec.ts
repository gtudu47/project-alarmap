import { expect, test } from '@playwright/test';
import { createDemoWorld } from '../../packages/map-model/src/index';

test('revalide les détails en cache et ferme la carte privée après révocation', async ({ page }) => {
  const world = { ...createDemoWorld(), name: 'Monde partagé', id: '00000000-0000-4000-8000-000000000051' };
  const user = { id: '00000000-0000-4000-8000-000000000050', email: 'alice@example.test', displayName: 'Alice', isAdmin: false };
  let revoked = false;
  let summaries = 0;
  let tiles = 0;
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
        summaries++;
        json = { world: { ...world, objects: [] }, role: 'viewer', objectsComplete: false, objectCount: 2 };
      } else {
        tiles++;
        const objects = url.searchParams.get('detailKm') === '1' ? [world.objects[0]] : world.objects;
        json = { revision: world.revision, objects, total: objects.length, reduced: false };
      }
      if (revoked) return route.fulfill({ status: 404, json: { message: 'Monde introuvable.' } });
    }
    await route.fulfill({ json });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Monde partagé/ }).click();
  const wide = page.getByText('2 objet(s) chargé(s) dans cette zone', { exact: true });
  const zoom = page.getByRole('button', { name: 'Voir ce niveau de détail' });
  await expect(wide).toBeVisible();
  await page.getByText('Détail et tuiles', { exact: true }).click();
  await zoom.click();
  await expect(page.getByText('1 objet(s) chargé(s) dans cette zone', { exact: true })).toBeVisible();
  expect(tiles).toBe(2);

  await page.getByRole('button', { name: 'Recentrer', exact: true }).click();
  await expect(wide).toBeVisible();
  expect(tiles).toBe(2);
  expect(summaries).toBe(2);

  revoked = true;
  await zoom.click();
  await expect(page.getByText('Accès au monde indisponible.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Monde de démonstration' })).toBeVisible();
  expect(tiles).toBe(2);
  expect(summaries).toBe(3);
});
