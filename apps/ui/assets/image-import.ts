const maxBytes = 4 * 1024 * 1024;

/** Conserver les PNG originaux et convertir localement les JPEG et WebP pour le stockage privé. */
export async function imageForUpload(file: File): Promise<Blob> {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const header = String.fromCharCode(...bytes);
  if (header.startsWith('\x89PNG\r\n\x1a\n')) return file;
  const jpeg = header.startsWith('\xff\xd8\xff');
  const webp = header.startsWith('RIFF') && header.slice(8) === 'WEBP';
  if (!jpeg && !webp) throw new Error('Choisissez une image PNG, JPEG ou WebP.');
  const image = new Image();
  const url = URL.createObjectURL(new Blob([file], { type: jpeg ? 'image/jpeg' : 'image/webp' }));
  try {
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    if (width > 8192 || height > 8192 || width * height > 25000000) {
      throw new Error('Dimensions limitées à 8 192 pixels et 25 millions de pixels.');
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Conversion indisponible.');
    context.drawImage(image, 0, 0);
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!png || png.size > maxBytes) throw new Error('Le PNG après conversion dépasse 4 Mio. Réduisez les dimensions.');
    return png;
  } finally { URL.revokeObjectURL(url); }
}
