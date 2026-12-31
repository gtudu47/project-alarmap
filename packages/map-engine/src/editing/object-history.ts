import type { MapLayer, MapObject } from '@alarmap/map-model';

export interface PointChange {
  before: MapObject | null;
  after: MapObject | null;
}

export interface LayerMove {
  type: 'move-layer';
  objectId: string;
  beforeLayerId: string;
  afterLayerId: string;
}

type LayerSettings = Pick<MapLayer, 'name' | 'opacity' | 'locked'>;
export type LayerChange =
  | { type: 'layer-presence'; id: string; created: boolean }
  | { type: 'layer-order'; before: string[]; after: string[] }
  | { type: 'layer-settings'; id: string; before: LayerSettings; after: LayerSettings };

export type HistoryChange = PointChange | LayerMove | LayerChange;

/** Historique local ; avancer le curseur uniquement après la sauvegarde serveur. */
export class PointHistory {
  private entries: HistoryChange[] = [];
  private cursor = 0;

  get canUndo(): boolean {
    return this.cursor > 0;
  }

  get canRedo(): boolean {
    return this.cursor < this.entries.length;
  }

  record(change: HistoryChange): void {
    // Une nouvelle action efface les actions qui auraient pu être rétablies.
    this.entries = this.entries.slice(0, this.cursor);
    this.entries.push(structuredClone(change));
    if (this.entries.length > 50) this.entries.shift();
    this.cursor = this.entries.length;
  }

  peek(direction: 'undo' | 'redo'): HistoryChange | undefined {
    const entry = this.entries[direction === 'undo' ? this.cursor - 1 : this.cursor];
    return entry ? structuredClone(entry) : undefined;
  }

  accept(direction: 'undo' | 'redo'): void {
    if (direction === 'undo' && this.canUndo) this.cursor--;
    if (direction === 'redo' && this.canRedo) this.cursor++;
  }

  clear(): void {
    this.entries = [];
    this.cursor = 0;
  }
}
