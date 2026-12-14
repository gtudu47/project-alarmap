import { expect, it } from 'vitest';
import { parseVertices } from './parse-vertices';

it('accepte les décimales signées, les exposants et les fins de ligne Windows', () => {
  expect(parseVertices(' -.5, +2\r\n1e-2, 0 ', 'line')).toEqual([[-0.5, 2], [0.01, 0]]);
});

it('refuse les coordonnées manquantes ou surnuméraires', () => {
  for (const text of ['', '1,', '1, 2, 3', '1, 2\n\n3, 4', 'NaN, 0']) {
    expect(parseVertices(text, 'ring')).toBeNull();
  }
});

it('seul un anneau peut omettre sa fermeture dans la limite de 2 000 sommets', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => (i / 100) + ', 1');
  const closed = [...rows, '0, 1'].join('\n');
  expect(parseVertices(closed, 'line')).toBeNull();
  expect(parseVertices(closed, 'ring')).toHaveLength(2000);
  expect(parseVertices('1,2\n1,3\n2,3\n1,2', 'line')).toHaveLength(4);
});
