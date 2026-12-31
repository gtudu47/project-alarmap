import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('exporter une carte A4 paysage avec sa légende', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Impression PNG', { exact: true }).click();
  await page.getByLabel('Format du PNG').selectOption('landscape');
  await page.getByLabel('Inclure la légende').check();
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter PNG' }).click();
  const bytes = await readFile((await (await event).path())!);
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1754, 1240]);
  const hasScale = await page.evaluate(async data => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(70, 1157, 240, 1).data;
    return pixels.every((value, index) => index % 4 === 3 || value < 100);
  }, bytes.toString('base64'));
  expect(hasScale).toBe(true);
});
