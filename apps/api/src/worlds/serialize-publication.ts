import { PayloadTooLargeException } from '@nestjs/common';

const maxPublicationBytes = 16 * 1024 * 1024;

/** Mesure le JSON complet, images encodées comprises, avant écriture en base. */
export function serializePublication(snapshot: object): string {
  const json = JSON.stringify(snapshot);
  if (Buffer.byteLength(json, 'utf8') > maxPublicationBytes) {
    throw new PayloadTooLargeException('La publication dépasse 16 Mio. Sélectionnez moins de calques ou réduisez les images.');
  }
  return json;
}
