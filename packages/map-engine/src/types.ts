import type { GridOptions, GridStats, GridView } from './cartography/grid.js';
import type { Coordinate, World } from '@alarmap/map-model';

export type ViewMode = 'plane' | 'globe';
export interface RendererAdapter {
  init(host: HTMLElement, onSelect: (id: string | null) => void, onCoordinate?: (coordinate: Coordinate) => boolean): Promise<void>;
  setWorld(world: World): void;
  setMarkerImages?(images: ReadonlyMap<string, HTMLCanvasElement>): void;
  setDraftLine?(points: Coordinate[]): void;
  setEditableVertices?(points: Coordinate[] | null, onChange: (points: Coordinate[]) => void): void;
  setZoom(level: number): void;
  onZoom(listener: (level: number) => void): void;
  setGrid?(options: GridOptions, onChange: (stats: GridStats, view: GridView, regions?: GridView[]) => void): void;
  zoomToGrid?(): void;
  onScale?(listener: (denominator: number) => void): void;
  setScale?(denominator: number): void;
  exportPng(): Promise<Blob>;
  focus(coordinate: Coordinate): void;
  reset(): void;
  destroy(): void;
}
