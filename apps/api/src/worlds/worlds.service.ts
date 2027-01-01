import { tileKey, tileSize } from '../infrastructure/tile-cache.js';
import type { Pool, PoolClient } from 'pg';
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { validatePng } from '../assets/validate-png.js';
import { projectPolygon, type WorldBackup, imageMarkerSchema, objectSchema, worldSchema, type World, type MapObject, type MemberRole } from '@alarmap/map-model';
import { Infrastructure } from '../infrastructure/infrastructure.js';

function readTileCursor(encoded: string) {
  const decoded = Buffer.from(encoded, 'base64url');
  const [revision, lastId, ...rest] = decoded.toString('utf8').split(':');
  if (decoded.toString('base64url') !== encoded || rest.length || !/^(0|[1-9]\d{0,9})$/.test(revision ?? '') ||
      Number(revision) > 2147483647 || !z.uuid().safeParse(lastId).success) {
    throw new BadRequestException('Curseur de tuile invalide.');
  }
  return { revision: Number(revision), lastId };
}

export interface WorldSummary { id: string; name: string; slug: string; radiusKm: number; revision: number; role: MemberRole }

// PostGIS valide et indexe le contour continu. Les fermetures artificielles
// au pôle ne doivent jamais être exposées dans les exports ni dans l’éditeur.
function spatialGeometry(geometry: MapObject['geometry']) {
  if (geometry.type !== 'Polygon') return { geometry, source: null };
  const coordinates = projectPolygon(geometry.coordinates);
  if (!coordinates) throw new BadRequestException('Contour du territoire ambigu ou invalide.');
  const source = JSON.stringify(coordinates) === JSON.stringify(geometry.coordinates) ? null : geometry;
  return { geometry: { type: 'Polygon', coordinates }, source };
}

@Injectable()
export class WorldsService {
  constructor(@Inject(Infrastructure) private readonly infrastructure: Infrastructure) {}
  private get pool() { return this.infrastructure.pool; }
  async list(userId: string): Promise<WorldSummary[]> {
    const result = await this.pool.query<WorldSummary>(`SELECT w.id,w.name,w.slug,w.radius_km AS "radiusKm",w.revision,
      CASE WHEN w.owner_id=$1 THEN 'owner' ELSE m.role END AS role
      FROM worlds w LEFT JOIN members m ON m.world_id=w.id AND m.user_id=$1
      WHERE w.owner_id=$1 OR m.user_id=$1 ORDER BY w.updated_at DESC LIMIT 100`, [userId]);
    return result.rows;
  }
  validateImportShape(value: unknown): void {
    const record = (item: unknown): item is Record<string, unknown> => typeof item === 'object' && item !== null && !Array.isArray(item);
    const exact = (item: unknown, keys: string[]): item is Record<string, unknown> => record(item) && Object.keys(item).every(key => keys.includes(key));
    let encoded: string | undefined;
    try { encoded = JSON.stringify(value); } catch { throw new BadRequestException('Structure JSON trop profonde.'); }
    if (!encoded || Buffer.byteLength(encoded, 'utf8') > 8 * 1024 * 1024) throw new BadRequestException('Le fichier JSON doit être inférieur à 8 Mio.');
    if (!exact(value, ['format','version','world','assets']) || !exact(value['world'], ['schemaVersion','id','name','slug','radiusKm','revision','status','layers','objects'])) throw new BadRequestException('Format de monde non pris en charge.');
    const world = value['world'];
    if (!Array.isArray(world['layers']) || !world['layers'].every(layer => exact(layer, ['id','name','visible','locked','opacity','order'])) ||
      !Array.isArray(world['objects']) || !world['objects'].every(object => exact(object, ['id','layerId','name','kind','geometry','style','properties','startYear','endYear']) &&
        exact(object['geometry'], ['type','coordinates']) && exact(object['style'], ['color','opacity']))) throw new BadRequestException('Le fichier contient des champs non pris en charge.');
  }
  async importWorld(userId: string, name: string, document: WorldBackup): Promise<{ world: World; role: MemberRole }> {
    const source = document.world;
    if (!source.layers.length || source.layers.length > 100 || source.objects.length > 2000) throw new BadRequestException('Import limité à 100 calques et 2 000 objets.');
    // Ne jamais résoudre une image depuis le monde source. On n’accepte que
    // les octets inclus dans la sauvegarde et référencés par un repère valide.
    const assets = document.version === 2 ? document.assets : [];
    const referenced = new Set<string>();
    for (const object of source.objects) {
      if (object.kind !== 'image_marker') continue;
      if (!imageMarkerSchema.safeParse(object).success) throw new BadRequestException('Repère illustré invalide.');
      referenced.add(String(object.properties['assetId']));
    }
    if (referenced.size !== assets.length || assets.some(asset => !referenced.has(asset.id))) {
      throw new BadRequestException('Chaque image incluse doit correspondre à un repère et inversement.');
    }
    const withinInt = (value: number | undefined) => value === undefined || (value >= -2147483648 && value <= 2147483647);
    if (source.layers.some(layer => !withinInt(layer.order)) || source.objects.some(object => !withinInt(object.startYear) || !withinInt(object.endYear) || (object.kind === 'label' && (!object.name.trim() || object.name.length > 80)))) throw new BadRequestException('Une date, un ordre ou un texte dépasse les limites prises en charge.');
    const count = (object: MapObject): number => {
      const geometry = object.geometry;
      if (geometry.type === 'Point') return 1;
      if (geometry.type === 'LineString') return geometry.coordinates.length;
      if (geometry.type === 'Polygon') return geometry.coordinates.reduce((total, ring) => total + ring.length, 0);
      return geometry.coordinates.reduce((total, polygon) => total + polygon.reduce((sum, ring) => sum + ring.length, 0), 0);
    };
    if (source.objects.reduce((total, object) => total + count(object), 0) > 100000) throw new BadRequestException('Import limité à 100 000 coordonnées.');
    const oldIds = [source.id, ...source.layers.map(layer => layer.id), ...source.objects.map(object => object.id), ...assets.map(asset => asset.id)];
    if (new Set(oldIds.map(value => value.toLowerCase())).size !== oldIds.length) throw new BadRequestException('Les identifiants du fichier doivent être distincts.');
    const ids = new Map(oldIds.map(old => [old,randomUUID()])); const id = ids.get(source.id)!;
    const images = assets.map(asset => {
      if ([...asset.name].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) throw new BadRequestException('Nom d’image invalide.');
      const assetId = ids.get(asset.id)!;
      return { id: assetId, name: asset.name, key: 'assets/' + id + '/' + assetId, ...validatePng(asset.data) };
    });
    const remap = (value: unknown, depth = 0): unknown => {
      if (depth > 100) throw new BadRequestException('Propriétés JSON trop profondes.');
      if (typeof value === 'string') return ids.get(value) ?? value;
      if (Array.isArray(value)) return value.map(item => remap(item, depth + 1));
      if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key,item]) => [ids.get(key) ?? key,remap(item, depth + 1)]));
      return value;
    };
    const layers = source.layers.map(layer => ({ ...layer, id: ids.get(layer.id)! }));
    const objects = source.objects.map(object => ({ ...object, ...spatialGeometry(object.geometry), id: ids.get(object.id)!, layerId: ids.get(object.layerId)!, properties: remap(object.properties) }));
    const stored: string[] = [];
    let committing = false;
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      try {
        const validity = await client.query<{ valid: boolean }>(`SELECT COALESCE(bool_and(ST_IsValid(ST_SetSRID(ST_GeomFromGeoJSON(x.geometry::text),4326))),true) AS valid
          FROM jsonb_to_recordset($1::jsonb) AS x(geometry jsonb)`, [JSON.stringify(objects)]);
        if (!validity.rows[0]?.valid) throw new BadRequestException('Le fichier contient une géométrie invalide.');
      } catch (error) {
        if (error instanceof BadRequestException) throw error;
        if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' && (error.code.startsWith('22') || error.code === 'XX000' || error.code === '57014')) throw new BadRequestException('Le fichier contient une géométrie invalide ou trop complexe.');
        throw error;
      }
      await client.query('INSERT INTO worlds(id,owner_id,name,slug,radius_km) VALUES($1,$2,$3,$4,$5)', [id,userId,name,`monde-${id}`,source.radiusKm]);
      await client.query("INSERT INTO members(world_id,user_id,role) VALUES($1,$2,'owner')", [id,userId]);
      await client.query(`INSERT INTO layers(id,world_id,name,visible,locked,opacity,sort_order)
        SELECT x.id,$2,x.name,x.visible,x.locked,x.opacity,x."order" FROM jsonb_to_recordset($1::jsonb)
        AS x(id uuid,name text,visible boolean,locked boolean,opacity double precision,"order" integer)`, [JSON.stringify(layers),id]);
      await client.query(`INSERT INTO map_objects(id,world_id,layer_id,kind,name,geometry,style,properties,start_year,end_year,source_geometry)
        SELECT x.id,$2,x."layerId",x.kind,x.name,ST_SetSRID(ST_GeomFromGeoJSON(x.geometry::text),4326),x.style,x.properties,x."startYear",x."endYear",x.source
        FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,"layerId" uuid,kind text,name text,geometry jsonb,style jsonb,properties jsonb,"startYear" integer,"endYear" integer,source jsonb)`, [JSON.stringify(objects),id]);
      for (const image of images) {
        await this.infrastructure.storage.put(image.key, image.data);
        stored.push(image.key);
        await client.query('INSERT INTO assets(id,world_id,name,storage_key,byte_size,width,height) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [image.id,id,image.name,image.key,image.data.length,image.width,image.height]);
      }
      committing = true;
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* Connexion interrompue. */ }
      // Un COMMIT à l’issue inconnue peut avoir rendu ces fichiers nécessaires.
      if (!committing) {
        for (const key of stored) {
          try { await this.infrastructure.storage.remove(key); } catch { console.error('Nettoyage d’une image importée impossible.'); }
        }
      }
      throw error;
    } finally { client.release(); }
    return this.get(userId,id);
  }
  async publish(userId: string, id: string, input: { revision: number; visibility: 'public' | 'unlisted'; layerIds: string[] }): Promise<{ slug: string; revision: number; visibility: 'public' | 'unlisted' }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const owner = await client.query<{ revision: number }>('SELECT revision FROM worlds WHERE id=$1 AND owner_id=$2 FOR UPDATE', [id,userId]);
      if (!owner.rows[0]) throw new NotFoundException('Monde introuvable.');
      if (owner.rows[0].revision !== input.revision) throw new ConflictException('Le monde a changé. Rechargez-le avant de publier.');
      const { world } = await this.get(userId,id,false,undefined,client);
      const selected = new Set(input.layerIds);
      if (!selected.size || selected.size !== input.layerIds.length || input.layerIds.some(layerId => !world.layers.some(layer => layer.id === layerId))) throw new BadRequestException('Choisissez au moins un calque de ce monde.');
      const snapshot = worldSchema.parse({
        schemaVersion: world.schemaVersion, id: world.id, name: world.name, slug: world.slug, radiusKm: world.radiusKm, revision: world.revision, status: input.visibility,
        layers: world.layers.filter(layer => selected.has(layer.id)),
        objects: world.objects.filter(object => selected.has(object.layerId) && object.kind !== 'image_marker').map(object => ({
          id: object.id, layerId: object.layerId, name: object.name, kind: object.kind, geometry: object.geometry, style: object.style,
          properties: {}, ...(object.startYear === undefined ? {} : { startYear: object.startYear }), ...(object.endYear === undefined ? {} : { endYear: object.endYear }),
        })),
      });
      await client.query(`INSERT INTO publications(id,world_id,revision,public_document) VALUES($1,$2,$3,$4::jsonb)
        ON CONFLICT(world_id,revision) DO UPDATE SET public_document=EXCLUDED.public_document,published_at=now()`, [randomUUID(),id,world.revision,JSON.stringify(snapshot)]);
      await client.query('UPDATE worlds SET status=$2 WHERE id=$1', [id,input.visibility]);
      await client.query('COMMIT');
      return { slug: world.slug, revision: world.revision, visibility: input.visibility };
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
  async unpublish(userId: string, id: string): Promise<void> {
    const result = await this.pool.query("UPDATE worlds SET status='draft' WHERE id=$1 AND owner_id=$2 RETURNING id", [id,userId]);
    if (!result.rowCount) throw new NotFoundException('Monde introuvable.');
  }
  async publicWorld(slug: string): Promise<World> {
    const result = await this.pool.query<{ public_document: unknown }>(`SELECT p.public_document FROM worlds w
      JOIN LATERAL (SELECT public_document FROM publications WHERE world_id=w.id ORDER BY published_at DESC,id DESC LIMIT 1) p ON true
      WHERE w.slug=$1 AND w.status IN ('unlisted','public')`, [slug]);
    if (!result.rows[0]) throw new NotFoundException('Carte publiée introuvable.');
    const snapshot = worldSchema.parse(result.rows[0].public_document);
    return { ...snapshot, objects: snapshot.objects.filter(object => object.kind !== 'image_marker').map(object => ({ ...object, properties: {} })) };
  }
  async publicWorlds(): Promise<{ slug: string; name: string; revision: number }[]> {
    const result = await this.pool.query<{ slug: string; name: string; revision: number }>(`SELECT w.slug,p.public_document->>'name' AS name,p.revision FROM worlds w
      JOIN LATERAL (SELECT public_document,revision,published_at FROM publications WHERE world_id=w.id ORDER BY published_at DESC,id DESC LIMIT 1) p ON true
      WHERE w.status='public' ORDER BY p.published_at DESC,w.id LIMIT 100`);
    return result.rows;
  }
  async members(userId: string, id: string): Promise<{ id: string; email: string; displayName: string; role: 'editor' | 'viewer' }[]> {
    const owner = await this.pool.query('SELECT 1 FROM worlds WHERE id=$1 AND owner_id=$2', [id, userId]);
    if (!owner.rowCount) throw new NotFoundException('Monde introuvable.');
    const result = await this.pool.query<{ id: string; email: string; displayName: string; role: 'editor' | 'viewer' }>(`SELECT u.id,u.email,u.display_name AS "displayName",m.role FROM members m
      JOIN users u ON u.id=m.user_id JOIN worlds w ON w.id=m.world_id
      WHERE m.world_id=$1 AND m.user_id<>w.owner_id ORDER BY lower(u.email),u.id`, [id]);
    return result.rows;
  }
  async share(userId: string, id: string, input: { email: string; role: 'editor' | 'viewer' }): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const owner = await client.query('SELECT 1 FROM worlds WHERE id=$1 AND owner_id=$2 FOR UPDATE', [id,userId]);
      if (!owner.rowCount) throw new NotFoundException('Monde introuvable.');
      const user = await client.query<{ id: string }>('SELECT id FROM users WHERE lower(email)=lower($1)', [input.email]);
      if (!user.rows[0]) throw new NotFoundException('Compte introuvable. Cette personne doit d’abord rejoindre l’instance.');
      if (user.rows[0].id === userId) throw new BadRequestException('Le propriétaire conserve toujours son accès.');
      await client.query(`INSERT INTO members(world_id,user_id,role) VALUES($1,$2,$3)
        ON CONFLICT(world_id,user_id) DO UPDATE SET role=EXCLUDED.role`, [id,user.rows[0].id,input.role]);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
  async unshare(userId: string, id: string, memberId: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const owner = await client.query('SELECT 1 FROM worlds WHERE id=$1 AND owner_id=$2 FOR UPDATE', [id,userId]);
      if (!owner.rowCount) throw new NotFoundException('Monde introuvable.');
      if (memberId === userId) throw new BadRequestException('Le propriétaire conserve toujours son accès.');
      const removed = await client.query('DELETE FROM members WHERE world_id=$1 AND user_id=$2', [id,memberId]);
      if (!removed.rowCount) throw new NotFoundException('Membre introuvable.');
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
  async create(userId: string, input: { name: string; radiusKm: number }): Promise<{ world: World; role: MemberRole }> {
    const id = randomUUID(); const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('INSERT INTO worlds(id,owner_id,name,slug,radius_km) VALUES($1,$2,$3,$4,$5)', [id, userId, input.name, `monde-${id}`, input.radiusKm]);
      await client.query("INSERT INTO members(world_id,user_id,role) VALUES($1,$2,'owner')", [id, userId]);
      await client.query("INSERT INTO layers(id,world_id,name) VALUES($1,$2,'Mes lieux')", [randomUUID(), id]);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
    return this.get(userId, id);
  }
  async get(userId: string, id: string, summary = false, objectId?: string, connection: Pool | PoolClient = this.pool): Promise<{ world: World; role: MemberRole; objectsComplete: boolean; objectCount: number }> {
    const result = await connection.query<{ document: unknown; role: MemberRole; objectCount: number }>(`SELECT
      CASE WHEN w.owner_id=$2 THEN 'owner' ELSE m.role END AS role,
      (SELECT count(*)::integer FROM map_objects o WHERE o.world_id=w.id) AS "objectCount",
      jsonb_build_object('schemaVersion',w.schema_version,'id',w.id,'name',w.name,'slug',w.slug,
        'radiusKm',w.radius_km,'revision',w.revision,'status',w.status,
        'layers',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',l.id,'name',l.name,'visible',l.visible,
          'locked',l.locked,'opacity',l.opacity,'order',l.sort_order) ORDER BY l.sort_order,l.id) FROM layers l WHERE l.world_id=w.id),'[]'::jsonb),
        'objects',CASE WHEN $3::boolean THEN '[]'::jsonb ELSE COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',o.id,'layerId',o.layer_id,
          'name',o.name,'kind',o.kind,'geometry',COALESCE(o.source_geometry,ST_AsGeoJSON(o.geometry)::jsonb),'style',o.style,
          'properties',o.properties,'startYear',o.start_year,'endYear',o.end_year)) ORDER BY o.id)
          FROM map_objects o WHERE o.world_id=w.id AND ($4::uuid IS NULL OR o.id=$4)),'[]'::jsonb) END) AS document
      FROM worlds w LEFT JOIN members m ON m.world_id=w.id AND m.user_id=$2
      WHERE w.id=$1 AND (w.owner_id=$2 OR m.user_id=$2)`, [id, userId, summary, objectId ?? null]);
    if (!result.rows[0]) throw new NotFoundException('Monde introuvable.');
    return { world: worldSchema.parse(result.rows[0].document), role: result.rows[0].role, objectsComplete: !summary && !objectId, objectCount: result.rows[0].objectCount };
  }
  async getObject(userId: string, id: string, objectId: string) {
    const access = await this.get(userId, id, false, objectId);
    if (!access.world.objects.length) throw new NotFoundException('Objet introuvable.');
    return access;
  }
  async lockEditableWorld(client: PoolClient, id: string, userId: string): Promise<{ revision: number; owner_id: string }> {
    const access = await client.query(`SELECT 1 FROM worlds w WHERE w.id=$1 AND (w.owner_id=$2 OR EXISTS
      (SELECT 1 FROM members m WHERE m.world_id=w.id AND m.user_id=$2))`, [id,userId]);
    if (!access.rowCount) throw new NotFoundException('Monde introuvable.');
    const result = await client.query<{ revision: number; owner_id: string }>('SELECT revision,owner_id FROM worlds WHERE id=$1 FOR UPDATE', [id]);
    const world = result.rows[0];
    if (!world) throw new NotFoundException('Monde introuvable.');
    if (world.owner_id !== userId) {
      const member = await client.query<{ role: MemberRole }>('SELECT role FROM members WHERE world_id=$1 AND user_id=$2', [id,userId]);
      if (!member.rows[0]) throw new NotFoundException('Monde introuvable.');
      if (member.rows[0].role !== 'editor') throw new ForbiddenException('Ce monde est en lecture seule.');
    }
    return world;
  }
  async addPoint(userId: string, id: string, input: { name: string; longitude: number; latitude: number; revision: number; layerId?: string; kind?: 'city' | 'label' | 'image_marker'; color?: string; assetId?: string }, compact = false): Promise<{ world: World; role: MemberRole }> {
    const pointId = randomUUID();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const world = await this.lockEditableWorld(client, id, userId);
      if (world.revision !== input.revision) throw new ConflictException('Le monde a changé. Rechargez-le avant de réessayer.');
      const layer = await client.query<{ id: string }>('SELECT id FROM layers WHERE world_id=$1 AND NOT locked AND ($2::uuid IS NULL OR id=$2) ORDER BY sort_order,id LIMIT 1 FOR UPDATE', [id, input.layerId ?? null]);
      if (!layer.rows[0]) throw new ConflictException('Aucun calque modifiable.');
      if (input.kind === 'image_marker') {
        const asset = await client.query('SELECT 1 FROM assets WHERE world_id=$1 AND id=$2', [id,input.assetId]);
        if (!asset.rowCount) throw new BadRequestException('Image introuvable dans ce monde.');
      }
      await client.query(`INSERT INTO map_objects(id,world_id,layer_id,kind,name,geometry,style,properties)
        VALUES($1,$2,$3,$4,$5,ST_SetSRID(ST_MakePoint($6,$7),4326),$8::jsonb,$9::jsonb)`,
      [pointId, id, layer.rows[0].id, input.kind ?? 'city', input.name, input.longitude, input.latitude, JSON.stringify({ color: input.kind === 'label' ? input.color ?? '#e6b96c' : '#e6b96c', opacity: 1 }), JSON.stringify(input.kind === 'image_marker' ? { assetId: input.assetId?.toLowerCase() } : {})]);
      await client.query('UPDATE worlds SET revision=revision+1,updated_at=now() WHERE id=$1', [id]);
      const result = compact ? await this.get(userId, id, false, pointId, client) : undefined;
      await client.query('COMMIT');
      if (result) return result;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
    return this.get(userId, id);
  }

  async moveObject(userId: string, id: string, objectId: string, revision: number, layerId: string): Promise<{ world: World; role: MemberRole; objectsComplete: boolean; objectCount: number }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const world = await this.lockEditableWorld(client, id, userId);
      if (world.revision !== revision) throw new ConflictException('Le monde a changé. Rechargez-le avant de réessayer.');
      const current = await client.query<{ layer_id: string; locked: boolean }>(`SELECT o.layer_id, l.locked FROM map_objects o
        JOIN layers l ON l.world_id=o.world_id AND l.id=o.layer_id
        WHERE o.world_id=$1 AND o.id=$2 FOR UPDATE OF o,l`, [id, objectId]);
      if (!current.rows[0]) throw new NotFoundException('Objet introuvable.');
      const target = await client.query<{ locked: boolean }>('SELECT locked FROM layers WHERE world_id=$1 AND id=$2 FOR UPDATE', [id, layerId]);
      if (!target.rows[0]) throw new NotFoundException('Calque introuvable.');
      if (current.rows[0].locked || target.rows[0].locked) throw new ConflictException('Déverrouillez les deux calques avant de déplacer cet objet.');
      if (current.rows[0].layer_id !== layerId.toLowerCase()) {
        await client.query('UPDATE map_objects SET layer_id=$3 WHERE world_id=$1 AND id=$2', [id, objectId, layerId]);
        await client.query('UPDATE worlds SET revision=revision+1,updated_at=now() WHERE id=$1', [id]);
      }
      const result = await this.get(userId, id, false, objectId, client);
      await client.query('COMMIT');
      return result;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
  async changePoint(userId: string, id: string, pointId: string, revision: number, update?: { name: string; longitude: number; latitude: number; color?: string }, geometryType = 'ST_Point', compact = false): Promise<{ world: World; role: MemberRole }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const world = await this.lockEditableWorld(client, id, userId);
      if (world.revision !== revision) throw new ConflictException('Le monde a changé. Rechargez-le avant de réessayer.');
      const point = await client.query<{ locked: boolean; kind: string }>(`SELECT l.locked,o.kind FROM map_objects o JOIN layers l ON l.id=o.layer_id AND l.world_id=o.world_id
        WHERE o.id=$1 AND o.world_id=$2 AND ST_GeometryType(o.geometry)=$3 AND ($3 <> 'ST_Polygon' OR o.kind='territory') FOR UPDATE OF o,l`, [pointId, id, geometryType]);
      if (!point.rows[0]) throw new NotFoundException('Lieu introuvable.');
      if (point.rows[0].locked) throw new ConflictException('Ce calque est verrouillé.');
      if (update) {
        if (point.rows[0].kind === 'label' && update.name.length > 80) throw new BadRequestException('Le texte ne doit pas dépasser 80 caractères.');
        if (update.color !== undefined && point.rows[0].kind !== 'label') throw new BadRequestException('La couleur ne peut être modifiée ici que pour un texte.');
        await client.query(`UPDATE map_objects SET name=$3,geometry=ST_SetSRID(ST_MakePoint($4,$5),4326),
          style=CASE WHEN $6::text IS NULL THEN style ELSE jsonb_set(style,'{color}',to_jsonb($6::text),true) END WHERE id=$1 AND world_id=$2`, [pointId,id,update.name,update.longitude,update.latitude,update.color ?? null]);
      }
      else await client.query('DELETE FROM map_objects WHERE id=$1 AND world_id=$2', [pointId, id]);
      await client.query('UPDATE worlds SET revision=revision+1,updated_at=now() WHERE id=$1', [id]);
      const result = compact ? await this.get(userId, id, false, pointId, client) : undefined;
      await client.query('COMMIT');
      if (result) return result;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
    return this.get(userId, id);
  }

  async restorePoint(userId: string, id: string, revision: number, point: MapObject, geometryType = 'ST_Point', compact = false): Promise<{ world: World; role: MemberRole }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const world = await this.lockEditableWorld(client, id, userId);
      if (world.revision !== revision) throw new ConflictException('Le monde a changé. Rechargez-le avant de réessayer.');
      const layer = await client.query<{ locked: boolean }>('SELECT locked FROM layers WHERE id=$1 AND world_id=$2 FOR UPDATE', [point.layerId, id]);
      if (!layer.rows[0]) throw new NotFoundException('Calque introuvable.');
      if (layer.rows[0].locked) throw new ConflictException('Ce calque est verrouillé.');
      const existing = await client.query<{ world_id: string; locked: boolean; geometry_type: string; kind: string }>(`SELECT o.world_id,l.locked,o.kind,ST_GeometryType(o.geometry) AS geometry_type
        FROM map_objects o JOIN layers l ON l.id=o.layer_id AND l.world_id=o.world_id WHERE o.id=$1 FOR UPDATE OF o,l`, [point.id]);
      if (existing.rows[0] && (existing.rows[0].world_id !== id || existing.rows[0].locked || existing.rows[0].geometry_type !== geometryType || (geometryType === 'ST_Polygon' && existing.rows[0].kind !== 'territory'))) throw new ConflictException('Ce lieu ne peut pas être restauré.');
      if (geometryType === 'ST_Point' && point.kind === 'label' && (!point.name.trim() || point.name.length > 80)) throw new BadRequestException('Le texte doit contenir de 1 à 80 caractères.');
      if (point.kind === 'image_marker') {
        if (geometryType !== 'ST_Point' || !imageMarkerSchema.safeParse(point).success) throw new BadRequestException('Repère illustré invalide.');
        const assetId = String(point.properties['assetId']).toLowerCase();
        point = { ...point, properties: { assetId } };
        const asset = await client.query('SELECT 1 FROM assets WHERE world_id=$1 AND id=$2', [id,assetId]);
        if (!asset.rowCount) throw new BadRequestException('Image introuvable dans ce monde.');
      }
      const spatial = spatialGeometry(point.geometry);
      if (geometryType === 'ST_Polygon') {
        const validity = await client.query<{ valid: boolean }>(
          'SELECT ST_IsValid(g) AND ST_Area(g) > 0 AS valid FROM (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1),4326) AS g) shape', [JSON.stringify(spatial.geometry)]);
        if (!validity.rows[0]?.valid) throw new BadRequestException('Le territoire doit former une surface valide sans croisement.');
      }
      const saved = await client.query(`INSERT INTO map_objects(id,world_id,layer_id,kind,name,geometry,style,properties,start_year,end_year,source_geometry)
        VALUES($1,$2,$3,$4,$5,ST_SetSRID(ST_GeomFromGeoJSON($6),4326),$7::jsonb,$8::jsonb,$9,$10,$11::jsonb)
        ON CONFLICT(id) DO UPDATE SET layer_id=EXCLUDED.layer_id,kind=EXCLUDED.kind,name=EXCLUDED.name,geometry=EXCLUDED.geometry,source_geometry=EXCLUDED.source_geometry,
        style=EXCLUDED.style,properties=EXCLUDED.properties,start_year=EXCLUDED.start_year,end_year=EXCLUDED.end_year
        WHERE map_objects.world_id=EXCLUDED.world_id`, [point.id,id,point.layerId,point.kind,point.name,JSON.stringify(spatial.geometry),JSON.stringify(point.style),JSON.stringify(point.properties),point.startYear ?? null,point.endYear ?? null,spatial.source]);
      if (saved.rowCount !== 1) throw new ConflictException('Ce lieu ne peut pas être restauré.');
      await client.query('UPDATE worlds SET revision=revision+1,updated_at=now() WHERE id=$1', [id]);
      const result = compact ? await this.get(userId, id, false, point.id, client) : undefined;
      await client.query('COMMIT');
      if (result) return result;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
    return this.get(userId, id);
  }

  async changeLayer(userId: string, id: string, revision: number, command: { type: 'create'; name: string } | { type: 'update'; layerId: string; name: string; opacity: number; locked: boolean } | { type: 'delete' | 'restore'; layerId: string } | { type: 'reorder'; layerIds: string[] }): Promise<{ world: World; role: MemberRole }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const world = await this.lockEditableWorld(client, id, userId);
      if (world.revision !== revision) throw new ConflictException('Le monde a changé. Rechargez-le avant de réessayer.');
      if (command.type === 'create') {
        await client.query('INSERT INTO layers(id,world_id,name,sort_order) SELECT $1,$2,$3,COALESCE(MAX(sort_order),-1)+1 FROM layers WHERE world_id=$2', [randomUUID(),id,command.name]);
      } else if (command.type === 'restore') {
        // Un seul instantané consommable, sans accepter de nom ou d’identifiant forgé.
        const removed = await client.query<{ position: number; name: string; visible: boolean; opacity: number }>(
          'DELETE FROM deleted_layers WHERE id=$1 AND world_id=$2 AND deleted_by=$3 RETURNING position,name,visible,opacity',
          [command.layerId,id,userId]);
        const snapshot = removed.rows[0];
        if (!snapshot) throw new NotFoundException('Ce calque ne peut plus être restauré.');
        const layers = await client.query<{ id: string }>('SELECT id FROM layers WHERE world_id=$1 ORDER BY sort_order,id FOR UPDATE', [id]);
        const ids = layers.rows.map(layer => layer.id);
        ids.splice(snapshot.position, 0, command.layerId);
        await client.query('INSERT INTO layers(id,world_id,name,visible,opacity) VALUES($1,$2,$3,$4,$5)',
          [command.layerId,id,snapshot.name,snapshot.visible,snapshot.opacity]);
        await client.query('UPDATE layers AS l SET sort_order=(ordered.position - 1)::integer FROM unnest($2::uuid[]) WITH ORDINALITY AS ordered(id,position) WHERE l.world_id=$1 AND l.id=ordered.id', [id,ids]);
      } else if (command.type === 'reorder') {
        const existing = await client.query<{ id: string }>('SELECT id FROM layers WHERE world_id=$1 ORDER BY sort_order,id FOR UPDATE', [id]);
        const ids = command.layerIds.map(layerId => layerId.toLowerCase());
        if (ids.length !== existing.rows.length || new Set(ids).size !== ids.length || ids.some(layerId => !existing.rows.some(layer => layer.id === layerId))) {
          throw new BadRequestException('La liste doit contenir chaque calque du monde une seule fois.');
        }
        await client.query('UPDATE layers AS l SET sort_order=(ordered.position - 1)::integer FROM unnest($2::uuid[]) WITH ORDINALITY AS ordered(id,position) WHERE l.world_id=$1 AND l.id=ordered.id', [id,ids]);
      } else {
        const layer = await client.query<{ locked: boolean }>('SELECT locked FROM layers WHERE id=$1 AND world_id=$2 FOR UPDATE', [command.layerId,id]);
        if (!layer.rows[0]) throw new NotFoundException('Calque introuvable.');
        if (command.type === 'update') await client.query('UPDATE layers SET name=$3,opacity=$4,locked=$5 WHERE id=$1 AND world_id=$2', [command.layerId,id,command.name,command.opacity,command.locked]);
        else {
          if (layer.rows[0].locked) throw new ConflictException('Déverrouillez le calque avant de le supprimer.');
          if ((await client.query('SELECT 1 FROM map_objects WHERE world_id=$1 AND layer_id=$2 LIMIT 1',[id,command.layerId])).rowCount) throw new ConflictException('Ce calque contient encore des objets.');
          const count = await client.query<{ count: string }>('SELECT COUNT(*) FROM layers WHERE world_id=$1',[id]);
          if (Number(count.rows[0]?.count) <= 1) throw new ConflictException('Conservez au moins un calque.');
          await client.query(`INSERT INTO deleted_layers(id,world_id,deleted_by,deleted_revision,name,visible,opacity,position)
            SELECT id,world_id,$3,$4,name,visible,opacity,position FROM (
              SELECT *,row_number() OVER (ORDER BY sort_order,id)-1 AS position FROM layers WHERE world_id=$2
            ) ranked WHERE id=$1`, [command.layerId,id,userId,revision]);
          await client.query(`DELETE FROM deleted_layers WHERE id IN (
            SELECT id FROM deleted_layers WHERE world_id=$1 AND deleted_by=$2 ORDER BY deleted_revision DESC OFFSET 50
          )`, [id,userId]);
          await client.query('DELETE FROM layers WHERE id=$1 AND world_id=$2',[command.layerId,id]);
        }
      }
      await client.query('UPDATE worlds SET revision=revision+1,updated_at=now() WHERE id=$1',[id]);
      const result = await this.get(userId,id,false,undefined,client);
      await client.query('COMMIT');
      return result;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }

  async atlas(userId: string, id: string, input: { q: string; geometry?: string; cursor?: string; revision?: number; limit: number }): Promise<{ revision: number; objects: MapObject[]; nextCursor: string | null }> {
    const result = await this.pool.query<{ revision: number; documents: unknown[] }>(`WITH allowed AS (
      SELECT w.id,w.revision FROM worlds w LEFT JOIN members m ON m.world_id=w.id AND m.user_id=$2 WHERE w.id=$1 AND (w.owner_id=$2 OR m.user_id=$2)
    ), page AS (
      SELECT o.* FROM map_objects o JOIN allowed a ON a.id=o.world_id
      WHERE ($3::uuid IS NULL OR o.id>$3) AND ($4::text IS NULL OR GeometryType(o.geometry)=upper($4))
      AND strpos(lower(unaccent(o.name)),lower(unaccent($5)))>0 ORDER BY o.id LIMIT $6
    ) SELECT a.revision,COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',p.id,'layerId',p.layer_id,'name',p.name,'kind',p.kind,'geometry',COALESCE(p.source_geometry,ST_AsGeoJSON(p.geometry)::jsonb),
      'style',p.style,'properties',p.properties,'startYear',p.start_year,'endYear',p.end_year)) ORDER BY p.id) FROM page p),'[]'::jsonb) AS documents FROM allowed a`,[id,userId,input.cursor??null,input.geometry??null,input.q,input.limit+1]);
    const row = result.rows[0]; if (!row) throw new NotFoundException('Monde introuvable.');
    if (input.revision !== undefined && input.revision !== row.revision) throw new ConflictException('Le monde a changé. Recommencez la recherche.');
    const objects = row.documents.slice(0,input.limit).map(object => objectSchema.parse(object));
    return { revision: row.revision, objects, nextCursor: row.documents.length>input.limit ? objects.at(-1)!.id : null };
  }

  async tiles(userId: string, id: string, bounds: { west: number; east: number; south: number; north: number; detailKm: number; cursor?: string }) {
    const cursor = bounds.cursor ? readTileCursor(bounds.cursor) : undefined;
    const cache = this.infrastructure.tiles;
    if (cache.ready) {
      // La clé ne vaut jamais autorisation, même si la révision est inchangée.
      const access = await this.pool.query<{ revision: number }>(`SELECT w.revision FROM worlds w
        WHERE w.id=$1 AND (w.owner_id=$2 OR EXISTS (
          SELECT 1 FROM members m WHERE m.world_id=w.id AND m.user_id=$2))`, [id, userId]);
      const allowed = access.rows[0];
      if (!allowed) throw new NotFoundException('Monde introuvable.');
      if (!cursor || cursor.revision === allowed.revision) {
        const cached = await cache.read(tileKey(userId, id, allowed.revision, bounds), allowed.revision);
        if (cached) return cached;
      }
    }
    const result = await this.pool.query<{ revision: number; total: number; reduced: boolean; documents: unknown[] }>(`WITH allowed AS (
      SELECT w.id,w.revision,w.radius_km FROM worlds w LEFT JOIN members m ON m.world_id=w.id AND m.user_id=$2
      WHERE w.id=$1 AND (w.owner_id=$2 OR m.user_id=$2)
    ), candidates AS (
      SELECT o.*,a.radius_km FROM map_objects o JOIN allowed a ON a.id=o.world_id
      JOIN layers l ON l.id=o.layer_id AND l.world_id=o.world_id
      WHERE (o.geometry && ST_MakeEnvelope($3,$4,$5,$6,4326)
        OR (o.source_geometry IS NOT NULL AND (
          o.geometry && ST_Translate(ST_MakeEnvelope($3,$4,$5,$6,4326),360,0)
          OR o.geometry && ST_Translate(ST_MakeEnvelope($3,$4,$5,$6,4326),-360,0)
        ))) AND l.opacity>0 AND (o.style->>'opacity')::float>0
    ), ranked AS (
      SELECT c.*,row_number() OVER (PARTITION BY CASE WHEN GeometryType(geometry)='POINT'
        THEN layer_id::text || ':' || floor(ST_X(geometry)/($7/(radius_km*pi()/180)))::text || ':' || floor(ST_Y(geometry)/($7/(radius_km*pi()/180)))::text ELSE id::text END ORDER BY id) AS rank
      FROM candidates c
        -- Le classement précède le curseur pour conserver un seul représentant par cellule.
    ), sampled AS (
      SELECT * FROM ranked WHERE rank=1 AND
        ($8::integer IS DISTINCT FROM (SELECT revision FROM allowed) OR id > $9::uuid)
      ORDER BY id LIMIT $10
    )
    SELECT a.revision,(SELECT count(*)::int FROM candidates) AS total,
      EXISTS (SELECT 1 FROM ranked WHERE rank>1) AS reduced,
      COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',s.id,'layerId',s.layer_id,'name',s.name,'kind',s.kind,
        'geometry',COALESCE(s.source_geometry,ST_AsGeoJSON(ST_SimplifyPreserveTopology(s.geometry,$7/(s.radius_km*pi()/180)/8))::jsonb),
        'style',s.style,'properties',s.properties,'startYear',s.start_year,'endYear',s.end_year)) ORDER BY s.id) FROM sampled s),'[]'::jsonb) AS documents
      FROM allowed a`, [id,userId,bounds.west,bounds.south,bounds.east,bounds.north,bounds.detailKm,cursor?.revision ?? null,cursor?.lastId ?? null,tileSize + 1]);
    const row = result.rows[0]; if (!row) throw new NotFoundException('Monde introuvable.');
    const objects = row.documents.slice(0, tileSize).map(document => objectSchema.parse(document));
    const nextCursor = row.documents.length > tileSize
      ? Buffer.from(row.revision + ':' + objects[tileSize - 1]!.id).toString('base64url') : null;
    const tile = { revision: row.revision, objects, total: row.total, reduced: row.reduced, nextCursor };
    if (cache.ready && (!cursor || cursor.revision === row.revision)) {
      void cache.write(tileKey(userId, id, row.revision, bounds), tile);
    }
    return tile;
  }
}
