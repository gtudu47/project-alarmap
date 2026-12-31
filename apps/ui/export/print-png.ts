export type PageSize = 'screen' | 'portrait' | 'landscape';
export interface PrintOptions {
  size: PageSize;
  legend: boolean;
  scale: number;
  cssWidth: number;
  title: string;
  globe: boolean;
}

/** L’échelle de l’écran est calculée à 96 px/pouce. Un PNG A4 est dimensionné à 150 px/pouce. */
export function pageLayout(width: number, height: number, options: PrintOptions) {
  const page = options.size !== 'screen';
  const pageWidth = page ? (options.size === 'portrait' ? 1240 : 1754) : width;
  const pageHeight = page ? (options.size === 'portrait' ? 1754 : 1240) : height;
  const padding = page ? 48 : 0;
  const footer = options.legend ? 110 : 0;
  const factor = Math.min((pageWidth - padding * 2) / width, (pageHeight - padding * 2 - footer) / height);
  if (!(factor > 0) || pageWidth < 260) throw new Error('Surface d’impression trop petite.');
  const drawnWidth = width * factor;
  const drawnHeight = height * factor;
  const metresPerPixel = options.cssWidth / drawnWidth * options.scale * 0.0254 / 96;
  const scale = metresPerPixel * (page ? 150 : 96) / 0.0254;
  return { pageWidth, pageHeight, drawnWidth, drawnHeight, footer, padding, scale, metresPerPixel };
}

export async function printPng(blob: Blob, options: PrintOptions): Promise<Blob> {
  if (options.size === 'screen' && !options.legend) return blob;
  const image = await createImageBitmap(blob);
  try {
    const { pageWidth, pageHeight, drawnWidth, drawnHeight, padding, footer, scale, metresPerPixel } =
      pageLayout(image.width, image.height, options);
    const page = document.createElement('canvas');
    page.width = pageWidth;
    page.height = pageHeight;
    const context = page.getContext('2d');
    if (!context) throw new Error('Impression indisponible.');
    context.fillStyle = 'white';
    context.fillRect(0, 0, page.width, page.height);
    context.drawImage(image, (pageWidth - drawnWidth) / 2, (pageHeight - footer - drawnHeight) / 2, drawnWidth, drawnHeight);
    if (options.legend) {
      if (!(scale > 0 && Number.isFinite(scale))) throw new Error('Échelle indisponible.');
      const x = padding + 14;
      const y = page.height - padding - footer;
      const length = Math.min(280, pageWidth / 3);
      const metres = length * metresPerPixel;
      const distance = (metres >= 1000 ? metres / 1000 : metres).toLocaleString('fr-FR', { maximumSignificantDigits: 3 });
      context.fillStyle = '#172d35';
      context.font = 'bold 22px sans-serif';
      context.fillText(options.title, x, y + 24, page.width - 2 * x);
      context.font = '18px sans-serif';
      const ratio = scale.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
      context.fillText('≈ 1:' + ratio + (options.globe ? ' au centre du globe' : ' nord-sud'), x, y + 53, pageWidth - 2 * x);
      context.fillRect(x, y + 74, length, 3);
      for (const end of [x, x + length]) context.fillRect(end, y + 68, 3, 15);
      context.fillText(distance + (metres >= 1000 ? ' km' : ' m'), x + length + 12, y + 82, pageWidth - length - 2 * x - 12);
    }
    return await new Promise<Blob>((resolve, reject) => page.toBlob(result => result ? resolve(result) : reject(new Error('Échec PNG.')), 'image/png'));
  } finally { image.close(); }
}
