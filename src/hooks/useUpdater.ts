import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export const RHYSTIC_RELEASES_URL =
  'https://github.com/Balthazzahr/Rhystic-Tracker/releases';

const AUTO_CHECK_STORAGE_KEY = 'rhystic_auto_check_updates';

export type UpdaterPhase =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'installed'
  | 'error'
  | 'disabled';

export interface AvailableUpdate {
  version: string;
  date: string | null;
  notes: string | null;
}

export interface UpdateProgress {
  downloaded: number;
  total: number | null;
}

interface UpdaterInfo {
  enabled: boolean;
  current_version: string;
  disabled_reason: string | null;
  releases_url: string;
}

interface UpdateCheckResult {
  enabled: boolean;
  current_version: string;
  available: boolean;
  version: string | null;
  date: string | null;
  notes: string | null;
  disabled_reason: string | null;
}

export interface UpdaterController {
  infoLoaded: boolean;
  enabled: boolean;
  currentVersion: string;
  disabledReason: string | null;
  releasesUrl: string;
  phase: UpdaterPhase;
  update: AvailableUpdate | null;
  progress: UpdateProgress | null;
  error: string | null;
  dismissed: boolean;
  autoCheck: boolean;
  liveMatchActive: boolean;
  lastCheckedAt: number | null;
  setAutoCheck: (value: boolean) => void;
  check: (manual?: boolean) => Promise<void>;
  startUpdate: () => Promise<void>;
  install: () => Promise<void>;
  retry: () => Promise<void>;
  dismissBanner: () => void;
  openReleaseNotes: () => void;
}

export function formatUpdateBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function useUpdater(liveMatchActive: boolean): UpdaterController {
  const [infoLoaded, setInfoLoaded] = useState(false);
  const [info, setInfo] = useState<UpdaterInfo>({
    enabled: false,
    current_version: '',
    disabled_reason: null,
    releases_url: RHYSTIC_RELEASES_URL,
  });
  const [phase, setPhaseState] = useState<UpdaterPhase>('idle');
  const [update, setUpdateState] = useState<AvailableUpdate | null>(null);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [autoCheck, setAutoCheckState] = useState(() => {
    return localStorage.getItem(AUTO_CHECK_STORAGE_KEY) !== 'false';
  });
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);

  const phaseRef = useRef<UpdaterPhase>('idle');
  const updateRef = useRef<AvailableUpdate | null>(null);
  const liveMatchActiveRef = useRef(liveMatchActive);
  const enabledRef = useRef(false);

  useEffect(() => {
    liveMatchActiveRef.current = liveMatchActive;
  }, [liveMatchActive]);

  const setPhase = useCallback((next: UpdaterPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const setUpdate = useCallback((next: AvailableUpdate | null) => {
    updateRef.current = next;
    setUpdateState(next);
  }, []);

  // Load updater capability + version from the Rust guard.
  useEffect(() => {
    let cancelled = false;
    invoke<UpdaterInfo>('get_updater_info')
      .then((data) => {
        if (cancelled) return;
        enabledRef.current = Boolean(data?.enabled);
        setInfo({
          enabled: Boolean(data?.enabled),
          current_version: data?.current_version || '',
          disabled_reason: data?.disabled_reason || null,
          releases_url: data?.releases_url || RHYSTIC_RELEASES_URL,
        });
        setInfoLoaded(true);
        if (!data?.enabled) setPhase('disabled');
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load updater info:', err);
        enabledRef.current = false;
        setInfo({
          enabled: false,
          current_version: '',
          disabled_reason: 'Updater information is unavailable',
          releases_url: RHYSTIC_RELEASES_URL,
        });
        setInfoLoaded(true);
        setPhase('disabled');
      });
    return () => {
      cancelled = true;
    };
  }, [setPhase]);

  // Live download / install events from the Rust command.
  useEffect(() => {
    const unlisteners: Promise<() => void>[] = [
      listen<UpdateProgress>('updater://download-progress', (event) => {
        if (event.payload) setProgress(event.payload);
      }),
      listen('updater://download-finished', () => {
        setProgress((prev) => {
          const done = prev?.total ?? prev?.downloaded ?? 0;
          return { downloaded: done, total: done };
        });
      }),
      listen<{ phase?: string }>('updater://status', (event) => {
        const next = event.payload?.phase;
        if (next === 'downloading') setPhase('downloading');
        else if (next === 'installing') setPhase('installing');
        else if (next === 'installed') setPhase('installed');
      }),
    ];
    return () => {
      unlisteners.forEach((pending) => {
        pending
          .then((unlisten) => unlisten())
          .catch(() => undefined);
      });
    };
  }, [setPhase]);

  const setAutoCheck = useCallback((value: boolean) => {
    setAutoCheckState(value);
    try {
      localStorage.setItem(AUTO_CHECK_STORAGE_KEY, value ? 'true' : 'false');
    } catch {
      // localStorage unavailable — preference lives for this session only.
    }
  }, []);

  const check = useCallback(
    async (manual = false) => {
      if (!enabledRef.current) {
        if (manual) setPhase('disabled');
        return;
      }
      const currentPhase = phaseRef.current;
      if (
        currentPhase === 'downloading' ||
        currentPhase === 'ready' ||
        currentPhase === 'installing' ||
        currentPhase === 'installed'
      ) {
        return;
      }
      if (manual) {
        setError(null);
        setPhase('checking');
      }
      try {
        const result = await invoke<UpdateCheckResult>('check_for_updates');
        setLastCheckedAt(Date.now());
        if (!result.enabled) {
          enabledRef.current = false;
          setPhase('disabled');
          return;
        }
        if (result.available && result.version) {
          setUpdate({
            version: result.version,
            date: result.date ?? null,
            notes: result.notes ?? null,
          });
          setDismissed(false);
          setPhase('available');
        } else {
          setUpdate(null);
          setPhase(manual ? 'up_to_date' : 'idle');
        }
      } catch (err) {
        if (manual) {
          setError(String(err));
          setPhase('error');
        }
        // Automatic startup checks fail silently (offline / GitHub unreachable).
      }
    },
    [setPhase, setUpdate]
  );

  // Delayed, non-blocking startup check. Never reaches the network in Test
  // Environment because the backend reports updates disabled.
  useEffect(() => {
    if (!infoLoaded || !info.enabled || !autoCheck) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) void check(false);
    }, 5000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // Only run for the initial loaded/enabled preference state, not on every
    // state transition caused by the check itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [infoLoaded, info.enabled]);

  const installInternal = useCallback(async () => {
    setError(null);
    setPhase('installing');
    try {
      await invoke('install_update');
      setPhase('installed');
    } catch (err) {
      setError(String(err));
      setPhase('error');
    }
  }, [setPhase]);

  const startUpdate = useCallback(async () => {
    if (!enabledRef.current || !updateRef.current) return;
    const currentPhase = phaseRef.current;
    if (
      currentPhase === 'downloading' ||
      currentPhase === 'installing' ||
      currentPhase === 'installed'
    ) {
      return;
    }
    if (currentPhase === 'ready') return;
    setError(null);
    setDismissed(false);
    setProgress({ downloaded: 0, total: null });
    setPhase('downloading');
    try {
      await invoke<{ version: string; size_bytes: number }>('download_update');
      setProgress((prev) => {
        const done = prev?.total ?? prev?.downloaded ?? 0;
        return { downloaded: done, total: done };
      });
      setPhase('ready');
      // Single-click flow: install + relaunch immediately unless a live match
      // is in progress. If a match is active, the user installs after it ends.
      if (!liveMatchActiveRef.current) {
        await installInternal();
      }
    } catch (err) {
      setError(String(err));
      setPhase('error');
    }
  }, [installInternal, setPhase]);

  const install = useCallback(async () => {
    if (liveMatchActiveRef.current) return;
    if (phaseRef.current !== 'ready') return;
    await installInternal();
  }, [installInternal]);

  const retry = useCallback(async () => {
    if (!updateRef.current) {
      await check(true);
      return;
    }
    // A failed install discards the prepared bytes, so re-download + install.
    setPhase('available');
    await startUpdate();
  }, [check, setPhase, startUpdate]);

  const dismissBanner = useCallback(() => {
    setDismissed(true);
  }, []);

  const openReleaseNotes = useCallback(() => {
    invoke('open_external_url', {
      url: info.releases_url || RHYSTIC_RELEASES_URL,
    }).catch(console.error);
  }, [info.releases_url]);

  return {
    infoLoaded,
    enabled: info.enabled,
    currentVersion: info.current_version,
    disabledReason: info.disabled_reason,
    releasesUrl: info.releases_url,
    phase,
    update,
    progress,
    error,
    dismissed,
    autoCheck,
    liveMatchActive,
    lastCheckedAt,
    setAutoCheck,
    check,
    startUpdate,
    install,
    retry,
    dismissBanner,
    openReleaseNotes,
  };
}
