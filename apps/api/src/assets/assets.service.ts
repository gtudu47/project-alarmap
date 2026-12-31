import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Infrastructure } from '../infrastructure/infrastructure.js';
import { validatePng } from './validate-png.js';
import { WorldsService } from '../worlds/worlds.service.js';

export interface Asset { id: string; name: string; byteSize: number; width: number; height: number }

@Injectable()
export class AssetsService {
  constructor(@Inject(Infrastructure) private readonly infrastructure: Infrastructure, @Inject(WorldsService) private readonly worlds: WorldsService) {}
  async list(userId: string, worldId: string): Promise<Asset[]> {
    const result = await this.infrastructure.pool.query<Omit<Asset, 'id'> & { id: string | null }>(`SELECT a.id,a.name,a.byte_size AS "byteSize",a.width,a.height FROM worlds w
      LEFT JOIN LATERAL (SELECT * FROM assets WHERE world_id=w.id ORDER BY created_at,id LIMIT 100) a ON true
      WHERE w.id=$1 AND (w.owner_id=$2 OR EXISTS (SELECT 1 FROM members m WHERE m.world_id=w.id AND m.user_id=$2))
      ORDER BY a.created_at,a.id`, [worldId,userId]);
    if (!result.rowCount) throw new NotFoundException('Monde introuvable.');
    return result.rows.filter((asset): asset is Asset => asset.id !== null);
  }
  async get(userId: string, worldId: string, id: string): Promise<Asset & { data: string }> {
    const result = await this.infrastructure.pool.query<Asset & { storageKey: string }>(`SELECT a.id,a.name,a.byte_size AS "byteSize",a.width,a.height,a.storage_key AS "storageKey" FROM assets a JOIN worlds w ON w.id=a.world_id
      WHERE a.id=$1 AND a.world_id=$2 AND (w.owner_id=$3 OR EXISTS (SELECT 1 FROM members m WHERE m.world_id=w.id AND m.user_id=$3))`, [id,worldId,userId]);
    const asset = result.rows[0]; if (!asset) throw new NotFoundException('Image introuvable.');
    const bytes = await this.infrastructure.storage.get(asset.storageKey);
    if (bytes.length !== asset.byteSize) throw new Error('Image stockée incohérente.');
    return { id: asset.id, name: asset.name, byteSize: asset.byteSize, width: asset.width, height: asset.height, data: bytes.toString('base64') };
  }
  async remove(userId: string, worldId: string, id: string): Promise<void> {
    const client = await this.infrastructure.pool.connect(); let key: string;
    try {
      await client.query('BEGIN');
      await this.worlds.lockEditableWorld(client, worldId, userId);
      const used = await client.query("SELECT 1 FROM map_objects WHERE world_id=$1 AND kind='image_marker' AND lower(properties->>'assetId')=$2 LIMIT 1", [worldId,id.toLowerCase()]);
      if (used.rowCount) throw new ConflictException('Cette image est utilisée par un repère. Supprimez le repère avant de retirer l’image.');
      const result = await client.query<{ storage_key: string }>('DELETE FROM assets WHERE world_id=$1 AND id=$2 RETURNING storage_key', [worldId,id]);
      if (!result.rows[0]) throw new NotFoundException('Image introuvable.');
      key = result.rows[0].storage_key;
      await client.query('COMMIT');
    } catch (error) { try { await client.query('ROLLBACK'); } catch { /* Connexion interrompue. */ } throw error; }
    finally { client.release(); }
    // Une panne de stockage laisse un objet orphelin, mais jamais une référence cassée.
    try { await this.infrastructure.storage.remove(key); } catch { console.error('Nettoyage du fichier supprimé impossible.'); }
  }
  async create(userId: string, worldId: string, name: string, encoded: string): Promise<Asset> {
    const { data, width, height } = validatePng(encoded);
    const id = randomUUID(); const storageKey = `assets/${worldId.toLowerCase()}/${id}`; const client = await this.infrastructure.pool.connect(); let stored = false; let committing = false;
    try {
      await client.query('BEGIN');
      await this.worlds.lockEditableWorld(client, worldId, userId);
      const count = await client.query<{ count: number }>('SELECT count(*)::integer AS count FROM assets WHERE world_id=$1', [worldId]);
      if ((count.rows[0]?.count ?? 0) >= 100) throw new BadRequestException('Un monde peut contenir au maximum 100 images.');
      await this.infrastructure.storage.put(storageKey, data); stored = true;
      await client.query('INSERT INTO assets(id,world_id,name,storage_key,byte_size,width,height) VALUES($1,$2,$3,$4,$5,$6,$7)', [id,worldId,name,storageKey,data.length,width,height]);
      committing = true; await client.query('COMMIT');
      return { id, name, byteSize: data.length, width, height };
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* La connexion peut être interrompue. */ }
      // Un échec pendant COMMIT est ambigu : conserver le fichier évite de supprimer une image validée.
      if (stored && !committing) { try { await this.infrastructure.storage.remove(storageKey); } catch { console.error('Nettoyage de stockage après échec impossible.'); } }
      throw error;
    } finally { client.release(); }
  }
}
