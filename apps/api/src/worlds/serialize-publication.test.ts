import { PayloadTooLargeException } from '@nestjs/common';
import { expect, test } from 'vitest';
import { serializePublication } from './serialize-publication.js';

test('publication à la limite de 16 Mio et dépassement UTF-8 à longueur de texte identique', () => {
  const length = 16 * 1024 * 1024 - Buffer.byteLength(JSON.stringify({ data: '' }));
  const data = 'a'.repeat(length - 1);
  expect(Buffer.byteLength(serializePublication({ data: data + 'a' }))).toBe(16 * 1024 * 1024);
  expect(() => serializePublication({ data: data + 'é' })).toThrow(PayloadTooLargeException);
});
