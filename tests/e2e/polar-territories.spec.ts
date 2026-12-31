import { expect, test } from '@playwright/test';
import { createDemoWorld } from '../../packages/map-model/src/index';

test('territoires publiés de part et d’autre de l’antiméridien et autour des pôles', async ({ page }) => {
  test.setTimeout(90000);
  const world = createDemoWorld();
  world.status = 'unlisted';
  world.name = 'Atlas des pôles';
  const base = { layerId: world.layers[0]!.id, kind: 'territory', style: { color: '#dd4422', opacity: 1 }, properties: {} };
  world.objects = [
    { ...base, id: '00000000-0000-4000-8000-000000000091', name: 'Détroit',
      geometry: { type: 'Polygon', coordinates: [[[145,-15],[-145,-15],[-145,15],[145,15],[145,-15]],
        [[172,-7],[-172,-7],[-172,7],[172,7],[172,-7]]] } },
    { ...base, id: '00000000-0000-4000-8000-000000000092', name: 'Calotte nord',
      geometry: { type: 'Polygon', coordinates: [[[-135,25],[-45,25],[45,25],[135,25],[-135,25]]] } },
    { ...base, id: '00000000-0000-4000-8000-000000000093', name: 'Calotte sud',
      geometry: { type: 'Polygon', coordinates: [[[-135,-55],[135,-55],[45,-55],[-45,-55],[-135,-55]]] } },
  ];
  await page.route('**/api/v1/public/worlds/' + world.slug, route => route.fulfill({ json: world }));
  await page.goto('/viewer/?world=' + world.slug);
  await expect(page.getByRole('heading', { name: world.name })).toBeVisible();
  const canvas = page.getByTestId('map-host').locator('canvas');
  const card = page.getByRole('region', { name: 'Territoire sélectionné' });
  await expect(canvas).toBeVisible();

  // Le plan initial réserve 400 × 220 degrés, marges comprises.
  const clickMap = async (lon: number, lat: number) => {
    const { width, height } = (await canvas.boundingBox())!;
    const scale = Math.min(width / 400, height / 220);
    await canvas.click({ position: { x: width / 2 + lon * scale, y: height / 2 - lat * scale } });
  };
  // Vérifier le remplissage réel, indépendamment du calcul de sélection.
  const sampleMap = async () => {
    const png = await canvas.screenshot();
    return page.evaluate(async data => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const { width, height } = image;
      const buffer = document.createElement('canvas');
      buffer.width = width;
      buffer.height = height;
      const context = buffer.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const scale = Math.min(width / 400, height / 220);
      const filled = (lon: number, lat: number) => {
        const [r, g] = context.getImageData(width / 2 + lon * scale, height / 2 - lat * scale, 1, 1).data;
        return r! > g! + 70;
      };
      return [filled(165, 0), filled(-165, 0), filled(0, 65), filled(0, -70),
        filled(176, 0), filled(-176, 0), filled(0, 0), filled(188, 10)];
    }, png.toString('base64'));
  };
  await expect.poll(sampleMap, {timeout: 15000}).toEqual([true, true, true, true, false, false, false, false]);
  for (const [lon, lat, name] of [[165,0,'Détroit'],[-165,0,'Détroit'],[0,65,'Calotte nord'],[0,-70,'Calotte sud']] as const) {
    await clickMap(lon, lat);
    await expect(card).toContainText(name);
    await card.getByRole('button', { name: 'Fermer la fiche' }).click();
    await expect(card).toHaveCount(0);
  }
  await clickMap(0, 0);
  await expect(card).toHaveCount(0);

  const globe = page.getByRole('button', { name: 'Globe 3D', exact: true });
  await globe.click();
  await expect(globe).toHaveAttribute('aria-pressed', 'true', { timeout: 30000 });
  const { width, height } = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: width / 2, y: height / 2 - Math.min(width, height) * 0.32 } });
  await expect(card).toContainText('Calotte nord');
});
