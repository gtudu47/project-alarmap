import type { GridOptions, GridStats, GridView } from './cartography/grid.js';
import type { Coordinate, World } from '@alarmap/map-model';

export type ViewMode = 'plane' | 'globe';
/** Échelle nominale au centre, zoom de 0 à 100. Le plan peut être décentré hors carte. */
export interface CameraState {
  mode: ViewMode;
  center: Coordinate;
  zoom: number;
  scale: number;
  /** Distance au centre de la sphère, exprimée en rayons. */
  orbitDistance?: number;
}

export interface MapEvents {
  camera: CameraState;
  view: ViewMode;
  select: string | null;
  coordinate: Coordinate;
  layer: { id: string; visible: boolean };
  world: { id: string; revision: number };
}

export interface RendererAdapter {
  restoreCamera?(state: CameraState): void;
  onCamera?(listener: (camera: CameraState) => void): void;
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
