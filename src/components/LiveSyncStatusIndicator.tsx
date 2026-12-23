import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Power, RefreshCw } from 'lucide-react';

type Access =
  | { state: 'unsupported' }
  | { state: 'ready'; transport: string; helper: string | null; mtga_running: boolean }
  | { state: 'needs_permission'; helper: string | null; ptrace_scope: number | null; detail: string }
  | { state: 'blocked'; helper: string | null };

type LastSync = {
  outcome: 'synced' | 'unchanged' | 'partial' | 'failed';
  at: string;
  transport: string;
  elapsed_ms: number;
  detail?: string;
};

type LiveSyncStatus = {
  enabled: boolean;
  platform: string;
  can_elevate: boolean;
  access: Access;
  last_sync: LastSync | null;
};

interface LiveSyncStatusIndicatorProps {
  isCollapsed: boolean;
  onOpenSettings?: () => void;
}

type Tone = 'on' | 'off' | 'error';

interface StatusView {
  tone: Tone;
  label: string;
  detail: string;
  pulse: boolean;
}

const TONE_STYLES: Record<Tone, { bg: string; border: string; dot: string; text: string; glow: string }> = {
  on: {
    bg: 'rgba(74, 120, 86, 0.18)',
    border: 'rgba(118, 163, 130, 0.55)',
    dot: '#63C7A0',
    text: '#E7F3EC',
    glow: 'rgba(99, 199, 160, 0.45)',
  },
  off: {
    bg: 'rgba(255, 255, 255, 0.035)',
    border: 'rgba(255, 255, 255, 0.14)',
    dot: '#6B7280',
    text: '#A3A3A3',
    glow: 'rgba(107, 114, 128, 0.35)',
  },
  error: {
    bg: 'rgba(184, 80, 58, 0.16)',
    border: 'rgba(213, 124, 105, 0.55)',
    dot: '#D57C69',
    text: '#F2D5CF',
    glow: 'rgba(213, 124, 105, 0.4)',
  },
};

const SYNC_OUTCOME_LABELS: Record<LastSync['outcome'], string> = {
  synced: 'Synced',
  unchanged: 'Up to date',
  partial: 'Partial',
  failed: 'Failed',
};

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Keep the displayed state short and actionable; detailed setup lives in Settings. */
function describeStatus(status: LiveSyncStatus | null): StatusView {
  if (!status) {
    return {
      tone: 'off',
      label: 'Checking…',
      detail: 'Checking Live Library Sync status.',
      pulse: false,
    };
  }
  if (!status.enabled) {
    return {
      tone: 'off',
      label: 'Live Sync Off',
      detail: 'Turn on to read exact collection, economy, rank and quests from the client.',
      pulse: false,
    };
  }
  const access = status.access;
  if (status.platform === 'macos' || status.platform === 'windows' || access.state === 'unsupported') {
    return {
      tone: 'error',
      label: 'Not Available',
      detail: 'Live Library Sync memory reading is currently Linux-only.',
      pulse: false,
    };
  }
  if (access.state === 'blocked') {
    return {
      tone: 'error',
      label: 'Live Sync Error',
      detail: 'Kernel ptrace is disabled. Review the helper setup in Settings.',
      pulse: false,
    };
  }
  if (access.state === 'needs_permission') {
    return {
      tone: 'error',
      label: 'Live Sync Error',
      detail: 'Arena memory access was refused. Finish helper setup or use Sync as Admin in Settings.',
      pulse: false,
    };
  }
  if (access.state === 'ready') {
    if (!access.mtga_running) {
      return {
        tone: 'error',
        label: 'Arena Not Running',
        detail: 'MTG Arena is not running. Open the client to sync.',
        pulse: false,
      };
    }
    if (status.last_sync?.outcome === 'failed') {
      const reason = (status.last_sync.detail ?? '').toLowerCase();
      // A stale "not running" failure clears as soon as the client is back and the next sync runs.
      if (!reason.includes('not running')) {
        return {
          tone: 'error',
          label: 'Live Sync Error',
          detail: status.last_sync.detail
            ? `Last sync failed: ${status.last_sync.detail}`
            : 'Last sync failed. Review Settings.',
          pulse: false,
        };
      }
    }
    return {
      tone: 'on',
      label: 'Live Sync On',
      detail:
        access.transport === 'helper'
          ? 'Reading your profile from MTG Arena via the rhystic-memread helper.'
          : 'Reading your profile directly from the running MTG Arena client.',
      pulse: true,
    };
  }
  return {
    tone: 'off',
    label: 'Live Sync Off',
    detail: 'Turn on to read exact collection, economy, rank and quests from the client.',
    pulse: false,
  };
}

export const LiveSyncStatusIndicator: React.FC<LiveSyncStatusIndicatorProps> = ({
  isCollapsed,
  onOpenSettings,
}) => {
  const [status, setStatus] = useState<LiveSyncStatus | null>(null);
  const [toggling, setToggling] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await invoke<LiveSyncStatus>('get_live_library_sync_status');
      setStatus(next);
    } catch {
      // Keep the last known status if a refresh fails.
    }
  }, []);

  useEffect(() => {
    refresh();

    const onChanged = () => {
      refresh();
    };
    window.addEventListener('rhystic-live-sync-changed', onChanged);
    window.addEventListener('focus', onChanged);
    const unlistenSynced = listen('live-library-synced', onChanged);

    return () => {
      window.removeEventListener('rhystic-live-sync-changed', onChanged);
      window.removeEventListener('focus', onChanged);
      unlistenSynced.then((f) => f());
    };
  }, [refresh]);

  // Poll only while enabled so client open/closed state and last-sync errors stay current.
  useEffect(() => {
    if (!status?.enabled) return;
    const id = window.setInterval(() => {
      refresh();
    }, 5000);
    return () => window.clearInterval(id);
  }, [status?.enabled, refresh]);

  const view = useMemo(() => describeStatus(status), [status]);
  const colors = TONE_STYLES[view.tone];
  const enabled = Boolean(status?.enabled);
  const canToggle = Boolean(status) && !toggling;

  const toggle = async () => {
    if (!status || toggling) return;
    const nextEnabled = !status.enabled;
    setToggling(true);
    setToggleError(null);
    try {
      await invoke<boolean>('set_live_library_sync_enabled', { enabled: nextEnabled });
      setStatus((prev) => (prev ? { ...prev, enabled: nextEnabled } : prev));
      window.dispatchEvent(new Event('rhystic-live-sync-changed'));
      if (nextEnabled) {
        invoke('sync_live_library_now')
          .catch(() => {})
          .finally(() => {
            refresh();
          });
      }
    } catch (e) {
      setToggleError(String(e));
    } finally {
      setToggling(false);
    }
  };

  const lastSync = status?.last_sync ?? null;
  const lastSyncColor =
    lastSync?.outcome === 'synced'
      ? TONE_STYLES.on.dot
      : lastSync?.outcome === 'failed'
        ? TONE_STYLES.error.dot
        : lastSync?.outcome === 'partial'
          ? '#E5C678'
          : '#A3A3A3';

  return (
    <div className="relative group w-full">
      <button
        type="button"
        onClick={toggle}
        disabled={!canToggle}
        aria-label={`${view.label}. Click to ${enabled ? 'turn off' : 'turn on'} Live Library Sync.`}
        className={`w-full flex items-center border transition-all cursor-pointer hover:brightness-110 active:scale-[0.99] disabled:opacity-60 disabled:cursor-wait rounded-none ${
          isCollapsed ? 'justify-center px-0 py-2.5' : 'gap-2.5 px-2.5 py-2'
        }`}
        style={{ backgroundColor: colors.bg, borderColor: colors.border }}
      >
        <span className="relative flex w-2.5 h-2.5 shrink-0">
          {view.pulse && (
            <span
              className="absolute inline-flex h-full w-full animate-ping"
              style={{ backgroundColor: colors.dot, opacity: 0.55 }}
            />
          )}
          <span
            className="relative inline-flex w-2.5 h-2.5"
            style={{ backgroundColor: colors.dot, boxShadow: `0 0 8px ${colors.glow}` }}
          />
        </span>
        {!isCollapsed && (
          <span
            className="text-xs font-sans font-semibold tracking-wide truncate"
            style={{ color: colors.text }}
          >
            {view.label}
          </span>
        )}
      </button>

      {/* Hover popover: status, reason, last sync and one-click toggle */}
      <div className="pointer-events-none invisible absolute left-full bottom-0 z-[80] pl-2 opacity-0 transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-hover:pointer-events-auto">
        <div className="w-64 bg-neutral-950 border border-white/20 shadow-2xl p-3.5 space-y-2.5 text-left rounded-none">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-neutral-400">
              Live Library Sync
            </span>
            <span
              className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider"
              style={{ color: colors.text }}
            >
              <span className="w-2 h-2 shrink-0" style={{ backgroundColor: colors.dot }} />
              {view.label}
            </span>
          </div>

          <p className="text-xs font-sans text-neutral-300 leading-relaxed">{view.detail}</p>

          {toggleError && (
            <p className="text-[10px] font-mono text-rose-300 break-words">{toggleError}</p>
          )}

          {lastSync && (
            <div className="border-t border-white/10 pt-2 text-[10px] font-mono text-neutral-500 space-y-0.5">
              <p>
                Last sync:{' '}
                <span style={{ color: lastSyncColor }}>{SYNC_OUTCOME_LABELS[lastSync.outcome]}</span> ·{' '}
                {formatShortTime(lastSync.at)}
              </p>
            </div>
          )}

          <div className="pt-0.5 space-y-1.5">
            <button
              type="button"
              onClick={toggle}
              disabled={!canToggle}
              className="w-full px-3 py-2 text-[11px] font-mono font-bold uppercase tracking-wider border flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-wait rounded-none transition-all hover:brightness-110 active:scale-[0.99]"
              style={
                enabled
                  ? {
                      backgroundColor: TONE_STYLES.error.bg,
                      borderColor: TONE_STYLES.error.border,
                      color: TONE_STYLES.error.text,
                    }
                  : {
                      backgroundColor: TONE_STYLES.on.bg,
                      borderColor: TONE_STYLES.on.border,
                      color: TONE_STYLES.on.text,
                    }
              }
            >
              {toggling ? (
                <RefreshCw className="w-3 h-3 animate-spin" />
              ) : (
                <Power className="w-3 h-3" />
              )}
              {toggling ? 'Updating…' : enabled ? 'Turn Off Live Sync' : 'Turn On Live Sync'}
            </button>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="w-full px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider text-neutral-400 hover:text-white border border-white/10 hover:border-white/20 hover:bg-white/[0.04] transition-all cursor-pointer rounded-none"
              >
                Open Settings
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default LiveSyncStatusIndicator;
