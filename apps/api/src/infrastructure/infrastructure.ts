import { TileCache } from './tile-cache.js';
import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { readConfig } from './config.js';
import { createPool } from './database.js';
import { createStorage } from './storage.js';

@Injectable()
export class Infrastructure implements OnApplicationShutdown {
  readonly config = readConfig();
  readonly pool = createPool(this.config);
  readonly storage = createStorage(this.config);
  readonly tiles = new TileCache(this.config.REDIS_URL);
  constructor() { this.pool.on('error', () => console.error('Connexion PostgreSQL interrompue.')); }
  async onApplicationShutdown(): Promise<void> { this.tiles.close(); this.storage.close(); await this.pool.end(); }
}
