import { describe, expect, it } from 'vitest';
import { createDemoWorld } from '@alarmap/map-model';
import { PointHistory } from './object-history';

describe('historique local des lieux', () => {
  it('ne déplace le curseur qu’après succès et isole les instantanés', () => {
    const history = new PointHistory(); const point = createDemoWorld().objects[0]!;
    history.record({ before: null, after: point }); point.name = 'Changé ensuite';
    expect(history.peek('undo')).toMatchObject({ after: { name: 'Origine' } });
    expect(history.canRedo).toBe(false);
    history.accept('undo'); expect(history.canUndo).toBe(false);
    expect(history.peek('redo')).toMatchObject({ after: { id: point.id } });
    history.accept('redo'); expect(history.canUndo).toBe(true);
  });
  it('mémorise un déplacement sans stocker de géométrie et conserve la pile en cas d’échec', () => {
    const history = new PointHistory();
    const change = { type: 'move-layer' as const, objectId: 'objet', beforeLayerId: 'ancien', afterLayerId: 'nouveau' };
    history.record(change);
    expect(history.peek('undo')).toEqual(change);
    expect(history.canUndo).toBe(true); expect(history.canRedo).toBe(false);
    // Tant que la sauvegarde échoue, le curseur n'est pas avancé.
    expect(history.peek('undo')).toEqual(change);
    history.accept('undo');
    expect(history.canUndo).toBe(false); expect(history.peek('redo')).toEqual(change);
    history.accept('redo');
    expect(history.peek('undo')).toEqual(change);
  });
  it('une nouvelle action abandonne le rétablissement et borne la mémoire', () => {
    const history = new PointHistory(); const point = createDemoWorld().objects[0]!;
    for (let index = 0; index < 60; index++) history.record({ before: null, after: { ...point, name: String(index) } });
    for (let index = 0; index < 50; index++) history.accept('undo');
    expect(history.canUndo).toBe(false); expect(history.peek('redo')).toMatchObject({ after: { name: '10' } });
    history.record({ before: null, after: point }); expect(history.canRedo).toBe(false);
    history.clear(); expect(history.canUndo).toBe(false); expect(history.canRedo).toBe(false);
  });
});

it('conserve les ordres des calques au milieu des actions sur les objets', () => {
  const history = new PointHistory();
  const layerIds = ['a', 'b'];
  history.record({ type: 'layer-presence', id: 'b', created: true });
  history.record({ type: 'layer-order', before: layerIds, after: [...layerIds].reverse() });
  layerIds.pop();
  history.record({ before: null, after: createDemoWorld().objects[0]! });
  history.accept('undo');
  expect(history.peek('undo')).toMatchObject({ type: 'layer-order', before: ['a','b'], after: ['b','a'] });
  history.accept('undo');
  expect(history.peek('undo')).toEqual({ type: 'layer-presence', id: 'b', created: true });
});
