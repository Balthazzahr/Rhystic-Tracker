import React from 'react';
import { Download, Trash2, RefreshCw } from 'lucide-react';
import { CustomDropdown } from '../CustomDropdown';
import { MTG_COLORS, formatBytes } from './types';

export interface StorageTabProps {
  palette: any;
  isSearching: boolean;

  // Search match flags
  matchDbStats: boolean;
  matchAutoBackup: boolean;
  matchImageCache: boolean;
  matchCacheQuota: boolean;
  matchCardDbSync: boolean;
  matchSetCatalog: boolean;

  // Database stats & actions
  dbStats: any;
  autoBackupEnabled: boolean;
  dbExporting: boolean;
  dbExportSuccess: string | null;
  onToggleAutoBackup: (val: boolean) => void;
  onExportDb: () => void;

  // Image cache stats & actions
  cacheStats: { size_bytes: number; file_count: number } | null;
  imageCacheQuota: string;
  imageCacheQuotaOptions: { value: string; label: string }[];
  cacheDownloading: boolean;
  cacheClearing: boolean;
  downloadProgress: string | null;
  cacheClearSuccess: boolean;
  onChangeImageCacheQuota: (val: string) => void;
  onPreDownloadArt: () => void;
  onClearCache: () => void;

  // Cosmetics cache stats & actions
  avatarCacheStats: { size_bytes: number; file_count: number } | null;
  cosmeticAssetStats?: { sleeves_count: number; pets_count: number; emotes_count: number; size_bytes: number } | null;
  avatarDownloading: boolean;
  avatarClearing: boolean;
  avatarDownloadProgress: string | null;
  avatarClearSuccess: boolean;
  onExtractAvatarsFromClient: () => void;
  onClearAvatarCache: () => void;

  // Card Universe sync
  cardDbStatus: any;
  cardDbSyncing: boolean;
  cardDbSyncResult?: { success: boolean; count: number; elapsedMs: number; error?: string } | null;
  onSyncCardDb: () => void;

  // Scryfall Set Catalog
  setMetaStatus: { known_count: number; last_updated: string | null } | null;
  setMetaBusy: boolean;
  setMetaResult?: string | null;
  setMetaError?: string | null;
  onRefreshSets: () => void;
}

export const StorageTab: React.FC<StorageTabProps> = ({
  palette,
  isSearching,
  matchDbStats,
  matchAutoBackup,
  matchImageCache,
  matchCacheQuota,
  matchCardDbSync,
  matchSetCatalog,
  dbStats,
  autoBackupEnabled,
  dbExporting,
  dbExportSuccess,
  onToggleAutoBackup,
  onExportDb,
  cacheStats,
  imageCacheQuota,
  imageCacheQuotaOptions,
  cacheDownloading,
  cacheClearing,
  downloadProgress,
  cacheClearSuccess,
  onChangeImageCacheQuota,
  onPreDownloadArt,
  onClearCache,
  avatarCacheStats,
  cosmeticAssetStats,
  avatarDownloading,
  avatarClearing,
  avatarDownloadProgress,
  avatarClearSuccess,
  onExtractAvatarsFromClient,
  onClearAvatarCache,
  cardDbStatus,
  cardDbSyncing,
  cardDbSyncResult,
  onSyncCardDb,
  setMetaStatus,
  setMetaBusy,
  setMetaResult,
  setMetaError,
  onRefreshSets,
}) => {
  return (
    <div className="space-y-6">
      {/* SQLite Database Management */}
      {(matchDbStats || matchAutoBackup || !isSearching) && (
        <div className="space-y-3">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <span className="text-[13px] font-semibold uppercase tracking-wider text-neutral-300 font-sans">
              SQLite Database Management
            </span>
            <span className="text-sm font-mono text-neutral-400">
              {dbStats?.db_filename ?? 'rhystic.db'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="border border-white/10 rt-panel-elevated p-3">
              <p className="text-[11.5px] font-mono uppercase text-neutral-500">Total Recorded Matches</p>
              <p className="text-2xl font-mono font-bold text-white tabular-nums mt-0.5">
                {dbStats?.match_count?.toLocaleString() ?? 0}
              </p>
            </div>
            <div className="border border-white/10 rt-panel-elevated p-3">
              <p className="text-[11.5px] font-mono uppercase text-neutral-500">Database File Size</p>
              <p className="text-2xl font-mono font-bold text-white tabular-nums mt-0.5">
                {formatBytes(dbStats?.size_bytes ?? 0)}
              </p>
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-[11.5px] font-mono uppercase text-neutral-500">Database Disk Path</p>
            <p className="text-sm font-mono text-neutral-400 break-all p-2 border border-white/10 rt-panel-elevated">
              {dbStats?.db_path ?? '—'}
            </p>
          </div>

          {/* Auto-Backup Toggle */}
          <div className="flex items-center justify-between p-3 border border-white/10 rt-panel-elevated">
            <div className="space-y-0.5 pr-2">
              <p className="text-sm font-bold text-white font-sans uppercase">Automated Weekly Database Backups</p>
              <p className="text-[13px] font-sans text-neutral-400">Automatically creates timestamped SQLite backups on app launch.</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoBackupEnabled}
              onClick={() => onToggleAutoBackup(!autoBackupEnabled)}
              style={autoBackupEnabled ? { backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border } : undefined}
              className={`relative inline-flex items-center h-5 w-9 shrink-0 cursor-pointer border transition-colors ${
                autoBackupEnabled ? '' : 'bg-white/[0.04] border-white/15'
              }`}
            >
              <span
                style={autoBackupEnabled ? { backgroundColor: MTG_COLORS.green.base } : undefined}
                className={`inline-block h-3 w-3 transform transition-transform ${
                  autoBackupEnabled ? 'translate-x-5' : 'translate-x-1 bg-neutral-500'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              onClick={onExportDb}
              disabled={dbExporting}
              style={{ backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border }}
              className="px-4 py-2 border hover:brightness-125 active:scale-95 text-sm font-mono font-bold uppercase tracking-wider text-white transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" style={{ color: MTG_COLORS.green.text }} />
              {dbExporting ? 'Exporting…' : 'Backup Database to File…'}
            </button>
            {dbExportSuccess && (
              <span className="text-sm font-mono" style={{ color: MTG_COLORS.green.text }}>{dbExportSuccess}</span>
            )}
          </div>
        </div>
      )}

      {/* Local Card Image Cache */}
      {(matchImageCache || matchCacheQuota || !isSearching) && (
        <div className="space-y-3 pt-2">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <span className="text-[13px] font-semibold uppercase tracking-wider text-neutral-300 font-sans">
              Local Card Image Cache & Quota
            </span>
            <span className="text-sm font-mono text-neutral-400">
              {formatBytes(cacheStats?.size_bytes ?? 0)}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            <div className="border border-white/10 rt-panel-elevated p-3">
              <p className="text-[11.5px] font-mono uppercase text-neutral-500">Cached Illustrations</p>
              <p className="text-2xl font-mono font-bold text-white tabular-nums mt-0.5">
                {cacheStats?.file_count?.toLocaleString() ?? 0} files
              </p>
            </div>
            <div className="border border-white/10 rt-panel-elevated p-3">
              <p className="text-[11.5px] font-mono uppercase text-neutral-500">Cache Storage Used</p>
              <p className="text-2xl font-mono font-bold text-white tabular-nums mt-0.5">
                {formatBytes(cacheStats?.size_bytes ?? 0)}
              </p>
            </div>
            <div className="border border-white/10 rt-panel-elevated p-3 space-y-1">
              <p className="text-[11.5px] font-mono uppercase text-neutral-500 font-bold">Storage Cap</p>
              <CustomDropdown
                options={imageCacheQuotaOptions}
                value={imageCacheQuota}
                onChange={onChangeImageCacheQuota}
                palette={palette}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              onClick={onPreDownloadArt}
              disabled={cacheDownloading}
              style={{ backgroundColor: MTG_COLORS.blue.bg, borderColor: MTG_COLORS.blue.border }}
              className="px-4 py-2 border hover:brightness-125 active:scale-95 text-sm font-mono font-bold uppercase tracking-wider text-white transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className={`w-3.5 h-3.5 ${cacheDownloading ? 'animate-bounce' : ''}`} style={{ color: MTG_COLORS.blue.text }} />
              {cacheDownloading ? 'Pre-downloading…' : 'Pre-download Collection Art'}
            </button>
            <button
              onClick={onClearCache}
              disabled={cacheClearing || (cacheStats?.file_count ?? 0) === 0}
              style={{ backgroundColor: MTG_COLORS.red.bg, borderColor: MTG_COLORS.red.border }}
              className="px-4 py-2 border hover:brightness-125 active:scale-95 text-sm font-mono font-bold uppercase tracking-wider text-white transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" style={{ color: MTG_COLORS.red.text }} />
              {cacheClearing ? 'Clearing…' : 'Clear Image Cache'}
            </button>
          </div>
          {downloadProgress && (
            <p className="text-sm font-mono animate-pulse" style={{ color: MTG_COLORS.green.text }}>{downloadProgress}</p>
          )}
          {cacheClearSuccess && (
            <p className="text-sm font-mono" style={{ color: MTG_COLORS.green.text }}>Card image cache successfully cleared.</p>
          )}
        </div>
      )}

      {/* Arena Cosmetics Asset Cache */}
      {(matchImageCache || !isSearching) && (
        <div className="space-y-3 pt-2">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <span className="text-[13px] font-semibold uppercase tracking-wider text-neutral-300 font-sans">
              Arena Cosmetics Asset Cache
            </span>
            <span className="text-sm font-mono text-neutral-400">
              {formatBytes((avatarCacheStats?.size_bytes ?? 0) + (cosmeticAssetStats?.size_bytes ?? 0))}
            </span>
          </div>
          <p className="text-[13px] font-sans text-neutral-400 leading-relaxed">
            Extracts Avatars, Card Sleeves, Companions, and Stickers/Emotes directly from your local MTG Arena client so they render in the Cosmetics section and match history.
          </p>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-1">
            <div className="border border-white/10 rt-panel-elevated p-3">
              <p className="text-[11.5px] font-mono uppercase text-neutral-500">Avatars</p>
              <p className="text-xl font-mono font-bold text-white tabular-nums mt-0.5">
                {avatarCacheStats?.file_count?.toLocaleString() ?? 0}
              </p>
            </div>
            <div className="border border-white/10 rt-panel-elevated p-3">
              <p className="text-[11.5px] font-mono uppercase text-neutral-500">Card Sleeves</p>
              <p className="text-xl font-mono font-bold text-white tabular-nums mt-0.5">
                {cosmeticAssetStats?.sleeves_count?.toLocaleString() ?? 0}
              </p>
            </div>
            <div className="border border-white/10 rt-panel-elevated p-3">
              <p className="text-[11.5px] font-mono uppercase text-neutral-500">Companions</p>
              <p className="text-xl font-mono font-bold text-white tabular-nums mt-0.5">
                {cosmeticAssetStats?.pets_count?.toLocaleString() ?? 0}
              </p>
            </div>
            <div className="border border-white/10 rt-panel-elevated p-3">
              <p className="text-[11.5px] font-mono uppercase text-neutral-500">Stickers &amp; Emotes</p>
              <p className="text-xl font-mono font-bold text-white tabular-nums mt-0.5">
                {cosmeticAssetStats?.emotes_count?.toLocaleString() ?? 0}
              </p>
            </div>
            <div className="border border-white/10 rt-panel-elevated p-3 col-span-2 md:col-span-1">
              <p className="text-[11.5px] font-mono uppercase text-neutral-500">Total Storage</p>
              <p className="text-xl font-mono font-bold text-white tabular-nums mt-0.5">
                {formatBytes((avatarCacheStats?.size_bytes ?? 0) + (cosmeticAssetStats?.size_bytes ?? 0))}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              onClick={onExtractAvatarsFromClient}
              disabled={avatarDownloading}
              style={{ backgroundColor: MTG_COLORS.blue.bg, borderColor: MTG_COLORS.blue.border }}
              className="px-4 py-2 border hover:brightness-125 active:scale-95 text-sm font-mono font-bold uppercase tracking-wider text-white transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className={`w-3.5 h-3.5 ${avatarDownloading ? 'animate-bounce' : ''}`} style={{ color: MTG_COLORS.blue.text }} />
              {avatarDownloading ? 'Synchronizing…' : 'Synchronize Cosmetics'}
            </button>
            <button
              onClick={onClearAvatarCache}
              disabled={avatarClearing || (avatarCacheStats?.file_count ?? 0) === 0}
              style={{ backgroundColor: MTG_COLORS.red.bg, borderColor: MTG_COLORS.red.border }}
              className="px-4 py-2 border hover:brightness-125 active:scale-95 text-sm font-mono font-bold uppercase tracking-wider text-white transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" style={{ color: MTG_COLORS.red.text }} />
              {avatarClearing ? 'Clearing…' : 'Clear Avatar Cache'}
            </button>
          </div>
          {avatarDownloadProgress && (
            <p className="text-sm font-mono animate-pulse" style={{ color: MTG_COLORS.green.text }}>{avatarDownloadProgress}</p>
          )}
          {avatarClearSuccess && (
            <p className="text-sm font-mono" style={{ color: MTG_COLORS.green.text }}>Avatar cache successfully cleared.</p>
          )}
        </div>
      )}

      {/* MTGA Card Database & Scryfall Metadata Sync */}
      {(matchCardDbSync || matchSetCatalog || !isSearching) && (
        <div className="space-y-3 pt-2">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <span className="text-[13px] font-semibold uppercase tracking-wider text-neutral-300 font-sans">
              MTGA Universe & Scryfall Metadata
            </span>
            <span className="text-[12px] font-mono text-neutral-500 uppercase tracking-wider">Catalog Sources</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            {/* Card DB Index */}
            {(matchCardDbSync || !isSearching) && (
              <div className="border border-white/10 rt-panel-elevated p-3.5 space-y-2">
                <p className="text-[12px] font-mono uppercase text-neutral-400 font-bold">MTGA Card Universe</p>
                <p className="text-lg font-mono font-bold text-white tabular-nums">
                  {cardDbStatus?.card_count ? (
                    <span style={{ color: MTG_COLORS.green.text }}>{cardDbStatus.card_count.toLocaleString()} Cards</span>
                  ) : (
                    <span style={{ color: MTG_COLORS.gold.text }}>0 Cards</span>
                  )}
                </p>
                <p className="text-[11.5px] font-mono text-neutral-500 break-all truncate">
                  {cardDbStatus?.raw_path || 'Auto-scan enabled'}
                </p>
              </div>
            )}

            {/* Scryfall Set Metadata */}
            {(matchSetCatalog || !isSearching) && (
              <div className="border border-white/10 rt-panel-elevated p-3.5 space-y-2">
                <p className="text-[12px] font-mono uppercase text-neutral-400 font-bold">Scryfall Set Catalog</p>
                <p className="text-lg font-mono font-bold text-white tabular-nums">
                  {setMetaStatus?.known_count ?? 0} Sets Known
                </p>
                <p className="text-[11.5px] font-mono text-neutral-500">
                  Last Updated: {setMetaStatus?.last_updated ? new Date(setMetaStatus.last_updated).toLocaleDateString() : 'Never'}
                </p>
              </div>
            )}
          </div>

          {/* Action Buttons matching Pre-download Collection Art & Extract Avatars */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {(matchCardDbSync || !isSearching) && (
              <button
                onClick={onSyncCardDb}
                disabled={cardDbSyncing}
                style={{ backgroundColor: MTG_COLORS.blue.bg, borderColor: MTG_COLORS.blue.border }}
                className="px-4 py-2 border hover:brightness-125 active:scale-95 text-sm font-mono font-bold uppercase tracking-wider text-white transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${cardDbSyncing ? 'animate-spin' : ''}`} style={{ color: MTG_COLORS.blue.text }} />
                {cardDbSyncing ? 'Syncing Card Universe…' : 'Re-sync Card Universe'}
              </button>
            )}

            {(matchSetCatalog || !isSearching) && (
              <button
                onClick={onRefreshSets}
                disabled={setMetaBusy}
                style={{ backgroundColor: MTG_COLORS.blue.bg, borderColor: MTG_COLORS.blue.border }}
                className="px-4 py-2 border hover:brightness-125 active:scale-95 text-sm font-mono font-bold uppercase tracking-wider text-white transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${setMetaBusy ? 'animate-spin' : ''}`} style={{ color: MTG_COLORS.blue.text }} />
                {setMetaBusy ? 'Updating Scryfall Sets…' : 'Update Scryfall Sets'}
              </button>
            )}
          </div>

          {cardDbSyncResult && (
            <p className="text-sm font-mono" style={{ color: cardDbSyncResult.success ? MTG_COLORS.green.text : '#F87171' }}>
              {cardDbSyncResult.success
                ? `Card universe indexed: ${cardDbSyncResult.count.toLocaleString()} cards in ${cardDbSyncResult.elapsedMs}ms`
                : `Card sync failed: ${cardDbSyncResult.error || 'Unknown error'}`}
            </p>
          )}

          {setMetaResult && (
            <p className="text-sm font-mono" style={{ color: MTG_COLORS.green.text }}>{setMetaResult}</p>
          )}

          {setMetaError && (
            <p className="text-sm font-mono text-red-400">{setMetaError}</p>
          )}
        </div>
      )}
    </div>
  );
};
