import { chromium } from '@playwright/test';
import { cpus } from 'node:os';
import { createDemoWorld, worldSchema } from '../../packages/map-model/src/index.ts';

const world = createDemoWorld();
world.status = 'unlisted';
world.name = 'Atlas témoin';
world.objects = Array.from({ length: 1000 }, (_, i) => {
  const x = -178 + (i % 40) * 9;
  const y = -87 + Math.floor(i / 40) * 7;
  return {
    id: '00000000-0000-4000-8000-' + String(1000 + i).padStart(12, '0'),
    layerId: world.layers[0].id, kind: 'territory', name: 'Zone ' + i,
    geometry: { type: 'Polygon', coordinates: [[[x,y],[x+5,y],[x+5,y+4],[x,y+4],[x,y]]] },
    style: { color: i % 2 ? '#ee7733' : '#4466cc', opacity: 1 }, properties: {},
  };
});
worldSchema.parse(world);

// Mesures séparées par contexte pour exclure les canevas de détection et la vue précédente.
function instrument() {
  const contexts = new WeakMap();
  window.renderStats = contexts;
  for (const prototype of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
    for (const method of ['createTexture', 'deleteTexture', 'createBuffer', 'deleteBuffer',
      'bindBuffer', 'bufferData', 'drawArrays', 'drawElements', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const original = prototype[method];
      if (!original) continue;
      prototype[method] = function (...args) {
        const result = original.apply(this, args);
        let stats = contexts.get(this.canvas);
        if (!stats) {
          stats = { gl: this, draws: 0, textures: new WeakSet(), textureCount: 0, sizes: new Map(), bindings: new Map() };
          contexts.set(this.canvas, stats);
        }
        const [target, data, , offset = 0, length] = args;
        if (method.startsWith('draw')) stats.draws++;
        if (method === 'createTexture' && result) { stats.textures.add(result); stats.textureCount++; }
        if (method === 'deleteTexture' && stats.textures.delete(target)) stats.textureCount--;
        if (method === 'createBuffer' && result) stats.sizes.set(result, 0);
        if (method === 'deleteBuffer') stats.sizes.delete(target);
        if (method === 'bindBuffer') stats.bindings.set(target, data);
        if (method === 'bufferData' && stats.sizes.has(stats.bindings.get(target))) {
          const stride = data?.BYTES_PER_ELEMENT ?? 1;
          const bytes = typeof data === 'number' ? data : length ? length * stride : data.byteLength - offset * stride;
          stats.sizes.set(stats.bindings.get(target), bytes);
        }
        return result;
      };
    }
  }
}

async function sample(canvas) {
  const stats = window.renderStats.get(canvas);
  const slider = document.querySelector('input.zoom-slider');
  if (!stats || !slider || slider.disabled) throw new Error('Vue indisponible');
  const start = slider.valueAsNumber;
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  // Un cycle de chauffe puis deux cycles mesurés. Un pas par rafraîchissement.
  const timings = [];
  let drawn = 0;
  let previous = await frame();
  for (let i = 1; i <= 90; i++) {
    const before = stats.draws;
    slider.valueAsNumber = start + 2 * (1 - Math.cos(i * Math.PI / 15));
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    const now = await frame();
    if (i > 30) {
      timings.push(now - previous);
      if (stats.draws > before) drawn++;
    }
    previous = now;
  }
  if (!drawn || stats.gl.isContextLost()) throw new Error('Rendu WebGL absent ou perdu');
  const gl = stats.gl;
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const bufferBytes = [...stats.sizes.values()].reduce((a,b) => a+b, 0);
  const rgbaBytes = 4 * gl.drawingBufferWidth * gl.drawingBufferHeight;
  const duration = timings.reduce((a,b) => a+b, 0);
  return {
    renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : 'indisponible',
    canvas: [gl.drawingBufferWidth, gl.drawingBufferHeight],
    drawn, fps: +(drawn * 1000 / duration).toFixed(2), p95Ms: +timings.sort((a,b) => a-b)[56].toFixed(2),
    buffers: stats.sizes.size, textures: stats.textureCount, bufferBytes, rgbaBytes,
    partialMiB: +((bufferBytes + rgbaBytes) / 1048576).toFixed(2),
  };
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(instrument);
  await page.route('**/api/v1/public/worlds/' + world.slug, route => route.fulfill({ json: world }));
  await page.goto((process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8080') + '/viewer/?world=' + world.slug);
  await page.getByRole('heading', { name: world.name }).waitFor();
  console.log(JSON.stringify({ chromium: browser.version(), cpu: cpus()[0]?.model, objects: world.objects.length }));
  for (const view of ['Carte plane', 'Globe 3D']) {
    const button = page.getByRole('button', { name: view, exact: true });
    if (view === 'Globe 3D') await button.click();
    await page.locator('button[aria-pressed="true"]:enabled').filter({ hasText: view }).waitFor();
    const canvas = page.getByTestId('map-host').locator('canvas');
    const result = await canvas.evaluate(sample);
    if (errors.length) throw new Error(errors.join('\n'));
    console.log(JSON.stringify({ view, ...result }));
  }
} finally {
  await browser.close();
}
