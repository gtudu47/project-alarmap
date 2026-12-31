import { expect, it } from 'vitest';
import { pageLayout, type PrintOptions } from './print-png';

const options: PrintOptions = { size: 'portrait', cssWidth: 800, scale: 100000, globe: false, title: 'Carte', legend: true };

it('conserve les proportions et la distance imprimée indépendamment de la densité de l’écran', () => {
  const layout = pageLayout(1600, 800, options);
  expect(layout).toEqual(pageLayout(800, 400, options));
  expect(layout.drawnWidth).toBeCloseTo(layout.drawnHeight * 2);
  expect(layout.drawnWidth * layout.metresPerPixel).toBeCloseTo(800 / 96 * 0.0254 * options.scale);
  expect(layout.scale).toBeCloseTo(options.scale * (800 / 96) / (layout.drawnWidth / 150));
});

it('réserve la légende sans recadrer une carte verticale en paysage', () => {
  const layout = pageLayout(600, 800, { ...options, size: 'landscape' });
  expect(layout.pageWidth).toBe(1754);
  expect(layout.drawnHeight + layout.footer + 2 * layout.padding).toBeCloseTo(1240);
});
