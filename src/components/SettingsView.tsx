import React, { useEffect, useState, useMemo } from 'react';
import { 
  Database, 
  Search, 
  Sliders, 
  Image as ImageIcon,
  X as XIcon,
  Save,
  Archive,
} from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open, save } from '@tauri-apps/plugin-dialog';
import { CardImage } from './CardImage';
import { APP_VERSION } from '../version';
import { UpdaterController } from '../hooks/useUpdater';
import mtgaAvatarCatalog from '../data/mtgaAvatars.json';
import { GeneralTab, AppearanceTab, ConnectionTab, StorageTab, AboutTab, MTG_COLORS, BG_WINDOWS, SettingsTab } from './settings';
import { useModalEscape } from '../utils/modalStack';
import {
  InspectorAccordionMode,
  readInspectorAccordionMode,
  writeInspectorAccordionMode,
} from '../utils/cardInspectorDefaults';

interface SettingsViewProps {
  palette: any;
  activeThemeId: string;
  setActiveThemeId: (id: string) => void;
  version?: string;
  isTestEnv?: boolean;
  updater?: UpdaterController;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ 
  palette, 
  activeThemeId, 
  setActiveThemeId,
  version = APP_VERSION,
  isTestEnv = false,
  updater,
}) => {
  const accentColor = palette?.accent || '#A855F7';
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [searchQuery, setSearchQuery] = useState('');

  // Log path state
  const [logPath, setLogPath] = useState("");
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [browseSuccess, setBrowseSuccess] = useState(false);
  const [loadingPath, setLoadingPath] = useState(true);

  // Set metadata state
  const [setMetaStatus, setSetMetaStatus] = useState<{ known_count: number; last_updated: string | null } | null>(null);
  const [setMetaBusy, setSetMetaBusy] = useState(false);
  const [setMetaResult, setSetMetaResult] = useState<string | null>(null);
  const [setMetaError, setSetMetaError] = useState<string | null>(null);

  // Desktop & background behavior
  const [minimizeToTray, setMinimizeToTray] = useState(true);
  const [autoSwitchLiveHud, setAutoSwitchLiveHud] = useState(() => {
    return localStorage.getItem('autoSwitchLiveHud') === 'true';
  });
  const [liveHudAlwaysOnTop, setLiveHudAlwaysOnTop] = useState(() => {
    return localStorage.getItem('liveHudAlwaysOnTop') === 'true';
  });
  const [autoOpenDeckTracker, setAutoOpenDeckTracker] = useState(() => {
    return localStorage.getItem('autoOpenDeckTracker') === 'true';
  });
  const [rememberDeckTrackerPosition, setRememberDeckTrackerPosition] = useState(() => {
    return localStorage.getItem('rememberDeckTrackerPosition') !== 'false';
  });
  const [autoOpenDraftOverlay, setAutoOpenDraftOverlay] = useState(() => {
    return localStorage.getItem('autoOpenDraftOverlay') !== 'false';
  });
  const [enableAudioCues, setEnableAudioCues] = useState(() => {
    return localStorage.getItem('enableAudioCues') !== 'false';
  });
  const [excludeSparkyMatches, setExcludeSparkyMatches] = useState(() => {
    return localStorage.getItem('excludeSparkyMatches') === 'true';
  });
  const [autoExportMatches, setAutoExportMatches] = useState(() => {
    return localStorage.getItem('autoExportMatches') === 'true';
  });
  const [autoExportFormat, setAutoExportFormat] = useState(() => {
    return localStorage.getItem('autoExportFormat') || 'json';
  });

  // App & collection preferences
  const [defaultStartupTab, setDefaultStartupTab] = useState(() => {
    return localStorage.getItem('defaultStartupTab') || 'dashboard';
  });
  const [persistDashboardPage, setPersistDashboardPage] = useState(() => {
    return localStorage.getItem('persistDashboardPage') === 'true';
  });
  const [cardInspectorDefaultView, setCardInspectorDefaultView] = useState<'card' | 'details' | 'full'>(() => {
    const saved = localStorage.getItem('rhystic_inspector_default_view');
    return saved === 'card' || saved === 'details' || saved === 'full' ? saved : 'full';
  });
  const [cardInspectorDraftMode, setCardInspectorDraftMode] = useState<InspectorAccordionMode>(() =>
    readInspectorAccordionMode('draft')
  );
  const [cardInspectorStatsMode, setCardInspectorStatsMode] = useState<InspectorAccordionMode>(() =>
    readInspectorAccordionMode('stats')
  );
  const [defaultCollectionSort, setDefaultCollectionSort] = useState(() => {
    return localStorage.getItem('defaultCollectionSort') || 'released';
  });
  const [confirmDeckDelete, setConfirmDeckDelete] = useState(() => {
    return localStorage.getItem('confirmDeckDelete') !== 'false';
  });
  const [allowMatchDeletion, setAllowMatchDeletion] = useState(() => {
    return localStorage.getItem('allowMatchDeletion') === 'true';
  });
  const [compactCardsMode, setCompactCardsMode] = useState(() => {
    return localStorage.getItem('compactCardsMode') === 'true';
  });
  const [deckBoxFlair, setDeckBoxFlair] = useState(() => {
    return localStorage.getItem('deckBoxFlair') !== 'false';
  });
  const [glassOpacity, setGlassOpacity] = useState(() => {
    return localStorage.getItem('glassOpacity') || 'standard';
  });
  const [manaPipStyle, setManaPipStyle] = useState(() => {
    return localStorage.getItem('manaPipStyle') || 'graphic';
  });
  const [bo3SideboardTracking, setBo3SideboardTracking] = useState(() => {
    return localStorage.getItem('bo3SideboardTracking') !== 'false';
  });
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(() => {
    return localStorage.getItem('autoBackupEnabled') !== 'false';
  });
  const [imageCacheQuota, setImageCacheQuota] = useState(() => {
    return localStorage.getItem('imageCacheQuota') || '1gb';
  });

  // Background mode & presets
  const [bgMode, setBgMode] = useState<'random' | 'preset' | 'none' | 'classic' | 'modern'>(() => {
    const saved = localStorage.getItem('bgMode');
    return saved === 'preset' || saved === 'none' || saved === 'classic' || saved === 'modern'
      ? saved
      : 'random';
  });
  const [frameDarkness, setFrameDarkness] = useState<0 | 25 | 50 | 75>(() => {
    const saved = Number(localStorage.getItem('frameDarkness'));
    return saved === 0 || saved === 25 || saved === 50 || saved === 75 ? saved : 50;
  });
  const [bgPresets, setBgPresets] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem('bgPresets') || '{}'); }
    catch { return {}; }
  });
  const [bgSearchOpen, setBgSearchOpen] = useState(false);
  const [bgSearchTab, setBgSearchTab] = useState('');
  const [bgSearchQuery, setBgSearchQuery] = useState('');
  const [bgSearchResults, setBgSearchResults] = useState<any[]>([]);
  const [bgSearchSelected, setBgSearchSelected] = useState<any>(null);
  const bgSearchTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const [bgSearchType, setBgSearchType] = useState<'card' | 'custom'>('card');
  const [bgCustomUploading, setBgCustomUploading] = useState(false);
  const [bgCustomError, setBgCustomError] = useState<string | null>(null);

  const handleSetBgMode = (mode: 'random' | 'preset' | 'none' | 'classic' | 'modern') => {
    setBgMode(mode);
    localStorage.setItem('bgMode', mode);
    window.dispatchEvent(new Event('rhystic_settings_changed'));
  };

  const handleSetFrameDarkness = (val: 0 | 25 | 50 | 75) => {
    setFrameDarkness(val);
    localStorage.setItem('frameDarkness', String(val));
    window.dispatchEvent(new Event('rhystic_settings_changed'));
  };

  const handleOpenBgSearch = (tabId: string) => {
    setBgSearchTab(tabId);
    setBgSearchType('card');
    setBgSearchQuery('');
    setBgSearchResults([]);
    setBgSearchSelected(null);
    setBgCustomError(null);
    setBgSearchOpen(true);
  };

  const handleCustomImageUpload = async () => {
    try {
      setBgCustomUploading(true);
      setBgCustomError(null);
      const selected = await open({
        multiple: false,
        filters: [{ name: 'Image', extensions: ['png', 'jpg', 'jpeg', 'webp', 'avif'] }],
      });

      if (!selected || typeof selected !== 'string') {
        setBgCustomUploading(false);
        return;
      }

      // Read file bytes via fetch/convertFileSrc
      const { convertFileSrc } = await import('@tauri-apps/api/core');
      const fileUrl = convertFileSrc(selected);
      const resp = await fetch(fileUrl);
      const blob = await resp.blob();

      // Downscale to max 1920x1080 via offscreen canvas
      const img = new Image();
      const loadPromise = new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Failed to decode image'));
      });
      img.src = URL.createObjectURL(blob);
      await loadPromise;

      const MAX_W = 1920;
      const MAX_H = 1080;
      let targetW = img.width;
      let targetH = img.height;

      if (targetW > MAX_W || targetH > MAX_H) {
        const ratio = Math.min(MAX_W / targetW, MAX_H / targetH);
        targetW = Math.round(targetW * ratio);
        targetH = Math.round(targetH * ratio);
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      ctx.drawImage(img, 0, 0, targetW, targetH);
      URL.revokeObjectURL(img.src);

      const outBlob = await new Promise<Blob | null>((res) => {
        canvas.toBlob((b) => res(b), 'image/webp', 0.85);
      });
      if (!outBlob) throw new Error('Failed to encode image to WebP');

      const arrayBuf = await outBlob.arrayBuffer();
      const uint8 = new Uint8Array(arrayBuf);
      const filename = `bg_${bgSearchTab}_${Date.now()}.webp`;

      const savedPath = await invoke<string>('save_custom_background', {
        filename,
        data: Array.from(uint8),
      });

      // Save custom preset formatted as custom:<filePath>
      const updated = { ...bgPresets, [bgSearchTab]: `custom:${savedPath}` };
      setBgPresets(updated);
      localStorage.setItem('bgPresets', JSON.stringify(updated));
      window.dispatchEvent(new Event('rhystic_settings_changed'));
      setBgSearchOpen(false);
    } catch (err: any) {
      console.error('Failed to process custom background image:', err);
      setBgCustomError(err?.message || String(err));
    } finally {
      setBgCustomUploading(false);
    }
  };

  const handleBgSearchChange = (q: string) => {
    setBgSearchQuery(q);
    setBgSearchSelected(null);
    if (bgSearchTimerRef.current) clearTimeout(bgSearchTimerRef.current);
    if (!q.trim()) { setBgSearchResults([]); return; }
    bgSearchTimerRef.current = setTimeout(async () => {
      try {
        const res = await invoke<any>('get_collection', {
          filters: { search: q.trim(), sort: 'name', sort_dir: 'asc' }
        });
        const cards = (res?.cards || []).slice(0, 20);
        const seen = new Map<string, any>();
        for (const c of cards) {
          const name = c.name as string;
          if (name && !seen.has(name)) seen.set(name, c);
        }
        setBgSearchResults(Array.from(seen.values()));
      } catch { setBgSearchResults([]); }
    }, 250);
  };

  const handleConfirmBgPreset = (cardName: string) => {
    const updated = { ...bgPresets, [bgSearchTab]: cardName };
    setBgPresets(updated);
    localStorage.setItem('bgPresets', JSON.stringify(updated));
    window.dispatchEvent(new Event('rhystic_settings_changed'));
    setBgSearchOpen(false);
  };

  const handleRemoveBgPreset = (tabId: string) => {
    const updated = { ...bgPresets };
    delete updated[tabId];
    setBgPresets(updated);
    localStorage.setItem('bgPresets', JSON.stringify(updated));
    window.dispatchEvent(new Event('rhystic_settings_changed'));
  };

  // Cache stats & actions
  const [cacheStats, setCacheStats] = useState<{ size_bytes: number; file_count: number } | null>(null);
  const [cacheClearing, setCacheClearing] = useState(false);
  const [cacheClearSuccess, setCacheClearSuccess] = useState(false);
  const [cacheDownloading, setCacheDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<string | null>(null);

  // Avatar cache stats & actions
  const [avatarCacheStats, setAvatarCacheStats] = useState<{ size_bytes: number; file_count: number } | null>(null);
  const [avatarClearing, setAvatarClearing] = useState(false);
  const [avatarClearSuccess, setAvatarClearSuccess] = useState(false);
  const [avatarDownloading, setAvatarDownloading] = useState(false);
  const [avatarDownloadProgress, setAvatarDownloadProgress] = useState<string | null>(null);

  // Database stats & backup
  const [dbStats, setDbStats] = useState<{ db_filename: string; db_path: string; size_bytes: number; match_count: number } | null>(null);
  const [dbExporting, setDbExporting] = useState(false);
  const [dbExportSuccess, setDbExportSuccess] = useState<string | null>(null);

  // Card Database sync & Wizard state
  const [cardDbStatus, setCardDbStatus] = useState<{ card_count: number; raw_path: string | null } | null>(null);
  const [cardDbSyncing, setCardDbSyncing] = useState(false);
  const [cardDbSyncResult, setCardDbSyncResult] = useState<{ success: boolean; count: number; elapsedMs: number; error?: string } | null>(null);
  const [showResetWizardModal, setShowResetWizardModal] = useState(false);

  useModalEscape(showResetWizardModal, () => setShowResetWizardModal(false), 20);
  useModalEscape(bgSearchOpen, () => setBgSearchOpen(false), 20);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const val = await invoke<boolean>('get_minimize_to_tray');
        if (!cancelled) setMinimizeToTray(val);
      } catch (e) {
        console.error('Failed to load minimize to tray setting:', e);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const handleToggleMinimizeToTray = async (val: boolean) => {
    setMinimizeToTray(val);
    try {
      await invoke('set_minimize_to_tray', { enabled: val });
    } catch (e) {
      console.error('Failed to save minimize to tray setting:', e);
    }
  };

  const handleToggleAutoSwitchLiveHud = (val: boolean) => {
    setAutoSwitchLiveHud(val);
    localStorage.setItem('autoSwitchLiveHud', String(val));
  };

  const handleToggleAlwaysOnTop = async (val: boolean) => {
    setLiveHudAlwaysOnTop(val);
    localStorage.setItem('liveHudAlwaysOnTop', String(val));
    try {
      await invoke('set_always_on_top', { enabled: val });
    } catch (e) {
      console.error('Failed to set always on top:', e);
    }
  };

  const handleToggleAutoOpenDeckTracker = (val: boolean) => {
    setAutoOpenDeckTracker(val);
    localStorage.setItem('autoOpenDeckTracker', String(val));
  };

  const handleToggleRememberDeckTrackerPosition = (val: boolean) => {
    setRememberDeckTrackerPosition(val);
    localStorage.setItem('rememberDeckTrackerPosition', String(val));
    if (!val) {
      invoke('clear_deck_tracker_bounds').catch((e) => {
        console.error('Failed to clear deck tracker bounds:', e);
      });
      localStorage.removeItem('deckTrackerSavedPosition');
    }
  };

  const handleToggleAutoOpenDraftOverlay = (val: boolean) => {
    setAutoOpenDraftOverlay(val);
    localStorage.setItem('autoOpenDraftOverlay', String(val));
  };

  const handleToggleAudioCues = (val: boolean) => {
    setEnableAudioCues(val);
    localStorage.setItem('enableAudioCues', String(val));
  };

  const handleToggleExcludeSparky = (val: boolean) => {
    setExcludeSparkyMatches(val);
    localStorage.setItem('excludeSparkyMatches', String(val));
    window.dispatchEvent(new Event('rhystic_settings_changed'));
  };

  const handleToggleAutoExport = (val: boolean) => {
    setAutoExportMatches(val);
    localStorage.setItem('autoExportMatches', String(val));
  };

  const handleChangeAutoExportFormat = (val: string) => {
    setAutoExportFormat(val);
    localStorage.setItem('autoExportFormat', val);
  };

  const handleChangeDefaultStartupTab = (val: string) => {
    setDefaultStartupTab(val);
    localStorage.setItem('defaultStartupTab', val);
  };

  const handleChangeCardInspectorDefaultView = (val: 'card' | 'details' | 'full') => {
    setCardInspectorDefaultView(val);
    localStorage.setItem('rhystic_inspector_default_view', val);
    window.dispatchEvent(new Event('rhystic_settings_changed'));
  };

  const handleChangeCardInspectorDraftMode = (val: InspectorAccordionMode) => {
    setCardInspectorDraftMode(val);
    writeInspectorAccordionMode('draft', val);
    window.dispatchEvent(new Event('rhystic_settings_changed'));
  };

  const handleChangeCardInspectorStatsMode = (val: InspectorAccordionMode) => {
    setCardInspectorStatsMode(val);
    writeInspectorAccordionMode('stats', val);
    window.dispatchEvent(new Event('rhystic_settings_changed'));
  };

  const handleTogglePersistDashboardPage = (val: boolean) => {
    setPersistDashboardPage(val);
    localStorage.setItem('persistDashboardPage', String(val));
    window.dispatchEvent(new Event('rhystic_settings_changed'));
  };

  const handleChangeDefaultCollectionSort = (val: string) => {
    setDefaultCollectionSort(val);
    localStorage.setItem('defaultCollectionSort', val);
  };

  const handleToggleConfirmDeckDelete = (val: boolean) => {
    setConfirmDeckDelete(val);
    localStorage.setItem('confirmDeckDelete', String(val));
  };

  const handleToggleAllowMatchDeletion = (val: boolean) => {
    setAllowMatchDeletion(val);
    localStorage.setItem('allowMatchDeletion', String(val));
    window.dispatchEvent(new Event('rhystic_settings_changed'));
  };

  const handleToggleCompactCardsMode = (val: boolean) => {
    setCompactCardsMode(val);
    localStorage.setItem('compactCardsMode', String(val));
  };

  const handleToggleDeckBoxFlair = (val: boolean) => {
    setDeckBoxFlair(val);
    localStorage.setItem('deckBoxFlair', String(val));
    window.dispatchEvent(new Event('rhystic_settings_changed'));
  };

  const handleChangeGlassOpacity = (val: string) => {
    setGlassOpacity(val);
    localStorage.setItem('glassOpacity', val);
    window.dispatchEvent(new Event('rhystic_settings_changed'));
  };

  const handleChangeManaPipStyle = (val: string) => {
    setManaPipStyle(val);
    localStorage.setItem('manaPipStyle', val);
    window.dispatchEvent(new Event('rhystic_settings_changed'));
  };

  const handleToggleBo3Sideboard = (val: boolean) => {
    setBo3SideboardTracking(val);
    localStorage.setItem('bo3SideboardTracking', String(val));
    window.dispatchEvent(new Event('rhystic_settings_changed'));
  };

  const handleToggleAutoBackup = (val: boolean) => {
    setAutoBackupEnabled(val);
    localStorage.setItem('autoBackupEnabled', String(val));
  };

  const handleChangeImageCacheQuota = (val: string) => {
    setImageCacheQuota(val);
    localStorage.setItem('imageCacheQuota', val);
  };

  const loadCacheStats = async () => {
    try {
      const res = await invoke<any>('get_cache_stats');
      if (res) setCacheStats(res);
    } catch (e) {
      console.error('Failed to get cache stats:', e);
    }
  };

  const [cosmeticAssetStats, setCosmeticAssetStats] = useState<{
    sleeves_count: number;
    pets_count: number;
    emotes_count: number;
    size_bytes: number;
  } | null>(null);

  const loadAvatarCacheStats = async () => {
    try {
      const [res, cosRes] = await Promise.all([
        invoke<any>('get_avatar_cache_stats'),
        invoke<any>('get_cosmetic_asset_index').catch(() => null),
      ]);
      if (res) setAvatarCacheStats(res);
      if (cosRes?.stats) setCosmeticAssetStats(cosRes.stats);
    } catch (e) {
      console.error('Failed to get cosmetic cache stats:', e);
    }
  };

  const loadDbStats = async () => {
    try {
      const res = await invoke<any>('get_database_stats');
      if (res) setDbStats(res);
    } catch (e) {
      console.error('Failed to get database stats:', e);
    }
  };

  const loadCardDbStatus = async () => {
    try {
      const res = await invoke<any>('get_raw_card_db_status');
      if (res) setCardDbStatus(res);
    } catch (e) {
      console.error('Failed to get card database status:', e);
    }
  };

  useEffect(() => {
    loadCacheStats();
    loadAvatarCacheStats();
    loadDbStats();
    loadCardDbStatus();
  }, []);

  const handleClearAvatarCache = async () => {
    setAvatarClearing(true);
    setAvatarClearSuccess(false);
    try {
      const res = await invoke<any>('clear_avatar_cache');
      if (res) setAvatarCacheStats(res);
      setAvatarClearSuccess(true);
      setTimeout(() => setAvatarClearSuccess(false), 3000);
    } catch (e) {
      console.error('Failed to clear avatar cache:', e);
    } finally {
      setAvatarClearing(false);
    }
  };

  const handleExtractAvatarsFromClient = async () => {
    setAvatarDownloading(true);
    setAvatarDownloadProgress('Step 1/2: Extracting avatars from MTGA client...');
    let unlisten: (() => void) | null = null;
    try {
      unlisten = await listen<string>('cosmetics-sync-progress', (ev) => {
        if (ev.payload) {
          setAvatarDownloadProgress(`Step 2/2: ${ev.payload}`);
        }
      });
      const avatarRes = await invoke<{ success: boolean; count: number; message: string }>('extract_avatars_from_mtga_client');
      setAvatarDownloadProgress(`Step 1/2 done (${avatarRes.count.toLocaleString()} avatars). Step 2/2: Scanning sleeves, companions & stickers...`);
      let cosmeticSummary = '';
      try {
        const cosRes = await invoke<{
          base_dir: string;
          index: { sleeves: Record<string, string>; pets: Record<string, string>; emotes: Record<string, string> };
          stats?: { sleeves_count: number; pets_count: number; emotes_count: number; size_bytes: number };
        }>('sync_cosmetic_assets');
        if (cosRes?.stats) {
          setCosmeticAssetStats(cosRes.stats);
          cosmeticSummary = ` + ${cosRes.stats.sleeves_count.toLocaleString()} sleeves, ${cosRes.stats.pets_count.toLocaleString()} companions, ${cosRes.stats.emotes_count.toLocaleString()} stickers/emotes`;
        } else if (cosRes?.index) {
          const sleeves = new Set(Object.values(cosRes.index.sleeves || {})).size;
          const pets = new Set(Object.values(cosRes.index.pets || {})).size;
          const emotes = new Set(Object.values(cosRes.index.emotes || {})).size;
          cosmeticSummary = ` + ${sleeves} sleeves, ${pets} companions, ${emotes} stickers/emotes`;
        }
        window.dispatchEvent(new CustomEvent('rhystic-cosmetic-assets-updated'));
      } catch (cosErr) {
        console.warn('Cosmetic asset extraction warning:', cosErr);
      }
      await loadAvatarCacheStats();
      setAvatarDownloadProgress(`${avatarRes.message}${cosmeticSummary}`);
      setTimeout(() => setAvatarDownloadProgress(null), 6000);
    } catch (e: any) {
      console.error('Synchronize cosmetics error:', e);
      setAvatarDownloadProgress(e?.toString() || 'Error synchronizing cosmetics from MTGA client');
    } finally {
      if (unlisten) unlisten();
      setAvatarDownloading(false);
    }
  };

  const handleSyncCardDb = async () => {
    setCardDbSyncing(true);
    setCardDbSyncResult(null);
    try {
      const res = await invoke<any>('sync_card_database');
      setCardDbSyncResult({
        success: res.success,
        count: res.card_count,
        elapsedMs: Number(res.elapsed_ms),
        error: res.error || undefined
      });
      await loadCardDbStatus();
      setTimeout(() => setCardDbSyncResult(null), 5000);
    } catch (e: any) {
      setCardDbSyncResult({
        success: false,
        count: 0,
        elapsedMs: 0,
        error: e?.toString() || 'Sync error'
      });
    } finally {
      setCardDbSyncing(false);
    }
  };

  const handleConfirmResetWizard = async () => {
    try {
      await invoke('reset_setup_wizard');
      setShowResetWizardModal(false);
      window.dispatchEvent(new CustomEvent('open-setup-wizard'));
    } catch (e) {
      console.error('Failed to reset setup wizard:', e);
    }
  };

  const handleClearCache = async () => {
    setCacheClearing(true);
    setCacheClearSuccess(false);
    try {
      const res = await invoke<any>('clear_image_cache');
      if (res) setCacheStats(res);
      setCacheClearSuccess(true);
      setTimeout(() => setCacheClearSuccess(false), 3000);
    } catch (e) {
      console.error('Failed to clear image cache:', e);
    } finally {
      setCacheClearing(false);
    }
  };

  const handlePreDownloadArt = async () => {
    setCacheDownloading(true);
    setDownloadProgress('Starting scan...');
    try {
      const colData = await invoke<any>('get_collection');
      const cards: any[] = colData?.cards || [];
      const distinctNames = Array.from(new Set(cards.map(c => c.name).filter(Boolean)));
      let downloaded = 0;
      for (let i = 0; i < distinctNames.length; i++) {
        const name = distinctNames[i];
        try {
          const cached = await invoke<string | null>('has_card_image', { name, version: 'art_crop' });
          if (!cached) {
            const url = `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}&format=image&version=art_crop`;
            const resp = await fetch(url);
            if (resp.ok) {
              const blob = await resp.blob();
              const arrayBuf = await blob.arrayBuffer();
              const data = Array.from(new Uint8Array(arrayBuf));
              await invoke('save_card_image', { name, version: 'art_crop', data });
              downloaded++;
            }
            await new Promise(r => setTimeout(r, 60));
          }
        } catch {}
        if (i % 10 === 0 || i === distinctNames.length - 1) {
          setDownloadProgress(`${i + 1}/${distinctNames.length} scanned (${downloaded} downloaded)`);
        }
      }
      await loadCacheStats();
      setDownloadProgress(`Done! ${downloaded} new images cached.`);
      setTimeout(() => setDownloadProgress(null), 4000);
    } catch (e) {
      console.error('Pre-download error:', e);
      setDownloadProgress('Error pre-downloading images');
    } finally {
      setCacheDownloading(false);
    }
  };

  const handleExportDb = async () => {
    setDbExporting(true);
    setDbExportSuccess(null);
    try {
      const now = new Date().toISOString().split('T')[0];
      const defaultFilename = `rhystic_backup_${now}.db`;
      const selected = await save({
        title: 'Export Rhystic Database Backup',
        defaultPath: defaultFilename,
        filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite'] }]
      });
      if (selected) {
        await invoke('export_database_backup', { destinationPath: selected });
        setDbExportSuccess('Backup saved successfully!');
        setTimeout(() => setDbExportSuccess(null), 4000);
      }
    } catch (e) {
      console.error('Failed to export DB:', e);
      setDbExportSuccess('Export failed: ' + String(e));
    } finally {
      setDbExporting(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await invoke<any>('get_set_metadata');
        if (!cancelled && res) {
          setSetMetaStatus({ known_count: res.known_count || 0, last_updated: res.last_updated || null });
        }
      } catch (e) {
        console.error('Failed to load set metadata status:', e);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const handleRefreshSets = async () => {
    setSetMetaBusy(true);
    setSetMetaResult(null);
    setSetMetaError(null);
    try {
      const resp = await fetch('https://api.scryfall.com/sets');
      if (!resp.ok) throw new Error(`Scryfall responded ${resp.status}`);
      const data = await resp.json();
      const sets = (data.data || []).map((s: any) => ({
        code: s.code,
        name: s.name,
        released_at: s.released_at || null,
      }));
      const res = await invoke<any>('refresh_set_metadata', { sets });
      setSetMetaResult(`Updated ${res.updated || 0} sets`);
      const status = await invoke<any>('get_set_metadata');
      if (status) setSetMetaStatus({ known_count: status.known_count || 0, last_updated: status.last_updated || null });
    } catch (e) {
      console.error('Failed to refresh set metadata:', e);
      setSetMetaError(String(e));
    } finally {
      setSetMetaBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const path = await invoke<string>('get_log_path');
        if (!cancelled) setLogPath(path);
      } catch (e) {
        console.error('Failed to load log path:', e);
      } finally {
        if (!cancelled) setLoadingPath(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const handleSaveConfig = async () => {
    try {
      const effective = await invoke<string>('set_log_path', { path: logPath });
      setLogPath(effective);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (e) {
      console.error('Failed to save log path:', e);
      setSavedSuccess(false);
    }
  };

  const handleBrowse = async () => {
    try {
      const selected = await open({
        title: 'Select MTG Arena Player.log',
        filters: [{ name: 'Player Log', extensions: ['log'] }],
        multiple: false,
      });
      if (typeof selected === 'string' && selected) {
        const effective = await invoke<string>('set_log_path', { path: selected });
        setLogPath(effective);
        setBrowseSuccess(true);
        setTimeout(() => setBrowseSuccess(false), 3000);
      }
    } catch (e) {
      console.error('Failed to pick log path:', e);
    }
  };

  const manaThemeOptions = [
    { id: 'white', label: 'White (Order)', symbol: 'W', color: '#E8E2CC', desc: 'Ivory & parchment highlights' },
    { id: 'blue', label: 'Blue (Progress)', symbol: 'U', color: '#4A7FA3', desc: 'Steel sapphire & intellect' },
    { id: 'black', label: 'Black (Ambition)', symbol: 'B', color: '#6B7280', desc: 'Charcoal obsidian & dark slate' },
    { id: 'red', label: 'Red (Chaos)', symbol: 'R', color: '#B8503A', desc: 'Warm ember & brick passion' },
    { id: 'green', label: 'Green (Nature)', symbol: 'G', color: '#4A7856', desc: 'Forest moss & primeval vigor' },
  ];

  const startupTabOptions = [
    { value: 'dashboard', label: 'Dashboard (Overview)' },
    { value: 'live', label: 'Live Match HUD' },
    { value: 'matches', label: 'Match History' },
    { value: 'ranked', label: 'Ranked Ladder' },
    { value: 'decks', label: 'Deck Library' },
    { value: 'pack_openings', label: 'Packs & Rewards' },
    { value: 'cosmetics', label: 'Cosmetics' },
    { value: 'collection', label: 'Card Library / Collection' },
    { value: 'achievements', label: 'Achievements (Trophy Case)' },
    { value: 'leaderboards', label: 'Leaderboards (Hall of Fame)' },
  ];

  const collectionSortOptions = [
    { value: 'released', label: 'Release Date (Newest First)' },
    { value: 'cmc', label: 'Mana Value (CMC)' },
    { value: 'rarity', label: 'Rarity (Mythic to Common)' },
    { value: 'name', label: 'Card Name (Alphabetical)' },
    { value: 'count', label: 'Ownership Count (4 to 0)' },
  ];

  const glassOpacityOptions = [
    { value: 'subtle', label: 'Subtle Glass (30% Tint · Max Ambient Art)' },
    { value: 'standard', label: 'Standard Obsidian Glass (50% Tint)' },
    { value: 'high', label: 'High Contrast Glass (75% Tint)' },
    { value: 'opaque', label: 'Opaque Obsidian (95% Tint · Min Art)' },
  ];

  const manaPipStyleOptions = [
    { value: 'graphic', label: 'Full Color Graphic Mana Pips' },
    { value: 'vector', label: 'Classic High-Contrast Vector Glyphs' },
    { value: 'text', label: 'Text Mana Codes {W}{U}{B}{R}{G}' },
  ];

  const autoExportFormatOptions = [
    { value: 'json', label: 'Full JSON Match Archive' },
    { value: 'csv', label: 'Standard CSV Spreadsheet Summary' },
  ];

  const imageCacheQuotaOptions = [
    { value: '500mb', label: '500 MB (Compact Cache)' },
    { value: '1gb', label: '1.0 GB (Recommended)' },
    { value: '2gb', label: '2.0 GB (Full Art Library)' },
    { value: 'unlimited', label: 'Unlimited (No Storage Cap)' },
  ];

  const tabs: { id: SettingsTab; label: string; icon: string }[] = [
    { id: 'general', label: 'General & Behavior', icon: 'ms-ability-prototype' },
    { id: 'appearance', label: 'Appearance & Themes', icon: 'ms-ability-party' },
    { id: 'connection', label: 'MTGA Connection', icon: 'ms-ability-adventure' },
    { id: 'storage', label: 'Storage & Database', icon: 'ms-library' },
    { id: 'about', label: 'About & Updates', icon: 'ms-battle' },
  ];

  // Search keyword matcher
  const q = searchQuery.trim().toLowerCase();

  const matchesSearch = (terms: string[]) => {
    if (!q) return true;
    return terms.some(t => t.toLowerCase().includes(q));
  };

  // Specific setting search matches
  const matchMinimize = matchesSearch(['minimize', 'tray', 'background', 'system tray', 'close', 'desktop', 'lifecycle', 'window']);
  const matchAutoSwitch = matchesSearch(['auto-switch', 'auto switch', 'live match', 'live hud', 'game start', 'automatic', 'tab switch']);
  const matchAlwaysOnTop = matchesSearch(['always on top', 'pin window', 'floating', 'overlay', 'window pin', 'hud pin', 'borderless']);
  const matchAutoOpenDeckTracker = matchesSearch(['deck tracker', 'live deck tracker', 'overlay', 'auto open', 'remember position', 'screen position', 'pop up', 'floating deck']);
  const matchAutoOpenDraftOverlay = matchesSearch(['draft', 'draft helper', 'draft overlay', 'live draft', 'auto open', 'pop up', '17lands']);
  const matchAudioCues = matchesSearch(['audio', 'sound', 'cues', 'sound effects', 'alerts', 'notifications', 'victory fanfare', 'chime']);
  const matchExcludeSparky = matchesSearch(['sparky', 'bot', 'tutorial', 'color challenge', 'exclude bot', 'practice', 'filter bot']);
  const matchAutoExport = matchesSearch(['auto-export', 'export', 'csv', 'json', 'spreadsheet', 'match archive', 'dump']);
  const matchConfirmDelete = matchesSearch(['confirm', 'delete', 'deleting', 'decks', 'deck library', 'remove deck', 'modal', 'confirmation']);
  const matchAllowDelete = matchesSearch(['delete matches', 'delete match', 'match deletion', 'trash', 'remove match', 'bin', 'purge match', 'history']);
  const matchStartupTab = matchesSearch(['startup', 'tab', 'default startup', 'navigation', 'dashboard', 'live hud', 'initial view']);
  const matchPersistDashboardPage = matchesSearch(['persist', 'remember dashboard', 'remember page', 'active page', 'dashboard page', 'default dashboard', 'switch page']);
  const matchCardInspectorView = matchesSearch(['card inspector', 'inspector', 'default view', 'single column', 'double column', 'triple column', 'card view', 'draft analytics', 'combat', 'play stats', 'accordion', 'expanded', 'collapsed', 'smart', 'automatic']);
  const matchSetupWizard = matchesSearch(['setup', 'wizard', 'assistant', 're-run', 'first-time', 'first time', 'scan', 'index', 'onboarding']);

  const matchThemes = matchesSearch(['theme', 'mana', 'color', 'identity', 'white', 'blue', 'black', 'red', 'green', 'accent', 'appearance', 'palette']);
  const matchGlassOpacity = matchesSearch(['glass', 'opacity', 'transparency', 'contrast', 'tint', 'backdrop', 'blur', 'obsidian']);
  const matchManaPipStyle = matchesSearch(['mana pip', 'pip style', 'symbols', 'vector', 'glyphs', 'text codes', 'graphic pips']);
  const matchCollectionSort = matchesSearch(['collection', 'sort', 'order', 'default sort', 'released', 'cmc', 'rarity', 'name', 'count', 'library']);
  const matchCompactMode = matchesSearch(['compact', 'card preview', 'slim', 'dense', 'rows', 'list']);
  const matchDeckFlair = matchesSearch(['deck box', 'visual flair', 'flair', 'stickers', 'win rate', 'stamps', 'mana pip', '3d', 'minimalist']);
  const matchBackground = matchesSearch(['background', 'card art', 'wallpaper', 'random', 'preset', 'no image', 'art', 'ambient', 'classic', 'modern', 'm15', '2015', 'frame', 'alpha', 'beta', 'texture', 'tiled', 'darkness', 'dark']);

  const matchLogPath = matchesSearch(['log', 'player.log', 'mtga', 'path', 'tailer', 'active log', 'browse', 'directory', 'connection', 'save config']);
  const matchLiveSync = matchesSearch(['live library sync', 'memory', 'memory reader', 'read only', 'collection sync', 'economy sync', 'rank sync', 'quest sync', 'snapshot', 'rollback', 'rhystic-memread']);
  const matchBo3Sideboard = matchesSearch(['sideboard', 'bo3', 'best of three', 'drawer', 'post-sideboard', 'game 2', 'game 3', 'segregation']);
  const matchInstallLocations = matchesSearch(['steam', 'proton', 'lutris', 'wine', 'native linux', 'locations', 'detailed logging', 'compatdata']);

  const matchDbStats = matchesSearch(['database', 'sqlite', 'db', 'backup', 'export', 'matches', 'file size', 'storage', 'disk path']);
  const matchAutoBackup = matchesSearch(['auto backup', 'automatic backup', 'weekly backup', 'scheduled backup', 'safety']);
  const matchImageCache = matchesSearch(['cache', 'image', 'illustrations', 'pre-download', 'clear cache', 'storage', 'scryfall', 'art crop']);
  const matchCacheQuota = matchesSearch(['quota', 'cache quota', 'storage cap', 'cache limit', 'disk space', '500mb', '1gb', '2gb']);
  const matchCardDbSync = matchesSearch(['universe', 'raw database', 'mtga universe', 'sync', 'cards', 're-sync', 'cards_cache', 'indexing']);
  const matchSetCatalog = matchesSearch(['scryfall', 'set catalog', 'sets', 'metadata', 'update sets', 'release dates', 'known sets']);

  const matchAboutSummary = matchesSearch(['about', 'version', 'rhystic tracker', 'tauri', 'rust', 'webkit', 'sqlite', 'license', 'open source', 'framework']);
  const matchLegal = matchesSearch(['legal', 'wizards of the coast', 'fan content', 'disclaimer', 'copyright', 'scryfall api', 'attribution', 'policy']);
  const matchUpdater = matchesSearch(['update', 'updates', 'updater', 'check for updates', 'auto update', 'automatically check', 'update now', 'new version', 'release notes']);

  const matchingCount = useMemo(() => {
    if (!q) return 0;
    let count = 0;
    if (matchMinimize) count++;
    if (matchAutoSwitch) count++;
    if (matchAlwaysOnTop) count++;
    if (matchAudioCues) count++;
    if (matchExcludeSparky) count++;
    if (matchAutoExport) count++;
    if (matchConfirmDelete) count++;
    if (matchAllowDelete) count++;
    if (matchStartupTab) count++;
    if (matchPersistDashboardPage) count++;
    if (matchCardInspectorView) count++;
    if (matchSetupWizard) count++;
    if (matchThemes) count++;
    if (matchGlassOpacity) count++;
    if (matchManaPipStyle) count++;
    if (matchCollectionSort) count++;
    if (matchCompactMode) count++;
    if (matchDeckFlair) count++;
    if (matchBackground) count++;
    if (matchLogPath) count++;
    if (matchLiveSync) count++;
    if (matchBo3Sideboard) count++;
    if (matchInstallLocations) count++;
    if (matchDbStats) count++;
    if (matchAutoBackup) count++;
    if (matchImageCache) count++;
    if (matchCacheQuota) count++;
    if (matchCardDbSync) count++;
    if (matchSetCatalog) count++;
    if (matchAboutSummary) count++;
    if (matchLegal) count++;
    if (matchUpdater) count++;
    return count;
  }, [
    q, matchMinimize, matchAutoSwitch, matchAlwaysOnTop, matchAudioCues, matchExcludeSparky, matchAutoExport,
    matchConfirmDelete, matchAllowDelete, matchStartupTab, matchPersistDashboardPage, matchCardInspectorView, matchSetupWizard, matchThemes, matchGlassOpacity,
    matchManaPipStyle, matchCollectionSort, matchCompactMode, matchDeckFlair, matchBackground,
    matchLogPath, matchLiveSync, matchBo3Sideboard, matchInstallLocations, matchDbStats, matchAutoBackup, matchImageCache,
    matchCacheQuota, matchCardDbSync, matchSetCatalog, matchAboutSummary, matchLegal, matchUpdater
  ]);

  const isSearching = q.length > 0;

  return (
    <div className="flex-1 min-h-0 flex flex-col space-y-3 px-8 py-4 overflow-hidden select-none">
      {/* 1. TOP HEADER */}
      <div className="flex items-center justify-between pb-2 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="ms ms-ability-prototype text-2xl" style={{ color: accentColor }} />
          <h1 className="text-[28px] font-display font-bold tracking-[0.12em] uppercase text-white leading-none">
            SETTINGS
          </h1>
          <span className="text-sm text-neutral-400 font-sans ml-2">
            (v{version}{isTestEnv ? ' · Test Environment' : ''})
          </span>
        </div>
      </div>

      {/* 2. TOP FILTER & CONTROLS TOOLBAR */}
      <div className="shrink-0 flex items-center gap-2.5 pb-1 flex-wrap">
        {/* Universal Search Filter */}
        <div className="relative w-64 shrink-0 h-8 flex items-center">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
          <input
            type="text"
            placeholder="Search settings..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-8 py-1.5 text-sm rounded-none rt-panel-inset hover:bg-[var(--rt-panel-elevated)] focus:bg-[var(--rt-panel-elevated)] text-white placeholder:text-neutral-500 focus:outline-none transition-colors font-sans"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
              title="Clear search"
            >
              <XIcon className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Category Navigation Tabs */}
        <div className="rt-panel-inset flex items-center border border-white/10 p-0.5 gap-0.5">
          {tabs.map((tab) => {
            const isActive = !isSearching && activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id);
                  if (searchQuery) setSearchQuery('');
                }}
                className={`flex items-center gap-1.5 px-3 py-1 text-sm font-mono uppercase tracking-wider transition-all cursor-pointer border rounded-none ${
                  isActive
                    ? 'rt-tab-selected shadow-sm'
                    : 'rt-tab-unselected'
                }`}
              >
                <span className={`ms ${tab.icon} text-sm`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {isSearching && (
          <span className="text-sm font-mono text-neutral-400 ml-1">
            ({matchingCount} {matchingCount === 1 ? 'setting' : 'settings'} found)
          </span>
        )}
      </div>

      {/* 3. MAIN CONTENT BODY - Centered column */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar rt-panel border border-white/10 p-6">
        <div className="max-w-5xl w-full space-y-6 mx-auto">

          {/* Empty Search Result */}
          {isSearching && matchingCount === 0 && (
            <div className="py-24 text-center space-y-3">
              <div className="w-14 h-14 rt-panel-elevated border border-white/10 flex items-center justify-center text-neutral-500 mx-auto">
                <Search className="w-6 h-6 opacity-40" />
              </div>
              <h3 className="text-lg font-sans font-bold tracking-wide uppercase text-white">
                No Settings Match "{searchQuery}"
              </h3>
              <p className="text-sm font-sans text-neutral-400 max-w-md mx-auto leading-relaxed">
                Try searching for keywords like <code className="font-mono text-neutral-300">tray</code>, <code className="font-mono text-neutral-300">delete</code>, <code className="font-mono text-neutral-300">theme</code>, <code className="font-mono text-neutral-300">sparky</code>, or <code className="font-mono text-neutral-300">backup</code>.
              </p>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SECTION: GENERAL & BEHAVIOR                                              */}
          {/* ========================================================================= */}
          {(!isSearching ? activeTab === 'general' : (matchMinimize || matchAutoSwitch || matchAlwaysOnTop || matchAutoOpenDeckTracker || matchAutoOpenDraftOverlay || matchAudioCues || matchExcludeSparky || matchAutoExport || matchConfirmDelete || matchAllowDelete || matchStartupTab || matchPersistDashboardPage || matchCardInspectorView || matchSetupWizard)) && (
            <GeneralTab
              palette={palette}
              isSearching={isSearching}
              matchMinimize={matchMinimize}
              matchAutoSwitch={matchAutoSwitch}
              matchAlwaysOnTop={matchAlwaysOnTop}
              matchAutoOpenDeckTracker={matchAutoOpenDeckTracker}
              matchAutoOpenDraftOverlay={matchAutoOpenDraftOverlay}
              matchAudioCues={matchAudioCues}
              matchExcludeSparky={matchExcludeSparky}
              matchConfirmDelete={matchConfirmDelete}
              matchAllowDelete={matchAllowDelete}
              matchAutoExport={matchAutoExport}
              matchStartupTab={matchStartupTab}
              matchPersistDashboardPage={matchPersistDashboardPage}
              matchCardInspectorView={matchCardInspectorView}
              matchSetupWizard={matchSetupWizard}
              minimizeToTray={minimizeToTray}
              autoSwitchLiveHud={autoSwitchLiveHud}
              liveHudAlwaysOnTop={liveHudAlwaysOnTop}
              autoOpenDeckTracker={autoOpenDeckTracker}
              rememberDeckTrackerPosition={rememberDeckTrackerPosition}
              autoOpenDraftOverlay={autoOpenDraftOverlay}
              excludeSparkyMatches={excludeSparkyMatches}
              enableAudioCues={enableAudioCues}
              confirmDeckDelete={confirmDeckDelete}
              allowMatchDeletion={allowMatchDeletion}
              autoExportMatches={autoExportMatches}
              autoExportFormat={autoExportFormat}
              defaultStartupTab={defaultStartupTab}
              persistDashboardPage={persistDashboardPage}
              cardInspectorDefaultView={cardInspectorDefaultView}
              cardInspectorDraftMode={cardInspectorDraftMode}
              cardInspectorStatsMode={cardInspectorStatsMode}
              autoExportFormatOptions={autoExportFormatOptions}
              startupTabOptions={startupTabOptions}
              onToggleMinimizeToTray={handleToggleMinimizeToTray}
              onToggleAutoSwitchLiveHud={handleToggleAutoSwitchLiveHud}
              onToggleAlwaysOnTop={handleToggleAlwaysOnTop}
              onToggleAutoOpenDeckTracker={handleToggleAutoOpenDeckTracker}
              onToggleRememberDeckTrackerPosition={handleToggleRememberDeckTrackerPosition}
              onToggleAutoOpenDraftOverlay={handleToggleAutoOpenDraftOverlay}
              onToggleExcludeSparky={handleToggleExcludeSparky}
              onToggleAudioCues={handleToggleAudioCues}
              onToggleConfirmDeckDelete={handleToggleConfirmDeckDelete}
              onToggleAllowMatchDeletion={handleToggleAllowMatchDeletion}
              onToggleAutoExport={handleToggleAutoExport}
              onChangeAutoExportFormat={handleChangeAutoExportFormat}
              onChangeDefaultStartupTab={handleChangeDefaultStartupTab}
              onTogglePersistDashboardPage={handleTogglePersistDashboardPage}
              onChangeCardInspectorDefaultView={handleChangeCardInspectorDefaultView}
              onChangeCardInspectorDraftMode={handleChangeCardInspectorDraftMode}
              onChangeCardInspectorStatsMode={handleChangeCardInspectorStatsMode}
              onOpenResetWizardModal={() => setShowResetWizardModal(true)}
            />
          )}

          {/* ========================================================================= */}
          {/* SECTION: APPEARANCE & THEMES                                             */}
          {/* ========================================================================= */}
          {(!isSearching ? activeTab === 'appearance' : (matchThemes || matchGlassOpacity || matchManaPipStyle || matchCollectionSort || matchCompactMode || matchDeckFlair || matchBackground)) && (
            <AppearanceTab
              palette={palette}
              isSearching={isSearching}
              matchThemes={matchThemes}
              matchGlassOpacity={matchGlassOpacity}
              matchManaPipStyle={matchManaPipStyle}
              matchCollectionSort={matchCollectionSort}
              matchCompactMode={matchCompactMode}
              matchDeckFlair={matchDeckFlair}
              matchBackground={matchBackground}
              activeThemeId={activeThemeId}
              setActiveThemeId={setActiveThemeId}
              manaThemeOptions={manaThemeOptions}
              glassOpacity={glassOpacity}
              glassOpacityOptions={glassOpacityOptions}
              onChangeGlassOpacity={handleChangeGlassOpacity}
              manaPipStyle={manaPipStyle}
              manaPipStyleOptions={manaPipStyleOptions}
              onChangeManaPipStyle={handleChangeManaPipStyle}
              defaultCollectionSort={defaultCollectionSort}
              collectionSortOptions={collectionSortOptions}
              onChangeDefaultCollectionSort={handleChangeDefaultCollectionSort}
              compactCardsMode={compactCardsMode}
              onToggleCompactCardsMode={handleToggleCompactCardsMode}
              deckBoxFlair={deckBoxFlair}
              onToggleDeckBoxFlair={handleToggleDeckBoxFlair}
              bgMode={bgMode}
              bgPresets={bgPresets}
              onSetBgMode={handleSetBgMode}
              frameDarkness={frameDarkness}
              onChangeFrameDarkness={handleSetFrameDarkness}
              onOpenBgSearch={handleOpenBgSearch}
              onRemoveBgPreset={handleRemoveBgPreset}
            />
          )}

          {/* ========================================================================= */}
          {/* SECTION: MTGA CONNECTION & LOGS                                          */}
          {/* ========================================================================= */}
          {(!isSearching ? activeTab === 'connection' : (matchLogPath || matchBo3Sideboard || matchInstallLocations || matchLiveSync)) && (
            <ConnectionTab
              palette={palette}
              isSearching={isSearching}
              matchLogPath={matchLogPath}
              matchBo3Sideboard={matchBo3Sideboard}
              matchInstallLocations={matchInstallLocations}
              matchLiveSync={matchLiveSync}
              logPath={logPath}
              setLogPath={setLogPath}
              loadingPath={loadingPath}
              browseSuccess={browseSuccess}
              savedSuccess={savedSuccess}
              onBrowse={handleBrowse}
              onSaveConfig={handleSaveConfig}
              bo3SideboardTracking={bo3SideboardTracking}
              onToggleBo3Sideboard={handleToggleBo3Sideboard}
            />
          )}

          {/* ========================================================================= */}
          {/* SECTION: STORAGE, CACHE & DATABASE                                       */}
          {/* ========================================================================= */}
          {(!isSearching ? activeTab === 'storage' : (matchDbStats || matchAutoBackup || matchImageCache || matchCacheQuota || matchCardDbSync || matchSetCatalog)) && (
            <StorageTab
              palette={palette}
              isSearching={isSearching}
              matchDbStats={matchDbStats}
              matchAutoBackup={matchAutoBackup}
              matchImageCache={matchImageCache}
              matchCacheQuota={matchCacheQuota}
              matchCardDbSync={matchCardDbSync}
              matchSetCatalog={matchSetCatalog}
              dbStats={dbStats}
              autoBackupEnabled={autoBackupEnabled}
              dbExporting={dbExporting}
              dbExportSuccess={dbExportSuccess}
              onToggleAutoBackup={handleToggleAutoBackup}
              onExportDb={handleExportDb}
              cacheStats={cacheStats}
              imageCacheQuota={imageCacheQuota}
              imageCacheQuotaOptions={imageCacheQuotaOptions}
              cacheDownloading={cacheDownloading}
              cacheClearing={cacheClearing}
              downloadProgress={downloadProgress}
              cacheClearSuccess={cacheClearSuccess}
              onChangeImageCacheQuota={handleChangeImageCacheQuota}
              onPreDownloadArt={handlePreDownloadArt}
              onClearCache={handleClearCache}
              avatarCacheStats={avatarCacheStats}
              cosmeticAssetStats={cosmeticAssetStats}
              avatarDownloading={avatarDownloading}
              avatarClearing={avatarClearing}
              avatarDownloadProgress={avatarDownloadProgress}
              avatarClearSuccess={avatarClearSuccess}
              onExtractAvatarsFromClient={handleExtractAvatarsFromClient}
              onClearAvatarCache={handleClearAvatarCache}
              cardDbStatus={cardDbStatus}
              cardDbSyncing={cardDbSyncing}
              cardDbSyncResult={cardDbSyncResult}
              onSyncCardDb={handleSyncCardDb}
              setMetaStatus={setMetaStatus}
              setMetaBusy={setMetaBusy}
              setMetaResult={setMetaResult}
              setMetaError={setMetaError}
              onRefreshSets={handleRefreshSets}
            />
          )}

          {/* ========================================================================= */}
          {/* SECTION: ABOUT & UPDATES                                                 */}
          {/* ========================================================================= */}
          {(!isSearching ? activeTab === 'about' : (matchAboutSummary || matchLegal || matchUpdater)) && (
            <AboutTab
              isSearching={isSearching}
              matchAboutSummary={matchAboutSummary}
              matchLegal={matchLegal}
              matchUpdater={matchUpdater}
              version={version}
              updater={updater}
            />
          )}

        </div>
      </div>

      {/* Re-run Setup Wizard Modal */}
      {showResetWizardModal && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/85 select-none"
          onClick={() => setShowResetWizardModal(false)}
        >
          <div 
            className="w-full max-w-md rt-panel-solid border border-white/20 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-5 border-b border-white/10 flex items-center justify-between shrink-0 rt-panel-inset">
              <div className="flex items-center gap-2.5" style={{ color: MTG_COLORS.blue.text }}>
                <Sliders className="w-5 h-5" />
                <h3 className="text-base font-sans font-bold uppercase tracking-wide text-white">
                  Re-run Setup Wizard?
                </h3>
              </div>
              <button
                onClick={() => setShowResetWizardModal(false)}
                className="p-1 text-neutral-400 hover:text-white transition-colors cursor-pointer"
              >
                <XIcon className="w-4 h-4" />
              </button>
            </div>
            
            <div className="p-5 space-y-4">
              <p className="text-sm text-neutral-300 leading-relaxed font-sans">
                This will re-launch the initial setup wizard to verify your MTGA log path and re-index the card database. 
                <br /><br />
                <strong style={{ color: MTG_COLORS.green.text }}>Your match history and deck lists will not be affected or deleted.</strong>
              </p>
            </div>

            <div className="p-4 border-t border-white/10 flex items-center justify-end gap-2.5 rt-panel-inset">
              <button
                onClick={() => setShowResetWizardModal(false)}
                className="px-4 py-1.5 border border-white/10 hover:border-white/20 text-sm font-mono uppercase tracking-wider text-neutral-400 hover:text-white transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmResetWizard}
                style={{ backgroundColor: MTG_COLORS.blue.bg, borderColor: MTG_COLORS.blue.border }}
                className="px-4 py-1.5 border hover:brightness-125 text-sm font-mono font-bold uppercase tracking-wider text-white transition-all cursor-pointer"
              >
                Launch Setup Wizard
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Background Card Search Modal */}
      {bgSearchOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center p-6 bg-black/85 select-none"
          onClick={() => setBgSearchOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[80vh] flex flex-col rt-panel-solid border border-white/20 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-5 border-b border-white/10 flex items-center justify-between shrink-0 rt-panel-inset">
              <div>
                <h3 className="text-base font-sans font-bold uppercase tracking-wide text-white">
                  Set Background — {BG_WINDOWS.find(w => w.id === bgSearchTab)?.label}
                </h3>
                <div className="flex items-center gap-3 mt-2">
                  <button
                    onClick={() => setBgSearchType('card')}
                    className={`text-sm font-mono uppercase tracking-wider pb-0.5 border-b-2 transition-colors cursor-pointer ${
                      bgSearchType === 'card'
                        ? 'text-white border-white'
                        : 'text-neutral-400 border-transparent hover:text-neutral-200'
                    }`}
                  >
                    Card Library
                  </button>
                  <button
                    onClick={() => setBgSearchType('custom')}
                    className={`text-sm font-mono uppercase tracking-wider pb-0.5 border-b-2 transition-colors cursor-pointer ${
                      bgSearchType === 'custom'
                        ? 'text-white border-white'
                        : 'text-neutral-400 border-transparent hover:text-neutral-200'
                    }`}
                  >
                    Custom Image
                  </button>
                </div>
              </div>
              <button
                onClick={() => setBgSearchOpen(false)}
                className="p-1 text-neutral-400 hover:text-white transition-colors cursor-pointer"
              >
                <XIcon className="w-4 h-4" />
              </button>
            </div>

            {bgSearchType === 'card' ? (
              <>
                {/* Search input */}
                <div className="px-4 py-3 border-b border-white/10">
                  <div className="relative h-8 flex items-center">
                    <Search className="w-3.5 h-3.5 absolute left-3 text-neutral-400 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Search full card library..."
                      value={bgSearchQuery}
                      onChange={(e) => handleBgSearchChange(e.target.value)}
                      className="w-full pl-9 pr-3 py-1.5 text-sm rounded-none rt-panel-inset hover:bg-[var(--rt-panel-elevated)] focus:bg-[var(--rt-panel-elevated)] text-white placeholder:text-neutral-500 focus:outline-none transition-colors font-sans"
                      autoFocus
                    />
                  </div>
                </div>

                {/* Results */}
                <div className="flex-1 overflow-y-auto custom-scrollbar">
                  {bgSearchResults.length === 0 && bgSearchQuery.length > 0 && (
                    <div className="py-12 text-center text-sm font-mono text-neutral-500">
                      No cards found for "{bgSearchQuery}"
                    </div>
                  )}
                  {bgSearchResults.map((card: any) => (
                    <button
                      key={card.grp_id || card.name}
                      onClick={() => setBgSearchSelected(card)}
                      className={`w-full flex items-center gap-3 px-4 py-2.5 text-left border-b border-white/5 transition-colors cursor-pointer ${
                        bgSearchSelected?.name === card.name
                          ? 'bg-white/[0.1] border-white/20'
                          : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="w-8 h-8 border border-white/10 bg-neutral-900 overflow-hidden shrink-0">
                        <CardImage
                          name={card.name}
                          version="art_crop"
                          className="w-full h-full"
                          alt=""
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-sans font-semibold text-neutral-100 truncate">{card.name}</p>
                        <p className="text-[12px] font-mono text-neutral-500 truncate">{card.set_name || card.set_code || ''}</p>
                      </div>
                    </button>
                  ))}
                </div>

                {/* Footer: Confirm */}
                <div className="p-4 border-t border-white/10 flex justify-end gap-2 rt-panel-inset">
                  <button
                    onClick={() => setBgSearchOpen(false)}
                    className="px-3 py-1.5 text-sm font-mono uppercase tracking-wider text-neutral-400 hover:text-white transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  {bgSearchSelected && (
                    <button
                      onClick={() => handleConfirmBgPreset(bgSearchSelected.name)}
                      className="px-4 py-1.5 text-sm font-mono uppercase tracking-wider font-bold text-white border border-white/30 bg-white/10 hover:bg-white/20 transition-colors cursor-pointer"
                    >
                      Confirm
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="p-6 space-y-4">
                <p className="text-sm font-sans text-neutral-300">
                  Choose any custom image file (PNG, JPG, WebP) from your computer. The image is automatically scaled down (max 1920×1080) and compressed to ensure fast rendering with blurred glass styling.
                </p>

                {bgCustomError && (
                  <div className="p-3 border border-rose-500/30 bg-rose-500/10 text-rose-300 text-sm font-mono">
                    {bgCustomError}
                  </div>
                )}

                <div className="flex flex-col items-center justify-center p-8 border-2 border-dashed border-white/15 rt-panel-elevated hover:bg-white/[0.09] transition-colors rounded-none">
                  <ImageIcon className="w-10 h-10 text-neutral-400 mb-3" />
                  <button
                    onClick={handleCustomImageUpload}
                    disabled={bgCustomUploading}
                    className="px-4 py-2 border border-white/30 bg-white/10 hover:bg-white/20 text-white text-sm font-mono uppercase tracking-wider font-bold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {bgCustomUploading ? 'Optimizing & Saving…' : 'Select Image File…'}
                  </button>
                  <span className="text-[12px] font-mono text-neutral-500 mt-2">
                    Supports PNG, JPG, JPEG, WebP, AVIF
                  </span>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    onClick={() => setBgSearchOpen(false)}
                    className="px-3 py-1.5 text-sm font-mono uppercase tracking-wider text-neutral-400 hover:text-white transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default SettingsView;
