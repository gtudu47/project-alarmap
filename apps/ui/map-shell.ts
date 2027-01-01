import { printPng, type PageSize } from './export/print-png';
import { holeBlocks, parseVertices } from './editing/parse-vertices';
import { AfterViewInit, Component, ElementRef, InjectionToken, OnDestroy, ViewChild, effect, inject, signal } from '@angular/core';
import { MapEngine, scaleDenominator, PointHistory, type HistoryChange, DEFAULT_GRID, type GridOptions, type GridStats, type GridView, type ViewMode } from '@alarmap/map-engine';
import { publicationCategories, publishedWorldSchema, type PublishedImage, createDemoWorld, worldSchema, worldBackupSchema, lineObjectSchema, areaObjectSchema, type Coordinate, type MapLayer, type MapObject, type World } from '@alarmap/map-model';
import { WorkspacePages, pageText, type WorkspacePage } from './pages/workspace-pages';
import { AccountPanel } from './accounts/account-panel';
import { AssetLibrary, type Asset } from './assets/asset-library';
import { PublicCatalog } from './pages/public-catalog';
import { appendTiles, type TilePage, type TileRegion } from './cartography/tile-pages';
import { indexedTiles } from './cartography/indexed-tiles';
import { TileCache, type TileResponse } from './cartography/tile-cache';
import { AccountRequestError, AccountsClient, type WorldAccess } from './accounts/accounts-client';
import { fr } from '@alarmap/shared';
import { formatMapLink, objectLinkType, parseMapLink, type LinkKeys, type MapLink } from './navigation/world-link-path';

const invalidTerritory = 'Vérifiez le nom et les contours. Utilisez au moins trois sommets distincts, sans sommet au pôle. Évitez les écarts de 180° si le contour traverse l’antiméridien.';
function layerSettings({ name, opacity, locked }: MapLayer) { return { name, opacity, locked }; }

export const APP_MODE = new InjectionToken<'editor' | 'viewer'>('APP_MODE');

@Component({
  selector: 'alarmap-root',
  host: { '[class.map-only]': 'mapOnly' },
  standalone: true,
  imports: [AccountPanel, WorkspacePages, PublicCatalog, AssetLibrary],
  templateUrl: './map-shell.html',
})
export class MapShell implements AfterViewInit, OnDestroy {
  @ViewChild('mapHost', { static: true }) private host!: ElementRef<HTMLElement>;
  @ViewChild('selectedPanel') private selectedPanel?: ElementRef<HTMLElement>;
  readonly mode = inject(APP_MODE);
  readonly pages = ['accueil', 'carte', 'atlas', 'guide'] as const;
  readonly labels = pageText;
  readonly page = signal<WorkspacePage>(this.readPage());
  private readPage(): WorkspacePage {
    const value = new URLSearchParams(location.search).get('page');
    return this.mode === 'editor' && (value === 'accueil' || value === 'atlas' || value === 'guide') ? value : 'carte';
  }
  private readonly onPopState = () => { if (this.lineEdit() && this.editAddress) { history.pushState(null,'',this.editAddress); this.lineEditError.set('Enregistrez ou annulez la modification avant de changer de page.'); return; } ++this.linkRequest; this.pendingPrivateLink = undefined; this.page.set(this.readPage()); const link = parseMapLink(location.pathname); if (link && this.engine) void this.openLink(link); else { this.cancelLineEdit(); this.selectedId.set(null); } };
  navigate(page: WorkspacePage, event?: Event): void {
    if (event instanceof MouseEvent && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) return;
    event?.preventDefault();
    if (this.lineEdit() && page !== 'carte') { this.lineEditError.set('Enregistrez ou annulez la modification avant de changer de page.'); return; }
    ++this.linkRequest; this.pendingPrivateLink = undefined; this.page.set(page);
    const url = new URL(location.href); url.searchParams.set('page', page);
    history.pushState(null, '', url);
    requestAnimationFrame(() => { document.querySelector<HTMLElement>('#page-title')?.focus(); window.dispatchEvent(new Event('resize')); });
  }
  readonly text = fr;
  world = createDemoWorld();
  readonly accounts = inject(AccountsClient);
  readonly accountOpen = signal(location.hash.startsWith('#invite=') || location.hash.startsWith('#setup='));
  readonly personal = signal(false);
  private readonly initialLink = parseMapLink(location.pathname);
  private pendingPrivateLink?: MapLink;
  private linkRequest = 0;
  readonly linkMessage = signal('');
  readonly publicCatalog = this.mode === 'viewer' && new URLSearchParams(location.search).get('catalogue') === '1';
  readonly mapOnly = this.mode === 'viewer' && !this.publicCatalog && new URLSearchParams(location.search).get('controls') === '0';
  private readonly publicSlug = this.mode === 'viewer' && !this.publicCatalog && new URLSearchParams(location.search).has('world') ? new URLSearchParams(location.search).get('world') ?? '' : null;
  readonly publicStatus = signal<'sample' | 'loading' | 'ready' | 'error'>(this.publicSlug !== null || (this.mode === 'viewer' && this.initialLink) ? 'loading' : 'sample');
  readonly categories = publicationCategories;
  readonly categoryNames = { places: 'Lieux', labels: 'Textes', roads: 'Routes et autres tracés', rivers: 'Rivières', territories: 'Territoires', images: 'Repères illustrés et copies PNG' };
  private readonly startOnGlobe = this.mode === 'viewer' && new URLSearchParams(location.search).get('view') === 'globe';
  readonly compactLink = signal(false);
  readonly globeLink = signal(false);
  consultationLink(): string {
    const url = new URL(this.publicationUrl());
    if (this.compactLink()) url.searchParams.set('controls', '0');
    if (this.globeLink()) url.searchParams.set('view', 'globe');
    return url.href;
  }
  readonly publicationUrl = signal('');
  readonly publicationMessage = signal('');
  readonly unpublishConfirm = signal(false);
  private viewerUrl(slug: string): string { const url = new URL('/viewer/', location.origin); url.searchParams.set('world', slug); return url.toString(); }
  private async refreshPublicationUrl(slug: string, worldId: string): Promise<void> {
    try {
      const keys = await this.accounts.request<LinkKeys>('/links/public/worlds/' + encodeURIComponent(slug),{},false);
      if (this.world.id === worldId && (this.world.status === 'public' || this.world.status === 'unlisted')) this.publicationUrl.set(location.origin + formatMapLink(keys,undefined,'viewer'));
    } catch { /* Les anciennes adresses restent valides si la nouvelle est indisponible. */ }
  }

  async publishWorld(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.personal() || this.role !== 'owner' || this.pointBusy()) return;
    const fields = new FormData(event.target as HTMLFormElement); const worldId = this.world.id; const revision = this.world.revision;
    const layerIds = fields.getAll('layerId').map(value => String(value));
    const categories = fields.getAll('category');
    if (!categories.length) { this.publicationMessage.set('Choisissez au moins une catégorie.'); return; }
    if (!layerIds.length || layerIds.length > 100) { this.publicationMessage.set('Choisissez de 1 à 100 calques à publier.'); return; }
    this.pointBusy.set(true); this.publicationMessage.set('');
    try {
      const result = await this.accounts.request<{ slug: string; revision: number; visibility: 'public' | 'unlisted' }>('/worlds/' + worldId + '/publication', { method: 'POST', body: JSON.stringify({ revision, visibility: fields.get('visibility'), layerIds, categories }) });
      if (!this.personal() || this.world.id !== worldId || !this.accounts.user()) return;
      this.world = { ...this.world, status: result.visibility }; this.publicationUrl.set(this.viewerUrl(result.slug)); void this.refreshPublicationUrl(result.slug,worldId);
      this.unpublishConfirm.set(false); this.publicationMessage.set('Révision ' + result.revision + ' publiée.');
    } catch (error) { this.publicationMessage.set(error instanceof Error ? error.message : 'Publication impossible.'); }
    finally { this.pointBusy.set(false); }
  }
  async unpublishWorld(): Promise<void> {
    if (!this.unpublishConfirm() || !this.personal() || this.role !== 'owner' || this.pointBusy()) return;
    const worldId = this.world.id; this.pointBusy.set(true); this.publicationMessage.set('');
    try {
      await this.accounts.request<void>('/worlds/' + worldId + '/publication', { method: 'DELETE' });
      if (!this.personal() || this.world.id !== worldId || !this.accounts.user()) return;
      this.world = { ...this.world, status: 'draft' }; this.publicationUrl.set(''); this.unpublishConfirm.set(false); this.publicationMessage.set('Publication retirée.');
    } catch (error) { this.publicationMessage.set(error instanceof Error ? error.message : 'Retrait impossible.'); }
    finally { this.pointBusy.set(false); }
  }
  gridOptions: GridOptions = { ...DEFAULT_GRID };
  readonly gridInfo = signal<GridStats | null>(null);
  readonly tileMessage = signal('');
  private readonly tileCache = new TileCache(indexedTiles);
  private tileTimer?: ReturnType<typeof setTimeout>;
  private tileAbort?: AbortController;
  private tileKey = '';
  private tileRequest = 0;
  readonly moreTiles = signal<TilePage | null>(null);
  loadMoreTiles(): void {
    const page = this.moreTiles();
    if (!page || !this.isCurrentWorldAccount()) return;
    this.moreTiles.set(null);
    void this.loadTiles(page.remaining, ++this.tileRequest, page);
  }
  private cancelTiles(clearCache = false): void {
    clearTimeout(this.tileTimer);
    this.tileAbort?.abort();
    ++this.tileRequest;
    this.tileKey = '';
    this.moreTiles.set(null);
    if (clearCache) this.tileCache.clear();
  }
  readonly currentScale = signal(0);
  readonly printWidthCm = signal(0);
  formatScale(value: number): string { return Math.round(value).toLocaleString('fr-FR'); }
  applyScale(event: Event): void {
    event.preventDefault();
    this.engine?.setScale(Number(new FormData(event.target as HTMLFormElement).get('denominator')));
  }
  formatKm(value: number): string { return value.toLocaleString('fr-FR', { maximumFractionDigits: 2 }); }
  applyGrid(event: Event): void {
    event.preventDefault(); const fields = new FormData(event.target as HTMLFormElement);
    this.gridOptions = { enabled: fields.has('enabled'), widthKm: Number(fields.get('widthKm')), heightKm: Number(fields.get('heightKm')) };
    this.engine?.setGrid(this.gridOptions, this.gridChanged);
  }
  zoomToGrid(): void { this.engine?.zoomToGrid(); }
  private readonly gridChanged = (stats: GridStats, view: GridView, regions: GridView[] = [view]): void => {
    this.gridInfo.set(stats);
    this.currentScale.set(scaleDenominator(this.world.radiusKm, view.pixelsPerDegree));
    this.printWidthCm.set(this.host.nativeElement.clientWidth * 2.54 / 96);
    const bounds = regions.map(region => ({ west: Math.max(-180,region.west), east: Math.min(180,region.east), south: Math.max(-90,region.south), north: Math.min(90,region.north), detailKm: Math.max(stats.widthKm,stats.heightKm) })).filter(region => region.west < region.east && region.south < region.north);
    if (!bounds.length) { this.cancelTiles(); return; }
    const key = this.view() + ':' + this.world.id + ':' + this.world.revision + ':' + JSON.stringify(this.layerVisibility()) + ':' + JSON.stringify(bounds);
    if (key === this.tileKey) return;
    this.moreTiles.set(null);
    this.tileKey = key; const request = ++this.tileRequest;
    clearTimeout(this.tileTimer); this.tileAbort?.abort();
    this.tileTimer = setTimeout(() => { void this.loadTiles(bounds,request); }, 180);
  };
  private async loadTiles(bounds: TileRegion[], request: number, previous?: TilePage): Promise<void> {
    if (!this.personal()) { this.tileMessage.set(this.publicStatus() === 'ready' ? 'Carte publiée · révision ' + this.world.revision : 'Démonstration locale · objets intégrés.'); return; }
    const accountId = this.worldAccountId;
    if (!accountId || !this.isCurrentWorldAccount()) return;
    const worldId = this.world.id; const revision = this.world.revision; const mode = this.view();
    const abort = new AbortController(); this.tileAbort = abort; this.tileMessage.set('Chargement des détails…');
    const current = () => !abort.signal.aborted && request === this.tileRequest && this.world.id === worldId &&
      this.worldAccountId === accountId && this.isCurrentWorldAccount() && this.view() === mode;
    const path = '/worlds/' + worldId;
    const options = { signal: abort.signal, cache: 'no-store' as const };
    try {
      const queries = bounds.map(region => new URLSearchParams(Object.entries(region).map(([key,value]) => [key,String(value)])).toString());
      const results = await this.tileCache.load({ accountId, worldId, revision }, queries, abort.signal,
        query => this.accounts.request<TileResponse>(path + '/tiles?' + query, options),
        async () => {
          const access = await this.accounts.request<WorldAccess>(path + '?summary=1', options);
          if (access.world.id !== worldId) throw new Error('Monde inattendu.');
          if (current()) this.role = access.role;
          return access.world.revision;
        });
      if (!current()) return;
      if (!results || this.world.revision !== revision) { this.tileMessage.set('Le monde a changé : rechargez-le pour consulter les détails.'); return; }
      const page = appendTiles(bounds, results, previous);
      const objects = page.objects;
      if (this.objectsPartial()) {
        const selected = this.world.objects.find(item => item.id === this.selectedId());
        this.world = { ...this.world, objects: selected && !objects.some(item => item.id === selected.id) ? [...objects, selected] : objects };
      }
      this.engine?.setVisibleObjects(objects);
      this.scheduleMarkerImages(objects);
      if (!current()) return;
      this.moreTiles.set(page.remaining.length ? page : null);
      const detail = page.remaining.length ? ' · détails supplémentaires disponibles' :
        page.reduced ? ' · zoomez pour davantage de détails' : ' dans cette zone';
      this.tileMessage.set(objects.length + ' objet(s) chargé(s)' + detail);
    } catch (error) {
      if (!current()) return;
      if (error instanceof AccountRequestError && [401, 403, 404].includes(error.status)) {
        void indexedTiles.purge();
        this.closePrivateWorld();
        this.linkMessage.set('Accès au monde indisponible.');
      } else {
        if (previous) this.moreTiles.set(previous);
        else this.cancelTiles(true);
        this.tileMessage.set('Détails indisponibles. La scène déjà chargée reste visible.');
      }
    }
  }
  readonly layerDeleteConfirm = signal<string | null>(null);
  layerHasObjects(id: string): boolean { return this.world.objects.some(object => object.layerId === id); }
  layerLocked(id: string): boolean { return this.world.layers.find(layer => layer.id === id)?.locked !== false; }
  async createLayer(event: Event): Promise<void> {
    event.preventDefault(); const form = event.target as HTMLFormElement;
    if (await this.changeLayer('POST', '', { name: new FormData(form).get('name') })) form.reset();
  }
  async saveLayer(event: Event, id: string): Promise<void> {
    event.preventDefault(); const fields = new FormData(event.target as HTMLFormElement);
    await this.changeLayer('PATCH', id, { name: fields.get('name'), opacity: Number(fields.get('opacity')) / 100, locked: fields.has('locked') });
  }
  async moveLayer(id: string, direction: -1 | 1): Promise<void> {
    const layerIds = this.world.layers.map(layer => layer.id);
    const index = layerIds.indexOf(id); const next = index + direction;
    if (index < 0 || next < 0 || next >= layerIds.length) return;
    [layerIds[index],layerIds[next]] = [layerIds[next]!,layerIds[index]!];
    await this.changeLayer('PUT', 'order', { layerIds });
  }
  async deleteLayer(id: string): Promise<void> { if (this.layerDeleteConfirm() === id) await this.changeLayer('DELETE', id, {}); }
  private async changeLayer(method: string, id: string, data: Record<string, unknown>, replay?: 'undo' | 'redo'): Promise<boolean> {
    if (this.pointBusy() || !this.personal() || this.role === 'viewer') return false;
    const { id: worldId, revision, layers: before } = this.world;
    const account = this.accounts.user()?.id;
    if (!account) return false;
    this.pointBusy.set(true); this.pointMessage.set('');
    try {
      const access = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/layers' + (id ? '/' + id : ''), {
        method, body: JSON.stringify({ ...data, revision }),
      });
      if (!this.personal() || this.world.id !== worldId || this.accounts.user()?.id !== account) return false;
      const saved = worldSchema.parse(access.world);
      if (this.world.revision !== revision || saved.id !== worldId || saved.revision !== revision + 1 || access.objectsComplete === false) {
        this.clearHistory();
        throw new Error('Le monde a changé. Rechargez-le avant de continuer.');
      }
      // Le serveur renvoie la scène complète en une seule mutation, y compris pour un monde ouvert à la demande.
      this.cancelTiles(true);
      this.world = saved;
      this.objectsPartial.set(false);
      this.layerDeleteConfirm.set(null);
      this.syncScene();
      if (replay) {
        this.history.accept(replay);
        this.refreshHistory();
      } else if (method === 'POST') {
        const ids = new Set(before.map(layer => layer.id));
        const added = saved.layers.filter(layer => !ids.has(layer.id));
        if (added.length === 1) this.recordHistory({ type: 'layer-presence', id: added[0]!.id, created: true });
        else this.clearHistory();
      } else if (method === 'DELETE') {
        this.recordHistory({ type: 'layer-presence', id, created: false });
      } else if (id === 'order') {
        this.recordHistory({ type: 'layer-order', before: before.map(layer => layer.id), after: saved.layers.map(layer => layer.id) });
      } else {
        const previous = before.find(layer => layer.id === id);
        const current = saved.layers.find(layer => layer.id === id);
        if (previous && current) this.recordHistory({ type: 'layer-settings', id, before: layerSettings(previous), after: layerSettings(current) });
        else this.clearHistory();
      }
      this.pointMessage.set(replay === 'undo' ? 'Action annulée.' : replay === 'redo' ? 'Action rétablie.' : 'Calques enregistrés.');
      return true;
    } catch (error) {
      this.pointMessage.set(error instanceof Error ? error.message : 'Modification du calque impossible.');
      return false;
    } finally { this.pointBusy.set(false); }
  }
  /** Les clés de l’URL masquent les noms ; les droits restent contrôlés par le serveur. */
  private async updateAddress(objectId: string | null, replace = false): Promise<void> {
    if (this.page() !== 'carte' || (!this.personal() && this.publicStatus() !== 'ready')) return;
    const worldId = this.world.id; const object = objectId ? this.world.objects.find(item => item.id === objectId) : undefined;
    if (objectId && !object) return;
    const request = ++this.linkRequest;
    try {
      const root = this.personal() ? '/links/private/worlds/' + worldId : '/links/public/worlds/' + encodeURIComponent(this.world.slug);
      const keys = await this.accounts.request<LinkKeys>(root + (object ? '/objects/' + object.id : ''), {}, this.personal());
      if (request !== this.linkRequest || this.world.id !== worldId || this.selectedId() !== objectId || this.page() !== 'carte') return;
      const options = new URLSearchParams();
      if (this.mapOnly) options.set('controls', '0');
      if (this.startOnGlobe) options.set('view', 'globe');
      const path = formatMapLink(keys, object, this.mode) + (options.size ? '?' + options : '');
      if (location.pathname + location.search !== path) history[replace ? 'replaceState' : 'pushState'](null,'',path);
      if (this.lineEdit()) this.editAddress = location.href;
      this.linkMessage.set('');
    } catch { if (request === this.linkRequest) this.linkMessage.set('Adresse du monde indisponible pour le moment.'); }
  }
  private async openLink(link: MapLink): Promise<void> {
    const request = ++this.linkRequest; this.linkMessage.set('');
    if (this.mode === 'editor' && !this.accounts.user()) {
      this.pendingPrivateLink = link; this.accountOpen.set(true); this.linkMessage.set('Connectez-vous pour ouvrir ce monde privé.'); return;
    }
    try {
      const root = this.mode === 'editor' ? '/links/private/resolve/' : '/links/public/resolve/';
      const path = root + link.ownerKey + '/' + link.worldKey + (link.objectKey ? '/' + link.objectKey : '');
      if (this.mode === 'viewer') {
        this.publicStatus.set('loading');
        const result = await this.accounts.request<{ world: World; object?: MapObject }>(path,{},false);
        if (request !== this.linkRequest) return;
        const world = this.readPublicWorld(result.world); const object = result.object ? world.objects.find(item => item.id === result.object!.id) : undefined;
        if (link.objectKey && (!object || objectLinkType(object) !== link.type)) throw new Error('Lien invalide.');
        this.world = world; this.publicStatus.set('ready'); this.layerVisibility.set({}); this.syncScene(); this.toolsExpanded.set(false); this.selectedId.set(object?.id ?? null);
        if (object) this.focusLinkedObject(object);
      } else {
        const result = await this.accounts.request<WorldAccess>(path);
        if (request !== this.linkRequest || !this.accounts.user()) return;
        const object = link.objectKey ? result.world.objects[0] : undefined;
        if (link.objectKey && (!object || objectLinkType(object) !== link.type)) throw new Error('Lien invalide.');
        this.openWorld(result,true); this.toolsExpanded.set(false); this.selectedId.set(object?.id ?? null);
        if (object) this.focusLinkedObject(object);
      }
    } catch {
      if (request !== this.linkRequest) return;
      if (this.mode === 'viewer') this.publicStatus.set('error');
      else this.linkMessage.set('Ce lien est introuvable ou vous n’avez pas accès à ce monde.');
    }
  }
  private focusLinkedObject(object: MapObject): void {
    this.focusGeometry(object.geometry);
    this.revealSelected(object.id);
  }
  private focusGeometry(geometry: MapObject['geometry']): void {
    // Un sommet réel reste sur le contour même si celui-ci traverse l’antiméridien.
    const point = geometry.type === 'Point' ? geometry.coordinates : geometry.type === 'LineString' ? geometry.coordinates[0] : geometry.type === 'Polygon' ? geometry.coordinates[0]?.[0] : geometry.coordinates[0]?.[0]?.[0];
    if (point) this.engine?.focus(point);
  }
  closeSelected(): void { this.cancelLineEdit(); this.selectedId.set(null); void this.updateAddress(null); }
  private readonly history = new PointHistory();
  readonly historyState = signal({ undo: false, redo: false });
  private refreshHistory(): void { this.historyState.set({ undo: this.history.canUndo, redo: this.history.canRedo }); }
  private clearHistory(): void { this.history.clear(); this.refreshHistory(); }
  private recordHistory(change: HistoryChange): void { this.history.record(change); this.refreshHistory(); }
  private validateMovedObject(access: WorldAccess, worldId: string, objectId: string, layerId: string, revision: number): void {
    const world = worldSchema.parse(access.world);
    if (world.id !== worldId || world.revision !== revision + 1 || access.objectsComplete !== false ||
        world.objects.length !== 1 || world.objects[0]?.id !== objectId || world.objects[0]?.layerId !== layerId) {
      this.clearHistory(); throw new Error('Réponse inattendue. Rechargez le monde avant de continuer.');
    }
  }
  async moveObjectLayer(event: Event, object: MapObject): Promise<void> {
    event.preventDefault();
    if (this.pointBusy() || !this.personal() || this.role === 'viewer' || this.lineEdit() || this.selectedId() !== object.id) return;
    const target = String(new FormData(event.target as HTMLFormElement).get('layerId') ?? '');
    if (target === object.layerId) { this.pointMessage.set('Cet objet est déjà dans ce calque.'); return; }
    if (this.layerLocked(object.layerId) || this.layerLocked(target)) { this.pointMessage.set('Déverrouillez les deux calques avant de déplacer cet objet.'); return; }
    const worldId = this.world.id; const revision = this.world.revision; this.pointBusy.set(true); this.pointMessage.set('');
    try {
      const result = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/objects/' + object.id + '/layer', { method: 'PATCH', body: JSON.stringify({ revision, layerId: target }) });
      if (!this.personal() || this.world.id !== worldId || !this.accounts.user()) return;
      if (this.world.revision !== revision) { this.clearHistory(); throw new Error('Le monde a changé. Rechargez-le avant de continuer.'); }
      this.validateMovedObject(result, worldId, object.id, target, revision);
      this.applyObjectResult(result, object.id, revision);
      this.recordHistory({ type: 'move-layer', objectId: object.id, beforeLayerId: object.layerId, afterLayerId: target });
      this.pointMessage.set('Objet déplacé vers le calque choisi.');
    } catch (error) { this.pointMessage.set(error instanceof Error ? error.message : 'Déplacement impossible.'); }
    finally { this.pointBusy.set(false); }
  }
  async applyHistory(direction: 'undo' | 'redo'): Promise<void> {
    if (this.pointBusy() || !this.personal() || this.role === 'viewer') return;
    const change = this.history.peek(direction); if (!change) return;
    if ('type' in change && change.type !== 'move-layer') {
      const undo = direction === 'undo';
      if (change.type === 'layer-order') {
        await this.changeLayer('PUT', 'order', { layerIds: undo ? change.before : change.after }, direction);
      } else if (change.type === 'layer-settings') {
        await this.changeLayer('PATCH', change.id, undo ? change.before : change.after, direction);
      } else {
        // La restauration reprend le même identifiant pour les actions suivantes.
        await this.changeLayer(change.created === undo ? 'DELETE' : 'PUT', change.id, {}, direction);
      }
      return;
    }
    const worldId = this.world.id; const previousRevision = this.world.revision;
    this.pointBusy.set(true); this.pointMessage.set('');
    try {
      if ('type' in change) {
        const layerId = direction === 'undo' ? change.beforeLayerId : change.afterLayerId;
        const result = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/objects/' + change.objectId + '/layer', { method: 'PATCH', body: JSON.stringify({ revision: previousRevision, layerId }) });
        if (!this.personal() || this.world.id !== worldId || !this.accounts.user()) return;
        if (this.world.revision !== previousRevision) { this.clearHistory(); throw new Error('Le monde a changé. Rechargez-le avant de continuer.'); }
        this.validateMovedObject(result, worldId, change.objectId, layerId, previousRevision);
        this.applyObjectResult(result, change.objectId, previousRevision);
      } else {
        const target = direction === 'undo' ? change.before : change.after;
        const pointId = (change.before ?? change.after)!.id;
        const result = await this.accounts.request<WorldAccess>('/worlds/' + worldId + ((change.before ?? change.after)!.geometry.type === 'LineString' ? '/lines/' : (change.before ?? change.after)!.geometry.type === 'Polygon' ? '/areas/' : '/points/') + pointId + '?compact=1', { method: target ? 'PUT' : 'DELETE', body: JSON.stringify({ revision: previousRevision, ...(target ? { point: target } : {}) }) });
        if (!this.personal() || this.world.id !== worldId || !this.accounts.user()) return;
        this.applyObjectResult(result, pointId, previousRevision); this.deleteConfirm.set(null);
        if (!target && this.selectedId() === pointId) { this.selectedId.set(null); void this.updateAddress(null); }
      }
      if (this.world.revision === previousRevision + 1) { this.history.accept(direction); this.refreshHistory(); } else this.clearHistory();
      this.pointMessage.set(direction === 'undo' ? 'Action annulée.' : 'Action rétablie.');
    } catch (error) { this.pointMessage.set(error instanceof Error ? error.message : 'Action impossible.'); }
    finally { this.pointBusy.set(false); }
  }
  private readonly historyShortcut = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || !(event.ctrlKey || event.metaKey)) return;
    if (this.mode !== 'editor' || this.page() !== 'carte' || this.accountOpen() || !this.personal() || this.role === 'viewer' || this.pointBusy() || this.placingPoint() || this.drawingLine() || this.drawingArea() || this.drawingHole() || this.lineEdit()) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || !!target.closest('input, textarea, select, [contenteditable="true"], dialog'))) return;
    const key = event.key.toLowerCase();
    const direction = key === 'z' ? (event.shiftKey ? 'redo' : 'undo') : key === 'y' && !event.shiftKey ? 'redo' : undefined;
    if (!direction || !this.historyState()[direction]) return;
    event.preventDefault(); void this.applyHistory(direction);
  };
  readonly selectedId = signal<string | null>(null);
  readonly toolsExpanded = signal(false);
  private revealSelected(id: string): void {
    requestAnimationFrame(() => {
      if (this.selectedId() !== id || this.page() !== 'carte') return;
      const panel = this.selectedPanel?.nativeElement; const sidebar = panel?.closest<HTMLElement>('.sidebar');
      if (!panel || !sidebar) return;
      const bounds = panel.getBoundingClientRect(); const container = sidebar.getBoundingClientRect();
      if (bounds.top < container.top || bounds.bottom > container.bottom) sidebar.scrollTop += bounds.top - container.top - 8;
    });
  }

  readonly deleteConfirm = signal<string | null>(null);
  selectedObject(): MapObject | undefined {
    const id = this.selectedId(); const edit = this.lineEdit();
    return this.world.objects.find(object => object.id === id) ?? (edit?.object.id === id ? edit.object : undefined);
  }
  locateObject(object: MapObject): void {
    const id = object.id;
    if (!this.world.objects.some(item => item.id === id)) { this.world = { ...this.world, objects: [...this.world.objects,object] }; this.syncScene(); }
    if (object.geometry.type !== 'Point' && object.geometry.type !== 'LineString' && object.geometry.type !== 'Polygon') return;
    if (this.selectedId() !== id) { this.cancelLineEdit(); }
    this.deleteConfirm.set(null); this.toolsExpanded.set(false); this.selectedId.set(id);
    this.layerVisibility.update(values => ({ ...values, [object.layerId]: true }));
    this.engine?.setLayerVisible(object.layerId, true);
    this.navigate('carte'); this.revealSelected(id); void this.updateAddress(id);
    requestAnimationFrame(() => { if (this.selectedId() === id) this.focusGeometry(object.geometry); });
  }
  readonly pointBusy = signal(false);
  readonly pointMessage = signal('');
  role: WorldAccess['role'] = 'viewer';
  private worldAccountId?: string;

  // Un monde ouvert appartient à la session qui l’a chargé, même si le cookie change dans un autre onglet.
  private isCurrentWorldAccount(): boolean {
    return this.personal() && !!this.worldAccountId && this.worldAccountId === this.accounts.user()?.id;
  }

  private closePrivateWorld(): void {
    ++this.linkRequest;
    this.pendingPrivateLink = undefined;
    this.cancelTiles(true);
    this.resetMarkerAssets();
    this.cancelLine();
    this.cancelArea();
    this.placingPoint.set(false);
    this.cancelLineEdit();
    this.clearHistory();
    this.selectedId.set(null);
    this.personal.set(false);
    this.worldAccountId = undefined;
    this.objectsPartial.set(false);
    this.world = createDemoWorld();
    this.role = 'viewer';
    this.layerVisibility.set({});
    this.syncScene();
    this.pointMessage.set('');
  }

  constructor() {
    window.addEventListener('popstate', this.onPopState);
    effect(() => {
      const user = this.accounts.user();
      if (this.personal() && this.worldAccountId !== user?.id) this.closePrivateWorld();
      if (user && this.pendingPrivateLink && this.engine) {
        const link = this.pendingPrivateLink;
        this.pendingPrivateLink = undefined;
        queueMicrotask(() => { void this.openLink(link); });
      }
    });
  }
  openWorld(access: WorldAccess, preserveAddress = false): void {
    this.placingPoint.set(false); this.cancelLine(); this.cancelArea(); this.cancelLineEdit();
    const accountId = this.accounts.user()?.id;
    if (!accountId) return;
    this.worldAccountId = accountId;
    this.resetMarkerAssets();
    this.cancelTiles(true);
    this.objectsPartial.set(access.objectsComplete === false);
    this.objectCount.set(access.objectCount ?? null);
    this.clearHistory(); this.selectedId.set(null); this.world = worldSchema.parse(access.world); this.role = access.role;
    this.publicationUrl.set(this.world.status === 'public' || this.world.status === 'unlisted' ? this.viewerUrl(this.world.slug) : ''); this.publicationMessage.set(''); this.unpublishConfirm.set(false); this.exportJsonMessage.set('');
    if (this.world.status === 'public' || this.world.status === 'unlisted') void this.refreshPublicationUrl(this.world.slug,this.world.id);
    if (preserveAddress) this.page.set(this.readPage()); else this.navigate('carte'); this.personal.set(true); this.layerVisibility.set({});
    this.syncScene(); this.engine?.reset(); this.accountOpen.set(false); this.pointMessage.set('');
    if (!preserveAddress) void this.updateAddress(null);
  }
  async reloadWorld(): Promise<void> {
    const worldId = this.world.id;
    const accountId = this.worldAccountId;
    if (!this.isCurrentWorldAccount()) return;
    this.pointBusy.set(true);
    try {
      const access = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '?summary=1');
      if (!this.isCurrentWorldAccount() || this.worldAccountId !== accountId || this.world.id !== worldId) return;
      if (access.world.id !== worldId) throw new Error('Monde inattendu.');
      // Seules les créations peuvent être reprises sans écraser un objet modifié entre-temps.
      const line = this.linePoints();
      const area = this.areaPoints();
      this.openWorld(access);
      if (access.role !== 'viewer' && (line.length || area.length)) {
        if (line.length) {
          this.startLine();
          this.linePoints.set(line);
          this.engine?.setDraftLine(line);
        } else {
          this.startArea();
          this.areaPoints.set(area);
          this.showAreaDraft();
        }
        this.pointMessage.set('Dessin conservé. Vérifiez le calque avant de l’enregistrer.');
      }
    } catch (error) {
      if (this.isCurrentWorldAccount() && this.worldAccountId === accountId) this.pointMessage.set(error instanceof Error ? error.message : 'Rechargement impossible.');
    } finally { this.pointBusy.set(false); }
  }
  async addPoint(event: Event): Promise<void> {
    event.preventDefault(); if (this.pointBusy() || !this.personal() || this.role === 'viewer') return;
    const form = event.target as HTMLFormElement; const fields = new FormData(form); const worldId = this.world.id; const previousRevision = this.world.revision;
    if (this.pointKind() === 'image_marker' && (this.markerAssetsLoading() || !this.markerAssets().some(asset => asset.id === fields.get('assetId')))) { this.pointMessage.set('Choisissez une image disponible dans ce monde.'); return; }
    const existingIds = new Set(this.world.objects.map(object => object.id));
    this.pointBusy.set(true); this.pointMessage.set('');
    try {
      const result = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/points?compact=1', { method: 'POST', body: JSON.stringify({ name: fields.get('name'), longitude: Number(fields.get('longitude')), latitude: Number(fields.get('latitude')), revision: this.world.revision, layerId: fields.get('layerId'), ...(this.pointKind() === 'label' ? { kind: 'label', color: fields.get('color') } : this.pointKind() === 'image_marker' ? { kind: 'image_marker', assetId: fields.get('assetId') } : {}) }) });
      if (this.personal() && this.world.id === worldId && this.accounts.user()) { const saved = worldSchema.parse(result.world); const added = saved.objects.filter(object => !existingIds.has(object.id)); if (added.length !== 1) throw new Error('Réponse de création invalide. Rechargez le monde.'); this.applyObjectResult(result, added[0]!.id, previousRevision); if (added.length === 1 && this.world.revision === previousRevision + 1) this.recordHistory({ before: null, after: added[0]! }); else this.clearHistory(); const isLabel = added[0]!.kind === 'label'; form.reset(); this.pointKind.set('city'); this.placingPoint.set(false); this.pointMessage.set(isLabel ? 'Texte enregistré.' : added[0]!.kind === 'image_marker' ? 'Repère illustré enregistré.' : 'Lieu enregistré.'); }
    } catch (error) { this.pointMessage.set(error instanceof Error ? error.message : 'Enregistrement impossible.'); }
    finally { this.pointBusy.set(false); }
  }
  async updatePoint(event: Event): Promise<void> {
    event.preventDefault(); const fields = new FormData(event.target as HTMLFormElement);
    await this.changePoint({ name: fields.get('name'), longitude: Number(fields.get('longitude')), latitude: Number(fields.get('latitude')), ...(this.selectedObject()?.kind === 'label' ? { color: fields.get('color') } : {}) });
  }
  async deletePoint(): Promise<void> {
    if (this.deleteConfirm() !== this.selectedId()) return;
    await this.changePoint();
  }
  private async changePoint(update?: { name: FormDataEntryValue | null; longitude: number; latitude: number; color?: FormDataEntryValue | null }): Promise<void> {
    const id = this.selectedId(); const worldId = this.world.id; const previousRevision = this.world.revision;
    const before = this.world.objects.find(object => object.id === id);
    if (!id || !this.personal() || this.role === 'viewer' || this.pointBusy()) return;
    this.pointBusy.set(true); this.pointMessage.set('');
    try {
      const result = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/points/' + id + '?compact=1', { method: update ? 'PATCH' : 'DELETE', body: JSON.stringify({ ...update, revision: this.world.revision }) });
      if (this.personal() && this.world.id === worldId && this.accounts.user()) {
        this.applyObjectResult(result, id, previousRevision); this.deleteConfirm.set(null);
        if (before && this.world.revision === previousRevision + 1) this.recordHistory({ before, after: this.world.objects.find(object => object.id === id) ?? null }); else this.clearHistory();
        if (!update) { if (this.selectedId() === id) { this.selectedId.set(null); void this.updateAddress(null); } this.pointMessage.set(before?.kind === 'label' ? 'Texte supprimé.' : 'Lieu supprimé.'); }
        else { this.pointMessage.set(before?.kind === 'label' ? 'Texte modifié.' : 'Lieu modifié.'); if (this.selectedId() === id) this.engine?.focus([update.longitude, update.latitude]); }
      }
    } catch (error) { this.pointMessage.set(error instanceof Error ? error.message : 'Modification impossible.'); }
    finally { this.pointBusy.set(false); }
  }
  private applyObjectResult(access: WorldAccess, id: string, revision: number): void {
    const world = worldSchema.parse(access.world);
    if (world.id !== this.world.id || this.world.revision !== revision || world.revision !== revision + 1) {
      this.clearHistory(); throw new Error('Le monde a changé. Rechargez-le avant de continuer.');
    }
    this.cancelTiles(true);
    if (access.objectsComplete === false) {
      this.world = { ...world, objects: [...this.world.objects.filter(object => object.id !== id), ...world.objects] };
    } else { this.world = world; this.objectsPartial.set(false); }
    this.objectCount.set(access.objectCount ?? null);
    this.syncScene();
  }
  @ViewChild('lineCoordinates') private lineCoordinates?: ElementRef<HTMLTextAreaElement>;
  @ViewChild('areaHoles') private areaHoles?: ElementRef<HTMLTextAreaElement>;
  private editAddress = '';
  readonly lineEdit = signal<{ object: MapObject; revision: number } | null>(null);
  readonly lineEditError = signal('');
  formatLineCoordinates(object: MapObject): string {
    return object.geometry.type === 'LineString' ? object.geometry.coordinates.map(([lon, lat]) => lon + ', ' + lat).join('\n') : '';
  }
  cancelLineEdit(): void {
    if (this.drawingHole()) this.cancelHole();
    this.engine?.setEditableVertices(null); this.lineEdit.set(null); this.editAddress = ''; this.lineEditError.set('');
  }
  private showEditableVertices(points: Coordinate[] | null): void {
    this.engine?.setEditableVertices(points, vertices => {
      const edit = this.lineEdit();
      if (!edit || edit.object.id !== this.selectedId()) return;
      const text = vertices.map(([lon, lat]) => lon + ', ' + lat).join('\n');
      if (edit.object.geometry.type === 'Polygon' && this.selectedRing() > 0) {
        const field = this.areaHoles?.nativeElement;
        if (!field) return;
        this.holeDeleteConfirm.set(null);
        const holes = holeBlocks(field.value);
        holes[this.selectedRing() - 1] = text;
        field.value = holes.join('\n\n');
      } else if (this.lineCoordinates) {
        this.lineCoordinates.nativeElement.value = text;
      }
    });
  }
  syncLineVertices(text: string): void {
    const edit = this.lineEdit(); if (!edit) return;
    const coordinates = parseVertices(text, 'line');
    if (!coordinates) { this.showEditableVertices(null); return; }
    const parsed = lineObjectSchema.safeParse({ ...edit.object, geometry: { type: 'LineString', coordinates } });
    this.showEditableVertices(parsed.success && parsed.data.geometry.type === 'LineString' ? parsed.data.geometry.coordinates : null);
  }
  async beginLineEdit(object: MapObject): Promise<void> {
    if (!this.personal() || this.role === 'viewer' || this.pointBusy() || object.geometry.type !== 'LineString') return;
    const worldId = this.world.id; const revision = this.world.revision; this.pointBusy.set(true); this.lineEditError.set(''); this.deleteConfirm.set(null);
    try {
      const access = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/objects/' + object.id);
      if (!this.personal() || !this.accounts.user() || this.world.id !== worldId || this.selectedId() !== object.id) return;
      const world = worldSchema.parse(access.world);
      if (world.revision !== revision || this.world.revision !== revision) throw new Error('Le monde a changé. Rechargez-le avant de modifier le tracé.');
      const full = world.objects.find(item => item.id === object.id && item.geometry.type === 'LineString');
      if (!full) throw new Error('Tracé introuvable.');
      if (full.geometry.type !== 'LineString') throw new Error('Tracé introuvable.');
      this.cancelLine(); this.cancelArea(); this.placingPoint.set(false); this.editAddress = location.href; this.lineEdit.set({ object: full, revision });
      this.showEditableVertices(full.geometry.coordinates);
    } catch (error) { this.lineEditError.set(error instanceof Error ? error.message : 'Chargement du tracé impossible.'); }
    finally { this.pointBusy.set(false); }
  }
  async updateLine(event: Event): Promise<void> {
    event.preventDefault();
    const edit = this.lineEdit();
    if (!edit || this.pointBusy() || !this.personal() || this.role === 'viewer' || this.selectedId() !== edit.object.id) return;
    if (edit.revision !== this.world.revision) { this.lineEditError.set('Le monde a changé. Rechargez-le avant de modifier le tracé.'); return; }
    const fields = new FormData(event.target as HTMLFormElement);
    const coordinates = parseVertices(String(fields.get('coordinates') ?? ''), 'line');
    if (!coordinates) {
      this.lineEditError.set('Indiquez 2 à 2 000 sommets, chacun sous la forme longitude, latitude.'); return;
    }
    const parsed = lineObjectSchema.safeParse({ ...edit.object, name: String(fields.get('name') ?? '').trim(), geometry: { type: 'LineString', coordinates } });
    if (!parsed.success) { this.lineEditError.set('Vérifiez le nom, les coordonnées et au moins deux sommets distincts.'); return; }
    const worldId = this.world.id; const revision = edit.revision; this.pointBusy.set(true); this.lineEditError.set('');
    this.engine?.setEditableVertices(null);
    try {
      const result = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/lines/' + edit.object.id + '?compact=1', { method: 'PUT', body: JSON.stringify({ revision, point: parsed.data }) });
      if (!this.personal() || !this.accounts.user() || this.world.id !== worldId) return;
      if (this.world.revision !== revision) { this.clearHistory(); throw new Error('Le monde a changé. Rechargez-le avant de continuer.'); }
      this.applyObjectResult(result, edit.object.id, revision); this.recordHistory({ before: edit.object, after: parsed.data });
      this.cancelLineEdit(); this.pointMessage.set('Tracé modifié.');
    } catch (error) { this.lineEditError.set(error instanceof Error ? error.message : 'Modification du tracé impossible.'); }
    finally { this.pointBusy.set(false); if (this.lineEdit() && this.lineCoordinates) this.syncLineVertices(this.lineCoordinates.nativeElement.value); }
  }
  readonly drawingHole = signal(false);
  readonly holePoints = signal<Coordinate[]>([]);
  startHole(): void {
    if (!this.lineEdit() || this.pointBusy()) return;
    this.holeDeleteConfirm.set(null);
    this.holePoints.set([]); this.drawingHole.set(true); this.engine?.setEditableVertices(null);
  }
  private showHoleDraft(): void {
    const points = this.holePoints(); this.engine?.setDraftLine(points.length >= 3 ? [...points, points[0]!] : points);
  }
  removeHoleVertex(): void { this.holePoints.update(points => points.slice(0, -1)); this.showHoleDraft(); }
  cancelHole(): void {
    if (!this.drawingHole()) return;
    this.drawingHole.set(false); this.holePoints.set([]); this.engine?.setDraftLine([]);
    if (this.lineCoordinates && this.lineEdit()?.object.geometry.type === 'Polygon') this.syncAreaVertices();
  }
  finishHole(): void {
    const points = this.holePoints(); const field = this.areaHoles?.nativeElement;
    if (!this.drawingHole() || points.length < 3 || !field) return;
    const previous = field.value.trim(); const hole = points.map(([lon, lat]) => lon + ', ' + lat).join('\n');
    field.value = previous ? previous + '\n\n' + hole : hole;
    this.cancelHole();
  }
  formatAreaCoordinates(object: MapObject): string {
    return object.geometry.type === 'Polygon' ? object.geometry.coordinates[0]!.slice(0, -1).map(([lon, lat]) => lon + ', ' + lat).join('\n') : '';
  }
  formatAreaHoles(object: MapObject): string {
    return object.geometry.type === 'Polygon' ? object.geometry.coordinates.slice(1).map(ring => ring.slice(0, -1).map(([lon, lat]) => lon + ', ' + lat).join('\n')).join('\n\n') : '';
  }
  readonly selectedRing = signal(0);
  readonly holeNumbers = signal<number[]>([]);
  readonly holeDeleteConfirm = signal<number | null>(null);
  removeSelectedHole(): void {
    const field = this.areaHoles?.nativeElement;
    const ring = this.selectedRing();
    if (!field || ring < 1 || ring !== this.holeDeleteConfirm() || this.drawingHole() || this.pointBusy()) return;
    const holes = holeBlocks(field.value);
    holes.splice(ring - 1, 1);
    field.value = holes.join('\n\n');
    this.syncAreaVertices();
  }
  syncAreaVertices(): void {
    this.holeDeleteConfirm.set(null);
    const holes = holeBlocks(this.areaHoles?.nativeElement.value ?? '');
    if (holes.length !== this.holeNumbers().length) {
      this.selectedRing.set(0);
      this.holeNumbers.set(holes.map((_, index) => index + 1));
    }
    if (this.drawingHole() || this.pointBusy()) return;
    const ring = this.selectedRing();
    const text = ring ? holes[ring - 1] : this.lineCoordinates?.nativeElement.value;
    const edit = this.lineEdit(); const points = parseVertices(text ?? '', 'ring');
    if (!edit || edit.object.geometry.type !== 'Polygon' || !points || points.length < 3) { this.showEditableVertices(null); return; }
    const parsed = areaObjectSchema.safeParse({ ...edit.object, geometry: { type: 'Polygon', coordinates: [[...points, points[0]]] } });
    this.showEditableVertices(parsed.success ? points : null);
  }
  async beginAreaEdit(object: MapObject): Promise<void> {
    if (!this.personal() || this.role === 'viewer' || this.pointBusy() || object.geometry.type !== 'Polygon') return;
    const worldId = this.world.id; const revision = this.world.revision; this.pointBusy.set(true); this.lineEditError.set(''); this.deleteConfirm.set(null);
    try {
      const access = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/objects/' + object.id);
      if (!this.personal() || !this.accounts.user() || this.world.id !== worldId || this.selectedId() !== object.id) return;
      const world = worldSchema.parse(access.world);
      if (world.revision !== revision || this.world.revision !== revision) throw new Error('Le monde a changé. Rechargez-le avant de modifier le territoire.');
      const full = world.objects.find(item => item.id === object.id && item.geometry.type === 'Polygon' && item.kind === 'territory');
      if (!full || full.geometry.type !== 'Polygon') throw new Error('Territoire introuvable.');
      if (!areaObjectSchema.safeParse(full).success) throw new Error('Ce contour ne peut pas encore être modifié.');
      this.cancelLine(); this.cancelArea(); this.placingPoint.set(false); this.editAddress = location.href; this.lineEdit.set({ object: full, revision });
      this.holeDeleteConfirm.set(null);
      this.selectedRing.set(0);
      this.holeNumbers.set(full.geometry.coordinates.slice(1).map((_, index) => index + 1));
      this.showEditableVertices(full.geometry.coordinates[0]!.slice(0, -1));
    } catch (error) { this.lineEditError.set(error instanceof Error ? error.message : 'Chargement du territoire impossible.'); }
    finally { this.pointBusy.set(false); }
  }
  async updateArea(event: Event): Promise<void> {
    event.preventDefault(); const edit = this.lineEdit();
    if (!edit || edit.object.geometry.type !== 'Polygon' || this.drawingHole() || this.pointBusy() || !this.personal() || this.role === 'viewer' || this.selectedId() !== edit.object.id) return;
    if (edit.revision !== this.world.revision) { this.lineEditError.set('Le monde a changé. Rechargez-le avant de modifier le territoire.'); return; }
    const fields = new FormData(event.target as HTMLFormElement); const points = parseVertices(String(fields.get('coordinates') ?? ''), 'ring');
    if (!points || points.length < 3) { this.lineEditError.set('Indiquez 3 à 2 000 sommets, chacun sous la forme longitude, latitude.'); return; }
    const holes: Coordinate[][] = [];
    for (const block of holeBlocks(String(fields.get('holes') ?? ''))) {
      const hole = parseVertices(block, 'ring');
      if (!hole || hole.length < 3) { this.lineEditError.set('Chaque trou doit contenir au moins trois sommets, un par ligne.'); return; }
      holes.push(hole);
    }
    const rings = [points, ...holes].map(ring => [...ring, ring[0]!]);
    const parsed = areaObjectSchema.safeParse({ ...edit.object, name: String(fields.get('name') ?? '').trim(), style: { ...edit.object.style, color: fields.get('color') }, geometry: { type: 'Polygon', coordinates: rings } });
    if (!parsed.success) { this.lineEditError.set(invalidTerritory); return; }
    const worldId = this.world.id; const revision = edit.revision; this.pointBusy.set(true); this.lineEditError.set(''); this.engine?.setEditableVertices(null);
    try {
      const result = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/areas/' + edit.object.id + '?compact=1', { method: 'PUT', body: JSON.stringify({ revision, point: parsed.data }) });
      if (!this.personal() || !this.accounts.user() || this.world.id !== worldId) return;
      if (this.world.revision !== revision) { this.clearHistory(); throw new Error('Le monde a changé. Rechargez-le avant de continuer.'); }
      this.applyObjectResult(result, edit.object.id, revision); this.recordHistory({ before: edit.object, after: parsed.data });
      this.cancelLineEdit(); this.pointMessage.set('Territoire modifié.');
    } catch (error) { this.lineEditError.set(error instanceof Error ? error.message : 'Modification du territoire impossible.'); }
    finally { this.pointBusy.set(false); if (this.lineEdit() && this.lineCoordinates) this.syncAreaVertices(); }
  }
  async deleteLine(): Promise<void> {
    const id = this.selectedId();
    if (!id || this.deleteConfirm() !== id || this.lineEdit() || this.pointBusy() || !this.personal() || this.role === 'viewer') return;
    const worldId = this.world.id; const revision = this.world.revision;
    this.pointBusy.set(true); this.lineEditError.set(''); this.pointMessage.set('');
    try {
      const access = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/objects/' + id);
      if (!this.personal() || !this.accounts.user() || this.world.id !== worldId || this.selectedId() !== id) return;
      const world = worldSchema.parse(access.world);
      if (world.id !== worldId || world.revision !== revision || this.world.revision !== revision) throw new Error('Le monde a changé. Rechargez-le avant de supprimer le tracé.');
      const before = world.objects.find(item => item.id === id && item.geometry.type === 'LineString');
      if (!before) throw new Error('Tracé introuvable.');
      const result = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/lines/' + id + '?compact=1', { method: 'DELETE', body: JSON.stringify({ revision }) });
      if (!this.personal() || !this.accounts.user() || this.world.id !== worldId) return;
      if (this.world.revision !== revision) { this.clearHistory(); throw new Error('Le monde a changé. Rechargez-le avant de continuer.'); }
      this.applyObjectResult(result, id, revision); this.recordHistory({ before, after: null });
      this.deleteConfirm.set(null); if (this.selectedId() === id) { this.selectedId.set(null); void this.updateAddress(null); }
      this.pointMessage.set('Tracé supprimé.');
    } catch (error) { this.lineEditError.set(error instanceof Error ? error.message : 'Suppression du tracé impossible.'); }
    finally { this.pointBusy.set(false); }
  }
  async deleteArea(): Promise<void> {
    const id = this.selectedId();
    if (!id || this.deleteConfirm() !== id || this.lineEdit() || this.pointBusy() || !this.personal() || this.role === 'viewer') return;
    const worldId = this.world.id; const revision = this.world.revision;
    this.pointBusy.set(true); this.lineEditError.set(''); this.pointMessage.set('');
    try {
      const access = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/objects/' + id);
      if (!this.personal() || !this.accounts.user() || this.world.id !== worldId || this.selectedId() !== id) return;
      const world = worldSchema.parse(access.world);
      if (world.id !== worldId || world.revision !== revision || this.world.revision !== revision) throw new Error('Le monde a changé. Rechargez-le avant de supprimer le territoire.');
      const before = world.objects.find(item => item.id === id && item.geometry.type === 'Polygon' && item.kind === 'territory');
      if (!before) throw new Error('Territoire introuvable.');
      if (!areaObjectSchema.safeParse(before).success) throw new Error('Ce territoire ne peut pas encore être supprimé avec annulation.');
      const result = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/areas/' + id + '?compact=1', { method: 'DELETE', body: JSON.stringify({ revision }) });
      if (!this.personal() || !this.accounts.user() || this.world.id !== worldId) return;
      if (this.world.revision !== revision) { this.clearHistory(); throw new Error('Le monde a changé. Rechargez-le avant de continuer.'); }
      this.applyObjectResult(result, id, revision); this.recordHistory({ before, after: null });
      this.deleteConfirm.set(null); if (this.selectedId() === id) { this.selectedId.set(null); void this.updateAddress(null); }
      this.pointMessage.set('Territoire supprimé.');
    } catch (error) { this.lineEditError.set(error instanceof Error ? error.message : 'Suppression du territoire impossible.'); }
    finally { this.pointBusy.set(false); }
  }
  readonly view = signal<ViewMode>('plane');
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly layerVisibility = signal<Record<string, boolean>>({});
  readonly printSize = signal<PageSize>('screen');
  readonly printLegend = signal(false);
  readonly exporting = signal(false);
  readonly exportMessage = signal('');
  readonly exportingJson = signal(false);
  readonly exportJsonMessage = signal('');
  readonly apiStatus = signal<'checking' | 'ready' | 'unavailable'>('checking');
  @ViewChild('pointForm') private pointForm?: ElementRef<HTMLFormElement>;
  readonly placingPoint = signal(false);
  readonly pointKind = signal<'city' | 'label' | 'image_marker'>('city');
  private readonly publishedImages = new Map<string, PublishedImage>();
  private readPublicWorld(value: unknown): World {
    const { images, ...world } = publishedWorldSchema.parse(value);
    this.resetMarkerImages();
    for (const image of images ?? []) this.publishedImages.set(image.id, image);
    return world;
  }
  private markerImageGeneration = 0;
  private markerImageAbort = new AbortController();
  private markerImageLoading = false;
  private markerImageUserId?: string;
  private markerImageWanted = new Set<string>();
  private readonly markerImageCache = new Map<string, HTMLCanvasElement>();
  private readonly markerImageFailures = new Map<string, number>();

  private resetMarkerImages(): void {
    // Les réponses de la génération précédente ne doivent plus alimenter la carte.
    ++this.markerImageGeneration;
    this.markerImageAbort.abort();
    this.markerImageAbort = new AbortController();
    this.markerImageLoading = false;
    this.markerImageUserId = undefined;
    this.markerImageWanted.clear();
    this.markerImageCache.clear(); this.publishedImages.clear();
    this.markerImageFailures.clear();
    this.engine?.setMarkerImages(new Map());
  }
  private scheduleMarkerImages(objects: MapObject[]): void {
    const userId = this.accounts.user()?.id;
    if (this.mode === 'editor' ? !this.personal() || !userId : this.publicStatus() !== 'ready') return;
    if (this.markerImageUserId && this.markerImageUserId !== userId) this.resetMarkerImages();
    this.markerImageUserId = userId;
    const ids = objects.filter(object => object.kind === 'image_marker' && object.geometry.type === 'Point'
      && object.style.opacity > 0 && this.layerIsVisible(object.layerId)
      && (this.world.layers.find(layer => layer.id === object.layerId)?.opacity ?? 0) > 0)
      .map(object => object.properties['assetId'])
      .filter((id): id is string => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
      .map(id => id.toLowerCase());
    // Limiter les images distinctes chargées évite un cache graphique sans borne.
    this.markerImageWanted = new Set([...new Set(ids)].slice(0, 64));
    for (const [id, time] of this.markerImageFailures) if (Date.now() - time >= 30000) this.markerImageFailures.delete(id);
    void this.loadMarkerImages();
  }
  private async loadMarkerImages(): Promise<void> {
    const userId = this.accounts.user()?.id;
    const published = this.mode === 'viewer';
    if (this.markerImageLoading || (published ? this.publicStatus() !== 'ready' : !this.personal() || !userId)) return;
    const generation = this.markerImageGeneration; const worldId = this.world.id; const signal = this.markerImageAbort.signal;
    const current = () => generation === this.markerImageGeneration && !signal.aborted && this.world.id === worldId &&
      (published ? this.publicStatus() === 'ready' : this.personal() && this.accounts.user()?.id === userId);
    this.markerImageLoading = true;
    try {
      while (current()) {
        const id = [...this.markerImageWanted].find(item => !this.markerImageCache.has(item) && !this.markerImageFailures.has(item));
        if (!id) break;
        try {
          const image = published ? this.publishedImages.get(id)
            : await this.accounts.request<Asset & { data: string }>('/worlds/' + worldId + '/assets/' + id, { signal });
          if (!current()) break;
          if (!image || image.id.toLowerCase() !== id || !Number.isInteger(image.width) || !Number.isInteger(image.height) ||
              image.width < 1 || image.height < 1 || image.width > 8192 || image.height > 8192 || image.width * image.height > 25000000 ||
              typeof image.data !== 'string' || image.data.length > 5592408) throw new Error('Image invalide.');
          const bytes = Uint8Array.from(atob(image.data), char => char.charCodeAt(0));
          const ratio = Math.min(1, 256 / Math.max(image.width, image.height));
          const width = Math.max(1, Math.round(image.width * ratio)); const height = Math.max(1, Math.round(image.height * ratio));
          const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });
          try {
            if (!current()) break;
            if (!this.markerImageWanted.has(id)) continue;
            const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
            const context = canvas.getContext('2d'); if (!context) throw new Error('Image indisponible.');
            context.drawImage(bitmap, 0, 0, width, height);
            while (this.markerImageCache.size >= 64) {
              const evict = [...this.markerImageCache.keys()].find(key => !this.markerImageWanted.has(key));
              if (!evict) break;
              this.markerImageCache.delete(evict);
            }
            if (this.markerImageCache.size < 64) this.markerImageCache.set(id, canvas);
            this.engine?.setMarkerImages(new Map(this.markerImageCache));
          } finally { bitmap.close(); }
        } catch {
          if (current()) this.markerImageFailures.set(id, Date.now());
        }
      }
    } finally { if (generation === this.markerImageGeneration) this.markerImageLoading = false; }
  }
  private markerAssetsRequest = 0;
  readonly markerAssets = signal<Asset[]>([]);
  readonly markerAssetsLoading = signal(false);
  readonly markerAssetsError = signal('');
  private resetMarkerAssets(): void {
    ++this.markerAssetsRequest;
    this.markerAssets.set([]); this.markerAssetsLoading.set(false); this.markerAssetsError.set(''); this.pointKind.set('city');
    this.resetMarkerImages();
  }
  changePointKind(value: string): void {
    if (value !== 'city' && value !== 'label' && value !== 'image_marker') return;
    this.pointKind.set(value);
    if (value === 'image_marker') void this.loadMarkerAssets();
  }
  onAssetsChanged(event: { worldId: string; assets: Asset[] }): void {
    if (!this.personal() || !this.accounts.user() || this.world.id !== event.worldId) return;
    ++this.markerAssetsRequest; this.markerAssets.set(event.assets); this.markerAssetsLoading.set(false); this.markerAssetsError.set('');
  }
  async loadMarkerAssets(): Promise<void> {
    const userId = this.accounts.user()?.id;
    if (!this.personal() || !userId || this.role === 'viewer') return;
    const worldId = this.world.id; const request = ++this.markerAssetsRequest;
    this.markerAssetsLoading.set(true); this.markerAssetsError.set('');
    try {
      const assets = await this.accounts.request<Asset[]>('/worlds/' + worldId + '/assets');
      if (request !== this.markerAssetsRequest || !this.personal() || this.world.id !== worldId || this.accounts.user()?.id !== userId) return;
      if (!Array.isArray(assets) || assets.some(asset => !asset || typeof asset.id !== 'string' || typeof asset.name !== 'string')) throw new Error('Liste des images invalide.');
      this.markerAssets.set(assets);
    } catch (error) {
      if (request === this.markerAssetsRequest && this.accounts.user()?.id === userId) this.markerAssetsError.set(error instanceof Error ? error.message : 'Images indisponibles.');
    } finally { if (request === this.markerAssetsRequest) this.markerAssetsLoading.set(false); }
  }
  private readonly cancelPlacement = (event: KeyboardEvent): void => { if (event.key === 'Escape' && !this.pointBusy()) { this.placingPoint.set(false); this.cancelLine(); this.cancelArea(); this.cancelHole(); } };
  readonly drawingArea = signal(false);
  readonly areaPoints = signal<Coordinate[]>([]);
  readonly areaError = signal('');
  startArea(): void { if (this.lineEdit()) return; this.cancelLine(); this.placingPoint.set(false); this.areaError.set(''); this.drawingArea.set(true); }
  cancelArea(): void { this.drawingArea.set(false); this.areaError.set(''); this.areaPoints.set([]); this.engine?.setDraftLine([]); }
  private showAreaDraft(): void {
    this.areaError.set('');
    const points = this.areaPoints(); this.engine?.setDraftLine(points.length >= 3 ? [...points, points[0]!] : points);
  }
  removeAreaVertex(): void { this.areaPoints.update(points => points.slice(0, -1)); this.showAreaDraft(); }
  async saveArea(event: Event): Promise<void> {
    event.preventDefault();
    if (this.pointBusy() || !this.personal() || this.role === 'viewer' || !this.drawingArea()) return;
    const form = event.target as HTMLFormElement; const fields = new FormData(form); const points = this.areaPoints();
    if (points.length < 3) return;
    const area = areaObjectSchema.safeParse({ id: crypto.randomUUID(), layerId: fields.get('layerId'), name: String(fields.get('name') ?? '').trim(), kind: 'territory', geometry: { type: 'Polygon', coordinates: [[...points, points[0]]] }, style: { color: fields.get('color'), opacity: 0.55 }, properties: {} });
    if (!area.success) { this.areaError.set(invalidTerritory); return; }
    const worldId = this.world.id; const revision = this.world.revision; this.pointBusy.set(true); this.pointMessage.set('');
    try {
      const access = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/areas/' + area.data.id + '?compact=1', { method: 'PUT', body: JSON.stringify({ revision, point: area.data }) });
      if (!this.personal() || this.world.id !== worldId || !this.accounts.user()) return;
      if (this.world.revision !== revision) { this.clearHistory(); throw new Error('Le monde a changé. Rechargez-le avant de continuer.'); }
      this.applyObjectResult(access, area.data.id, revision); this.cancelArea(); this.recordHistory({ before: null, after: area.data });
      form.reset(); this.pointMessage.set('Territoire enregistré.');
    } catch (error) { this.areaError.set(error instanceof Error ? error.message : 'Territoire non enregistré.'); }
    finally { this.pointBusy.set(false); }
  }
  readonly drawingLine = signal(false);
  readonly linePoints = signal<Coordinate[]>([]);
  startLine(): void { if (this.lineEdit()) return; this.cancelArea(); this.placingPoint.set(false); this.drawingLine.set(true); }
  cancelLine(): void { this.drawingLine.set(false); this.linePoints.set([]); this.engine?.setDraftLine([]); }
  removeLineVertex(): void { this.linePoints.update(points => points.slice(0,-1)); this.engine?.setDraftLine(this.linePoints()); }
  async saveLine(event: Event): Promise<void> {
    event.preventDefault();
    if (this.pointBusy() || !this.personal() || this.role === 'viewer' || !this.drawingLine()) return;
    const form = event.target as HTMLFormElement; const fields = new FormData(form);
    const worldId = this.world.id; const revision = this.world.revision;
    this.pointBusy.set(true);
    try {
      const line = lineObjectSchema.parse({ id: crypto.randomUUID(), layerId: fields.get('layerId'), name: String(fields.get('name')).trim(), kind: fields.get('kind'), geometry: { type: 'LineString', coordinates: this.linePoints() }, style: { color: fields.get('kind') === 'river' ? '#69bdd5' : '#e6b96c', opacity: 1 }, properties: {} });
      const access = await this.accounts.request<WorldAccess>('/worlds/' + worldId + '/lines/' + line.id + '?compact=1', { method: 'PUT', body: JSON.stringify({ revision, point: line }) });
      if (!this.personal() || this.world.id !== worldId || !this.accounts.user()) return;
      this.applyObjectResult(access, line.id, revision); this.cancelLine();
      if (this.world.revision === revision + 1) this.recordHistory({ before: null, after: line }); else this.clearHistory();
      form.reset(); this.pointMessage.set('Tracé enregistré.');
    } catch (error) {
      this.pointMessage.set(error instanceof AccountRequestError ? error.message + ' Le dessin est conservé.' :
        'Tracé non enregistré. Vérifiez les sommets et le calque. Le dessin est conservé.');
    }
    finally { this.pointBusy.set(false); }
  }
  readonly objectsPartial = signal(false);
  readonly objectCount = signal<number | null>(null);
  readonly fullLoadMessage = signal('Chargement des objets du monde…');
  private fullLoad?: Promise<boolean>;
  async ensureComplete(): Promise<boolean> {
    if (!this.objectsPartial()) return true;
    if (this.fullLoad) return this.fullLoad;
    const id = this.world.id; const revision = this.world.revision;
    this.fullLoadMessage.set('Chargement des objets du monde…');
    this.fullLoad = (async () => {
      try {
        const access = await this.accounts.request<WorldAccess>('/worlds/' + id);
        if (!this.personal() || this.world.id !== id || !this.accounts.user()) return false;
        if (access.world.revision !== revision || this.world.revision !== revision) {
          this.fullLoadMessage.set('Le monde a changé. Rechargez-le depuis la carte.');
          this.pointMessage.set('Le monde a changé. Rechargez-le avant de modifier.'); return false;
        }
        this.world = worldSchema.parse(access.world); this.objectsPartial.set(false); this.syncScene(); return true;
      } catch { this.fullLoadMessage.set('Chargement impossible. Réessayez.'); this.pointMessage.set('Chargement des objets impossible. Réessayez.'); return false; }
      finally { this.fullLoad = undefined; }
    })();
    return this.fullLoad;
  }
  readonly zoomLevel = signal(0);
  changeZoom(event: Event): void { this.engine?.setZoom(Number((event.target as HTMLInputElement).value)); }
  private engine?: MapEngine;
  private readonly abort = new AbortController();
  async ngAfterViewInit(): Promise<void> {
    if (this.publicCatalog) return;
    this.engine = new MapEngine(this.host.nativeElement, id => { if (this.lineEdit() && this.selectedId() !== id) return; if (this.selectedId() !== id) this.toolsExpanded.set(false); this.selectedId.set(id); this.deleteConfirm.set(null); if (id) this.revealSelected(id); void this.updateAddress(id); });
    window.addEventListener('keydown', this.cancelPlacement); window.addEventListener('keydown', this.historyShortcut);
    this.engine.onCoordinate(([longitude, latitude]) => {
      if (this.drawingHole() && this.personal() && this.role !== 'viewer' && !this.pointBusy()) {
        if (this.holePoints().length < 2000) { this.holePoints.update(points => [...points, [longitude, latitude] as Coordinate]); this.showHoleDraft(); }
        return true;
      }
      if (this.drawingArea() && this.personal() && this.role !== 'viewer' && !this.pointBusy()) {
        if (this.areaPoints().length < 2000) { this.areaPoints.update(points => [...points, [longitude, latitude] as Coordinate]); this.showAreaDraft(); }
        return true;
      }
      if (this.drawingLine() && this.personal() && this.role !== 'viewer' && !this.pointBusy()) {
        if (this.linePoints().length < 2000) { this.linePoints.update(points => [...points, [longitude, latitude] as Coordinate]); this.engine?.setDraftLine(this.linePoints()); }
        return true;
      }
      if (!this.placingPoint() || !this.personal() || this.role === 'viewer' || this.pointBusy()) return false;
      const form = this.pointForm?.nativeElement;
      if (!form) return false;
      (form.elements.namedItem('longitude') as HTMLInputElement).value = longitude.toFixed(6);
      (form.elements.namedItem('latitude') as HTMLInputElement).value = latitude.toFixed(6);
      this.placingPoint.set(false);
      this.pointMessage.set('Position choisie. Renseignez le nom et enregistrez le lieu.');
      (form.elements.namedItem('name') as HTMLInputElement).focus();
      return true;
    });
    this.engine.onScale(scale => { this.currentScale.set(scale); this.printWidthCm.set(this.host.nativeElement.clientWidth * 2.54 / 96); });
    this.engine.onZoom(level => this.zoomLevel.set(level));
    if (this.publicSlug !== null) {
      try {
        const response = await fetch('/api/v1/public/worlds/' + encodeURIComponent(this.publicSlug), { credentials: 'omit', signal: this.abort.signal });
        if (!response.ok) throw new Error('Carte indisponible.');
        this.world = this.readPublicWorld(await response.json()); this.publicStatus.set('ready');
      } catch { if (!this.abort.signal.aborted) this.publicStatus.set('error'); return; }
    }
    this.engine.loadWorld(this.world);
    this.engine.setGrid(this.gridOptions, this.gridChanged);
    void this.checkApi();
    await this.setView(this.startOnGlobe ? 'globe' : 'plane');
    if (this.publicSlug !== null) this.scheduleMarkerImages(this.world.objects);
    if (this.initialLink) { if (this.mode === 'editor') await this.accounts.restore(); await this.openLink(this.initialLink); }
  }
  async setView(mode: ViewMode): Promise<void> {
    if (this.drawingHole()) return;
    this.cancelTiles();
    this.placingPoint.set(false);
    this.loading.set(true); this.error.set(false);
    try {
      await this.engine?.setView(mode);
      this.view.set(mode);
      this.tileKey = '';
      this.engine?.setGrid(this.gridOptions, this.gridChanged);
      if (this.drawingArea()) this.showAreaDraft();
      if (this.drawingLine()) this.engine?.setDraftLine(this.linePoints());
    }
    catch { this.error.set(true); }
    finally { this.loading.set(false); }
  }
  private syncScene(): void {
    if (!this.objectsPartial()) this.objectCount.set(this.world.objects.length);
    this.engine?.loadWorld({ ...this.world, layers: this.world.layers.map(layer => ({ ...layer, visible: this.layerIsVisible(layer.id) })) });
    this.scheduleMarkerImages(this.world.objects);
  }
  reset(): void { this.engine?.reset(); }
  layerIsVisible(id: string): boolean { return this.layerVisibility()[id] ?? this.world.layers.find(layer => layer.id === id)?.visible ?? false; }
  toggleLayer(id: string): void {
    const visible = !this.layerIsVisible(id);
    this.layerVisibility.update(values => ({ ...values, [id]: visible }));
    this.engine?.setLayerVisible(id, visible); this.scheduleMarkerImages(this.world.objects);
  }
  async exportWorldJson(): Promise<void> {
    if (this.exportingJson()) return;
    const id = this.world.id; const revision = this.world.revision; const personal = this.personal();
    const userId = this.accounts.user()?.id;
    this.exportingJson.set(true); this.exportJsonMessage.set('');
    try {
      let world = this.world;
      if (personal) {
        const access = await this.accounts.request<WorldAccess>('/worlds/' + id);
        if (!this.personal() || !this.accounts.user() || this.world.id !== id) return;
        if (access.objectsComplete !== true) throw new Error('Le monde complet est indisponible. Réessayez.');
        world = worldSchema.parse(access.world);
        if (world.id !== id || world.revision !== revision || this.world.revision !== revision) throw new Error('Le monde a changé. Rechargez-le avant de l’exporter.');
      }
      const assets: Array<{ id: string; name: string; data: string }> = [];
      const references = new Set(world.objects.filter(object => object.kind === 'image_marker')
        .map(object => String(object.properties['assetId'])));
      let imageBytes = 0;
      for (const assetId of references) {
        if (!personal || !userId || !/^[0-9a-f-]{36}$/i.test(assetId)) throw new Error('Repère illustré invalide.');
        const image = await this.accounts.request<Asset & { data: string }>('/worlds/' + id + '/assets/' + assetId);
        if (!this.personal() || this.world.id !== id || this.accounts.user()?.id !== userId) return;
        if (this.world.revision !== revision) throw new Error('Le monde a changé. Rechargez-le avant de l’exporter.');
        if (image.id?.toLowerCase() !== assetId.toLowerCase() || !image.data) throw new Error('Image de repère indisponible.');
        imageBytes += image.data.length;
        if (imageBytes > 8 * 1024 * 1024) throw new Error('Les images dépassent la limite de 8 Mio du fichier JSON.');
        assets.push({ id: assetId, name: image.name, data: image.data });
      }
      const document = worldBackupSchema.parse(assets.length
        ? { format: 'alarmap-world', version: 2, world, assets }
        : { format: 'alarmap-world', version: 1, world });
      const blob = new Blob([JSON.stringify(document)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob); const link = window.document.createElement('a');
      link.href = url; link.download = world.slug + '-monde.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      const coordinateCount = world.objects.reduce((total, object) => {
        const geometry = object.geometry;
        if (geometry.type === 'Point') return total + 1;
        if (geometry.type === 'LineString') return total + geometry.coordinates.length;
        if (geometry.type === 'Polygon') return total + geometry.coordinates.reduce((sum, ring) => sum + ring.length, 0);
        return total + geometry.coordinates.reduce((sum, polygon) => sum + polygon.reduce((count, ring) => count + ring.length, 0), 0);
      }, 0);
      const tooLarge = blob.size > 8 * 1024 * 1024 || world.layers.length > 100 || world.objects.length > 2000 || coordinateCount > 100000;
      this.exportJsonMessage.set(tooLarge
        ? 'JSON téléchargé, mais il dépasse les limites actuelles de réimportation (8 Mio, 100 calques, 2 000 objets ou 100 000 coordonnées).'
        : 'Données JSON prêtes à télécharger.');
    } catch (error) { this.exportJsonMessage.set(error instanceof Error ? error.message : 'Export JSON impossible.'); }
    finally { this.exportingJson.set(false); }
  }
  async exportPng(): Promise<void> {
    if (!this.engine || this.exporting()) return;
    this.exporting.set(true); this.exportMessage.set('');
    try {
      const options = { size: this.printSize(), legend: this.printLegend(), title: this.world.name,
        scale: this.currentScale(), cssWidth: this.host.nativeElement.clientWidth, globe: this.view() === 'globe' };
      const filename = this.world.slug + '-' + this.view() + '.png';
      const blob = await printPng(await this.engine.exportPng(), options);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = url;
      link.download = filename;
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.exportMessage.set('Image PNG prête à télécharger.');
    } catch { this.exportMessage.set('L’export a échoué. Réessayez après le chargement de la carte.'); }
    finally { this.exporting.set(false); }
  }
  apiLabel(): string { return this.apiStatus() === 'ready' ? fr.apiReady : this.apiStatus() === 'checking' ? fr.apiChecking : fr.apiUnavailable; }
  private async checkApi(): Promise<void> {
    try {
      const response = await fetch('/api/v1/health/ready', { signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(5000)]) });
      const result: unknown = await response.json();
      this.apiStatus.set(response.ok && typeof result === 'object' && result !== null && 'status' in result && result.status === 'ok' ? 'ready' : 'unavailable');
    } catch { if (!this.abort.signal.aborted) this.apiStatus.set('unavailable'); }
  }
  ngOnDestroy(): void { this.resetMarkerAssets(); window.removeEventListener('keydown', this.cancelPlacement); window.removeEventListener('keydown', this.historyShortcut); this.cancelTiles(true); window.removeEventListener('popstate', this.onPopState); this.abort.abort(); this.engine?.destroy(); }
}
