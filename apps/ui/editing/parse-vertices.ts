import type { Coordinate } from '@alarmap/map-model';

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/** Le modèle valide ensuite les bornes géographiques et la géométrie complète. */
export function parseVertices(text: string, shape: 'line' | 'ring'): Coordinate[] | null {
  const points: Coordinate[] = [];
  for (const row of text.trim().split(/\r?\n/)) {
    const pair = row.split(',').map(value => value.trim());
    if (pair.length !== 2 || !pair.every(value => decimal.test(value))) return null;
    points.push([Number(pair[0]), Number(pair[1])]);
  }

  // La sauvegarde ferme chaque anneau. Ne pas compter deux fois le premier sommet.
  if (shape === 'ring' && points.length > 3) {
    const first = points[0]!;
    const last = points.at(-1)!;
    if (first[0] === last[0] && first[1] === last[1]) points.pop();
  }
  return points.length <= 2000 ? points : null;
}

export function holeBlocks(text: string): string[] {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\r?\n\s*\r?\n/) : [];
}
