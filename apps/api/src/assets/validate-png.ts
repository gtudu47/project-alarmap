import { BadRequestException } from '@nestjs/common';
import { MAX_ASSET_BYTES } from '../infrastructure/storage.js';

const MAX_SIZE = MAX_ASSET_BYTES;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let value = n;
  for (let i = 0; i < 8; i++) value = (value & 1) ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
/** Contrôle la structure, les dimensions et les sommes de contrôle des blocs PNG. */
export function validatePng(encoded: string): { data: Buffer; width: number; height: number } {
  if (!encoded || encoded.length > Math.ceil(MAX_SIZE / 3) * 4 || encoded.length % 4 !== 0) throw new BadRequestException('Image limitée à 4 Mio.');
  const data = Buffer.from(encoded, 'base64');
  if (data.length > MAX_SIZE || data.toString('base64') !== encoded || data.length < 57 || !data.subarray(0, 8).equals(pngSignature)) throw new BadRequestException('Fichier PNG invalide.');
  let offset = 8; let width = 0; let height = 0; let imageData = false; let ended = false; let chunks = 0;
  while (offset + 12 <= data.length && chunks++ < 10000) {
    const length = data.readUInt32BE(offset); const end = offset + 12 + length;
    if (end > data.length) break;
    const type = data.toString('ascii', offset + 4, offset + 8);
    if (chunks === 1) {
      if (type !== 'IHDR' || length !== 13) break;
      width = data.readUInt32BE(offset + 8); height = data.readUInt32BE(offset + 12);
      if (!width || !height || width > 8192 || height > 8192 || width * height > 25_000_000) throw new BadRequestException('Dimensions PNG limitées à 8 192 pixels et 25 millions de pixels.');
    } else if (type === 'IHDR') break;
    let crc = 0xffffffff;
    for (let i = offset + 4; i < offset + 8 + length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ data[i]!) & 255]!;
    if (((crc ^ 0xffffffff) >>> 0) !== data.readUInt32BE(offset + 8 + length)) break;
    if (type === 'IDAT') imageData = true;
    if (type === 'IEND') { ended = length === 0 && imageData && end === data.length; break; }
    offset = end;
  }
  if (!ended) throw new BadRequestException('Fichier PNG invalide ou incomplet.');
  return { data, width, height };
}
