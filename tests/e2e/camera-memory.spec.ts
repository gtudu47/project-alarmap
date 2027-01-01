import { expect, test } from '@playwright/test';

test('la carte et le globe retrouvent indépendamment leur centre et leur zoom', async ({ page }) => {
  test.setTimeout(90000);
  await page.goto('/');
  const canvas = page.getByTestId('map-host').locator('canvas');
  const slider = page.getByRole('slider', { name: 'Niveau de zoom' });
  const selected = page.getByRole('region', { name: 'Lieu sélectionné' });
  const close = page.getByRole('button', { name: 'Fermer la fiche' });
  const zoom = async () => Number(await slider.inputValue());
  const switchTo = async (name: string) => {
    const button = page.getByRole('button', { name, exact: true });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true', { timeout: 30000 });
    await expect(slider).toBeEnabled();
    await expect(canvas).toBeVisible();
  };
  const zoomIn = async () => {
    const before = await zoom();
    await slider.press('ArrowUp');
    await expect.poll(zoom).toBeGreaterThan(before);
    return zoom();
  };
  const centre = async () => {
    const box = (await canvas.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };

  await expect(slider).toBeEnabled();
  await expect(canvas).toBeVisible();
  const planeZoom = await zoomIn();
  const start = await centre();
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 70, start.y + 35, { steps: 5 });
  await page.mouse.up();

  await switchTo('Globe 3D');
  // Le premier passage doit ouvrir le globe dans sa position initiale.
  const initialGlobeZoom = await zoom();
  await page.getByRole('button', { name: 'Recentrer', exact: true }).click();
  await expect.poll(zoom).toBeCloseTo(initialGlobeZoom, 1);
  await zoomIn();

  await switchTo('Carte plane');
  await expect.poll(zoom).toBeCloseTo(planeZoom, 1);
  const plane = await centre();
  await page.mouse.click(plane.x + 70, plane.y + 35);
  await expect(selected).toContainText('Origine');
  await close.click();

  // Localiser remplace le cadrage des deux vues. Vérifier le plan avant cette action.
  await switchTo('Globe 3D');
  await page.getByRole('link', { name: 'Atlas', exact: true }).click();
  await page.getByRole('button', { name: 'Localiser Origine', exact: true }).click();
  await expect(selected).toContainText('Origine');
  await close.click();
  const globeZoom = await zoomIn();

  await switchTo('Carte plane');
  await zoomIn();
  await switchTo('Globe 3D');
  await expect.poll(zoom).toBeCloseTo(globeZoom, 1);
  const globe = await centre();
  await page.mouse.click(globe.x, globe.y);
  await expect(selected).toContainText('Origine');
});
