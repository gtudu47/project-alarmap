import * as THREE from 'three';
import type { Coordinate, MapObject, World } from '@alarmap/map-model';
import { sphericalPolygonVertices } from './globe-polygon.js';
import { normalizeLongitude, toSphere } from '../cartography/geography.js';

type Part = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  | THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial> | THREE.Sprite;

interface Entry {
  geometryKey: string;
  image?: HTMLCanvasElement;
  parts: Part[];
}

export class GlobeObjects extends THREE.Group {
  private entries = new Map<string, Entry>();
  private readonly textures = new Map<HTMLCanvasElement, THREE.CanvasTexture>();
  private readonly pointGeometry = new THREE.SphereGeometry(0.015, 12, 8);

  /** Les tuiles peuvent renvoyer les mêmes coordonnées dans un nouvel objet.
   * Conserver alors le maillage, même si le style ou le rang a changé. */
  sync(world: World, images: ReadonlyMap<string, HTMLCanvasElement>, onlyImages = false): void {
    const layers = [...world.layers].sort((a, b) => a.order - b.order);
    const grouped = new Map(layers.map(layer => [layer.id, [] as MapObject[]]));
    for (const object of world.objects) grouped.get(object.layerId)?.push(object);
    const next = new Map<string, Entry>();
    const usedImages = new Set<HTMLCanvasElement>();
    let order = 0;
    for (const layer of layers) {
      if (!layer.visible || layer.opacity === 0) continue;
      for (const object of grouped.get(layer.id)!) {
        const opacity = layer.opacity * object.style.opacity;
        if (opacity === 0) continue;
        const old = this.entries.get(object.id);
        const geometry = object.geometry;
        const asset = object.kind === 'image_marker' && object.properties['assetId'];
        const source = typeof asset === 'string' && geometry.type === 'Point' ? images.get(asset.toLowerCase()) : undefined;
        const image = source && source.width > 0 && source.height > 0 ? source : undefined;
        if (image) usedImages.add(image);
        // Une nouvelle image ne change ni les tracés, ni les territoires.
        const geometryKey = onlyImages && old ? old.geometryKey : geometry.type !== 'Point'
          ? JSON.stringify(geometry)
          : object.kind === 'label' ? 'label:' + object.style.color + object.name.slice(0, 80) : 'point';
        let entry = old;
        if (!entry || entry.geometryKey !== geometryKey || entry.image !== image) {
          if (entry) this.release(entry);
          entry = { geometryKey, image, parts: this.build(object, image) };
          for (const part of entry.parts) this.add(part);
        }
        next.set(object.id, entry);
        for (const part of entry.parts) {
          if (geometry.type === 'Point') part.position.set(...toSphere(geometry.coordinates, 1.008));
          if (!(part instanceof THREE.Sprite)) part.material.color.set(object.style.color);
          part.material.opacity = opacity;
          part.renderOrder = ++order;
          part.userData['id'] = object.id;
          part.userData['selectionOrder'] = order;
          part.userData['selectionKind'] = geometry.type === 'Point' || geometry.type === 'LineString' ? 'foreground' : 'area';
        }
      }
    }
    for (const [id, entry] of this.entries) if (!next.has(id)) this.release(entry);
    this.entries = next;
    for (const [image, texture] of this.textures) {
      if (usedImages.has(image)) continue;
      texture.dispose();
      this.textures.delete(image);
    }
    // Garder le même ordre de priorité pour les sélections à distance égale.
    this.children.sort((a, b) => a.renderOrder - b.renderOrder);
  }

  private build(object: MapObject, image?: HTMLCanvasElement): Part[] {
    const geometry = object.geometry;
    const color = object.style.color;
    if (geometry.type === 'Point') {
      if (image) {
        let texture = this.textures.get(image);
        if (!texture) {
          texture = new THREE.CanvasTexture(image);
          texture.colorSpace = THREE.SRGBColorSpace;
          this.textures.set(image, texture);
        }
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
        const scale = Math.min(40 / image.width, 40 / image.height);
        sprite.userData['pixelWidth'] = image.width * scale;
        sprite.userData['pixelHeight'] = image.height * scale;
        return [sprite];
      }
      if (object.kind === 'label') return [this.annotation(object.name.slice(0, 80), color)];
      const marker = new THREE.Mesh(this.pointGeometry, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      marker.userData['pointMarker'] = true;
      return [marker];
    }
    if (geometry.type === 'LineString') return [this.geographicLine(geometry.coordinates)];
    const parts: Part[] = [];
    for (const rings of geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) {
      const positions = sphericalPolygonVertices(rings);
      if (positions.length) {
        const surface = new THREE.BufferGeometry();
        surface.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
        parts.push(new THREE.Mesh(surface, material));
      }
      for (const ring of rings) parts.push(this.geographicLine(ring));
    }
    return parts;
  }

  private line(coordinates: Coordinate[]): THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial> {
    return new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(coordinates.map((point) => new THREE.Vector3(...toSphere(point, 1.003)))),
      new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }),
    );
  }
  private annotation(text: string, color: string): THREE.Sprite {
    const canvas = document.createElement('canvas'); const context = canvas.getContext('2d');
    if (!context) throw new Error('Impossible de dessiner le texte.');
    context.font = '600 32px sans-serif';
    canvas.width = Math.ceil(context.measureText(text).width) + 16; canvas.height = 48;
    context.font = '600 32px sans-serif'; context.fillStyle = color; context.textBaseline = 'middle'; context.fillText(text, 8, canvas.height / 2);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: true, depthWrite: false }));
    sprite.center.set(0, 0.5); sprite.userData['pixelWidth'] = canvas.width / 2; sprite.userData['pixelHeight'] = canvas.height / 2;
    return sprite;
  }
  private geographicLine(coordinates: Coordinate[]): THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial> {
    return this.line(densify(coordinates));
  }

  private release(entry: Entry): void {
    for (const part of entry.parts) {
      this.remove(part);
      if (part instanceof THREE.Sprite) {
        // Les étiquettes ont leur propre texture, les repères la partagent.
        if (!entry.image) part.material.map?.dispose();
      } else if (part.geometry !== this.pointGeometry) part.geometry.dispose();
      part.material.dispose();
    }
  }

  dispose(): void {
    for (const entry of this.entries.values()) this.release(entry);
    this.entries.clear();
    for (const texture of this.textures.values()) texture.dispose();
    this.textures.clear();
    this.pointGeometry.dispose();
  }
}

export function densify(coordinates: Coordinate[]): Coordinate[] {
  const dense: Coordinate[] = [];
  for (let index = 1; index < coordinates.length; index++) {
    const a = coordinates[index - 1]!; const b = coordinates[index]!;
    const span = b[0] - a[0];
    const delta = Math.abs(span) <= 180 ? span : normalizeLongitude(span);
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(delta), Math.abs(b[1] - a[1]))));
    for (let step = 0; step <= steps; step++) dense.push([normalizeLongitude(a[0] + delta * step / steps), a[1] + (b[1] - a[1]) * step / steps]);
  }
  return dense;
}
