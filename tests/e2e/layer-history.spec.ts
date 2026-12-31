import { expect, test } from '@playwright/test';
import { createDemoWorld, type MapLayer } from '../../packages/map-model/src/index';

test('annuler et rétablir les actions de calques, y compris après un refus', async ({ page }) => {
  const world = createDemoWorld();
  const user = { id: '00000000-0000-4000-8000-000000000050', email: 'alice@example.test', displayName: 'Alice', isAdmin: false };
  const id = '00000000-0000-4000-8000-000000000099';
  const original = world.layers[0]!.id;
  let removed: MapLayer | undefined;
  let fail = true;
  await page.route('**/api/v1/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    let json: unknown = { initialized: true, status: 'ok' };
    if (path.endsWith('/auth/refresh')) json = { user, accessToken: 'test' };
    else if (path.endsWith('/worlds')) json = [{ ...world, role: 'owner' }];
    else if (path.endsWith('/tiles')) json = { revision: world.revision, objects: world.objects, total: world.objects.length, reduced: false };
    else if (path.endsWith('/' + world.id)) json = { world, role: 'owner', objectsComplete: false };
    else if (path.includes('/layers')) {
      const input = req.postDataJSON();
      expect(input.revision).toBe(world.revision);
      if (path.endsWith('/layers')) {
        expect(req.method()).toBe('POST');
        world.layers.push({ id, name: input.name, visible: true, locked: false, opacity: 1, order: 1 });
      } else if (path.endsWith('/layers/order')) {
        expect(req.method()).toBe('PUT');
        world.layers = input.layerIds.map((key: string, order: number) => ({ ...world.layers.find(item => item.id === key)!, order }));
      } else {
        expect(path.endsWith('/layers/' + id)).toBe(true);
        if (req.method() === 'DELETE') {
          if (fail) {
            fail = false;
            return route.fulfill({ status: 409, json: { message: 'Suppression refusée.' } });
          }
          removed = world.layers.pop();
          expect(removed?.id).toBe(id);
        } else if (req.method() === 'PUT') {
          expect(input).toEqual({ revision: world.revision });
          world.layers.push(removed!);
        } else {
          expect(req.method()).toBe('PATCH');
          Object.assign(world.layers[1]!, { name: input.name, opacity: input.opacity, locked: input.locked });
        }
      }
      world.revision++;
      json = { world, role: 'owner', objectsComplete: true };
    }
    await route.fulfill({ json });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Monde de démonstration/ }).click();
  const undo = page.getByRole('button', { name: 'Annuler l’action' });
  const redo = page.getByRole('button', { name: 'Rétablir l’action' });
  const rows = page.locator('.layer-row');
  await page.getByLabel('Nouveau calque').fill('Relief');
  await page.getByRole('button', { name: 'Créer le calque' }).click();
  await expect(rows).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(page.getByText('Suppression refusée.')).toBeVisible();
  await undo.click();
  await expect(rows).toHaveCount(1);
  await redo.click();
  await expect(rows.last()).toContainText('Relief');
  const panel = page.locator('.layer-settings').last();
  await panel.locator('summary').click();
  await panel.getByLabel('Nom du calque').fill('Montagnes');
  await panel.getByLabel('Opacité (%)').fill('40');
  await panel.getByRole('button', { name: 'Enregistrer le calque' }).click();
  await expect(rows.last()).toContainText('Montagnes');
  await undo.click();
  await expect(rows.last()).toContainText('Relief');
  await expect(panel.getByLabel('Opacité (%)')).toHaveValue('100');
  await redo.click();
  await expect(rows.last()).toContainText('Montagnes');
  await page.getByRole('button', { name: 'Monter Montagnes' }).click();
  await expect(rows.first()).toContainText('Montagnes');
  await undo.click();
  await expect(rows.last()).toContainText('Montagnes');
  expect(world.layers[0]!.id).toBe(original);
  await panel.getByRole('button', { name: 'Supprimer ce calque vide' }).click();
  await panel.getByRole('button', { name: 'Confirmer' }).click();
  await expect(rows).toHaveCount(1);
  await undo.click();
  await expect(rows.last()).toContainText('Montagnes');
  expect(world.layers[1]!.id).toBe(id);
  await redo.click();
  await expect(rows).toHaveCount(1);
  expect(world.revision).toBe(11);
});
