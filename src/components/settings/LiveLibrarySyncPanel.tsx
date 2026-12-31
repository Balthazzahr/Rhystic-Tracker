import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  Check,
  Copy,
  Cpu,
  History,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { MTG_COLORS } from './types';

// Mirrors memread / memory_sync Rust types — keep field names in sync.
type Access =
  | { state: 'unsupported' }
  | { state: 'ready'; transport: string; helper: string | null; mtga_running: boolean }
  | { state: 'needs_permission'; helper: string | null; ptrace_scope: number | null; detail: string }
  | { state: 'blocked'; helper: string | null };

type SectionOutcome = {
  outcome: 'updated' | 'unchanged' | 'skipped' | 'failed';
  error?: string;
  detail?: string;
  count?: number;
};

type LiveSyncReport = {
  outcome: 'synced' | 'unchanged' | 'partial' | 'failed';
  at: string;
  transport: string;
  elapsed_ms: number;
  detail?: string;
  collection: SectionOutcome;
  inventory: SectionOutcome;
  rank: SectionOutcome;
  quests: SectionOutcome;
  reward_tracks: SectionOutcome;
  mastery_rewards: SectionOutcome;
  periodic_rewards: SectionOutcome;
  mastery_progress: SectionOutcome;
  arena_achievements: SectionOutcome;
  cosmetics: SectionOutcome;
  inventory_updates: SectionOutcome;
};

type ProfileSyncSectionRow = {
  section: string;
  source: string;
  outcome: string;
  error?: string | null;
  detail?: string | null;
  count?: number | null;
  updated_at: string;
};

type LiveSyncStatus = {
  enabled: boolean;
  platform: string;
  can_elevate: boolean;
  access: Access;
  last_sync: LiveSyncReport | null;
};

type CollectionSnapshotSummary = {
  id: number;
  captured_at: string;
  kind: string;
  source: string;
  schema_version: number;
  card_count: number;
  total_copies: number;
  checksum: string;
  applied: boolean;
};

type CollectionRestoreResult = {
  restored_snapshot_id: number;
  new_snapshot_id: number | null;
  card_count: number;
  total_copies: number;
  authority: string;
};

const ERROR_LABELS: Record<string, string> = {
  not_running: 'MTG Arena is not running — open the client to sync.',
  not_logged_in: 'Arena is running but has not loaded your profile data yet. Log in and open the home screen.',
  in_match:
    'Arena only exposes some profile data from the menus. Rhystic retries automatically and will sync once you are back in the menus.',
  permission_denied: 'Linux refused access to the Arena process memory.',
  layout:
    'Arena’s memory layout did not match what Rhystic expects. A game update may have moved fields; retrying can help, otherwise Rhystic needs an update.',
  validation: 'The read failed validation, so nothing was written.',
  db: 'The database write failed; your previous data was kept.',
  helper_missing: 'The rhystic-memread helper is not installed.',
  helper_failed: 'The helper could not be run.',
  elevation_cancelled: 'The password prompt was dismissed.',
  elevation_failed: 'Admin authorisation failed.',
  no_pkexec: 'pkexec (polkit) is not installed, so Rhystic can’t ask for admin rights.',
  no_quests: 'Arena has not loaded daily quests yet.',
  not_ready: 'Reward-track reset times have not been learned from the log yet.',
  unsupported: 'Update the rhystic-memread helper to read this section.',
  no_access: 'No read access is available.',
};

const SECTION_LABELS: {
  key: keyof Pick<
    LiveSyncReport,
    'collection' | 'inventory' | 'rank' | 'quests' | 'reward_tracks' | 'mastery_rewards' | 'periodic_rewards' | 'mastery_progress' | 'arena_achievements' | 'cosmetics' | 'inventory_updates'
  >;
  label: string;
}[] = [
  { key: 'collection', label: 'Collection ownership' },
  { key: 'inventory', label: 'Economy, wildcards & packs' },
  { key: 'rank', label: 'Ranked ladder' },
  { key: 'quests', label: 'Daily quests' },
  { key: 'periodic_rewards', label: 'Reward reset timestamps' },
  { key: 'reward_tracks', label: 'Daily / weekly wins' },
  { key: 'mastery_progress', label: 'Mastery progress' },
  { key: 'mastery_rewards', label: 'Mastery reward schedule' },
  { key: 'arena_achievements', label: 'Arena achievements' },
  { key: 'cosmetics', label: 'Cosmetics & unlocks' },
  { key: 'inventory_updates', label: 'Inventory activity feed' },
];

const SNAPSHOT_KIND_LABELS: Record<string, string> = {
  pre_sync: 'Before memory sync',
  memory: 'Memory snapshot',
  pre_restore: 'Before restore',
  restore: 'Restore point',
};

const SYNC_OUTCOME_LABELS: Record<LiveSyncReport['outcome'], string> = {
  synced: 'Synced',
  unchanged: 'Up to date',
  partial: 'Partial',
  failed: 'Failed',
};

const shellQuote = (p: string) => (/^[\w./~-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`);

const formatTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
};

const CodeBlock: React.FC<{ code: string }> = ({ code }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative group">
      <pre className="text-[13px] font-mono text-neutral-200 rt-panel-inset border border-white/10 p-3 pr-10 whitespace-pre-wrap break-all rounded-none">
        {code}
      </pre>
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(code);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        className="absolute top-2 right-2 p-1.5 border border-white/10 bg-white/[0.04] hover:bg-white/[0.1] text-neutral-300 cursor-pointer rounded-none"
        title="Copy"
      >
        {copied ? (
          <Check className="w-3 h-3" style={{ color: MTG_COLORS.green.text }} />
        ) : (
          <Copy className="w-3 h-3" />
        )}
      </button>
    </div>
  );
};

const HelperGuide: React.FC<{ platform: string; helper: string | null }> = ({ platform, helper }) => {
  const path = helper ?? '~/.local/bin/rhystic-memread';
  const setcapInPlace = `sudo setcap cap_sys_ptrace+ep ${shellQuote(path)}`;
  const installAndSetcap = `sudo install -m 755 %s /usr/local/bin/rhystic-memread\nsudo setcap cap_sys_ptrace+ep /usr/local/bin/rhystic-memread`;
  const note =
    'Direct reading often already works on Steam/Proton, umu and Lutris (pressure-vessel) setups — no helper needed. If a sync reports permission denied, this tiny read-only helper can be granted the one capability CAP_SYS_PTRACE (the main Rhystic app never receives it, and nothing is injected or written):';

  if (platform === 'nixos') {
    return (
      <div className="space-y-2">
        <p className="text-[13px] font-sans text-neutral-400">{note}</p>
        <CodeBlock
          code={`security.wrappers.rhystic-memread = {
  # Point at the rhystic-memread from however you package Rhystic Tracker.
  source = "\${pkgs.rhystic-tracker}/bin/rhystic-memread";
  capabilities = "cap_sys_ptrace+ep";
  owner = "root";
  group = "root";
};`}
        />
      </div>
    );
  }
  if (platform === 'windows' || platform === 'macos') {
    return (
      <p className="text-[13px] font-sans text-neutral-400">
        Live Library Sync memory reading is Linux-only for now. Your collection and telemetry keep updating from
        Player.log on this platform.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-[13px] font-sans text-neutral-400">{note}</p>
      <CodeBlock
        code={
          helper && helper.startsWith('/usr/')
            ? setcapInPlace
            : installAndSetcap.replace('%s', shellQuote(path))
        }
      />
      <p className="text-[13px] font-sans text-neutral-400">
        Updating the helper from a new release can drop the capability; re-run the command if that happens. You can also
        use <span className="text-neutral-200">Sync once as admin</span> for a one-off polkit password prompt instead of
        a standing capability. Do not disable the kernel’s ptrace protection globally just for this feature.
      </p>
    </div>
  );
};

const outcomeStyle = (outcome: SectionOutcome['outcome']) => {
  switch (outcome) {
    case 'updated':
      return { color: MTG_COLORS.green.text, label: 'Updated' };
    case 'unchanged':
      return { color: '#a3a3a3', label: 'Up to date' };
    case 'skipped':
      return { color: MTG_COLORS.gold.text, label: 'Skipped' };
    default:
      return { color: MTG_COLORS.red.text, label: 'Failed' };
  }
};

export const LiveLibrarySyncPanel: React.FC = () => {
  const [status, setStatus] = useState<LiveSyncStatus | null>(null);
  const [snapshots, setSnapshots] = useState<CollectionSnapshotSummary[]>([]);
  const [persistedSections, setPersistedSections] = useState<ProfileSyncSectionRow[]>([]);
  const [checking, setChecking] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [syncing, setSyncing] = useState<'direct' | 'elevated' | null>(null);
  const [restoringId, setRestoringId] = useState<number | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<number | null>(null);
  const [restoreMessage, setRestoreMessage] = useState<string | null>(null);
  const [panicMessage, setPanicMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setChecking(true);
    try {
      const [s, snaps, persisted] = await Promise.all([
        invoke<LiveSyncStatus>('get_live_library_sync_status'),
        invoke<CollectionSnapshotSummary[]>('get_collection_snapshots', { limit: 12 }),
        invoke<ProfileSyncSectionRow[]>('get_profile_sync_sections').catch(() => []),
      ]);
      setStatus(s);
      setSnapshots(snaps);
      setPersistedSections(persisted || []);
    } catch (e) {
      setPanicMessage(String(e));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const onChanged = () => {
      refresh();
    };
    window.addEventListener('rhystic-live-sync-changed', onChanged);
    const unlisten = listen('live-library-synced', () => {
      refresh();
    });
    return () => {
      window.removeEventListener('rhystic-live-sync-changed', onChanged);
      unlisten.then((f) => f());
    };
  }, [refresh]);

  const toggleEnabled = async () => {
    if (!status || toggling) return;
    setToggling(true);
    setPanicMessage(null);
    try {
      const next = !status.enabled;
      await invoke<boolean>('set_live_library_sync_enabled', { enabled: next });
      setStatus((prev) => (prev ? { ...prev, enabled: next } : prev));
      window.dispatchEvent(new Event('rhystic-live-sync-changed'));
      await refresh();
    } catch (e) {
      setPanicMessage(String(e));
    } finally {
      setToggling(false);
    }
  };

  const runSync = async (command: 'sync_live_library_now' | 'sync_live_library_elevated') => {
    setSyncing(command === 'sync_live_library_now' ? 'direct' : 'elevated');
    setPanicMessage(null);
    setRestoreMessage(null);
    try {
      await invoke<LiveSyncReport>(command);
      window.dispatchEvent(new Event('rhystic-live-sync-changed'));
      await refresh();
    } catch (e) {
      setPanicMessage(String(e));
    } finally {
      setSyncing(null);
    }
  };

  const restoreSnapshot = async (id: number) => {
    setRestoringId(id);
    setPanicMessage(null);
    setRestoreMessage(null);
    try {
      const result = await invoke<CollectionRestoreResult>('restore_collection_snapshot', { snapshotId: id });
      setConfirmRestoreId(null);
      setRestoreMessage(
        `Restored ${result.card_count.toLocaleString()} printings (${result.total_copies.toLocaleString()} copies). Match history and decks were not modified.`,
      );
      await refresh();
      window.dispatchEvent(new CustomEvent('rhystic-collection-updated', { detail: {} }));
    } catch (e) {
      setPanicMessage(String(e));
    } finally {
      setRestoringId(null);
    }
  };

  const access = status?.access;
  const helper = access && 'helper' in access ? access.helper : null;
  const unsupported = access?.state === 'unsupported';
  const ready = access?.state === 'ready';
  const mtgaRunning = access?.state === 'ready' ? access.mtga_running : false;
  const lastSync = status?.last_sync ?? null;

  const badge = useMemo(() => {
    if (!status) return { label: 'Checking…', color: MTG_COLORS.gold };
    if (!status.enabled) return { label: 'Off', color: MTG_COLORS.purple };
    if (unsupported) return { label: 'Not available', color: MTG_COLORS.purple };
    if (access?.state === 'needs_permission') return { label: 'Setup needed', color: MTG_COLORS.red };
    if (access?.state === 'blocked') return { label: 'Blocked by kernel', color: MTG_COLORS.red };
    if (ready) {
      if (!mtgaRunning) return { label: 'Ready · Arena closed', color: MTG_COLORS.green };
      return {
        label: access.transport === 'helper' ? 'Active · helper' : access.transport === 'direct' ? 'Active · direct' : 'Ready',
        color: MTG_COLORS.green,
      };
    }
    return { label: 'Checking…', color: MTG_COLORS.gold };
  }, [status, access, ready, mtgaRunning, unsupported]);

  const canRunSync = !!status?.enabled && !unsupported && syncing === null;
  const canElevate = !!status?.enabled && !!status?.can_elevate && syncing === null;

  return (
    <div className="space-y-3 pt-4 border-t border-white/10">
      <div className="border-b border-white/10 pb-2 flex items-start justify-between gap-4">
        <div>
          <span className="text-[13px] font-semibold uppercase tracking-wider text-neutral-300 font-sans">
            Live Library Sync (Read-Only Memory Reader)
          </span>
          <p className="text-sm font-sans text-neutral-400 mt-0.5 max-w-3xl">
            Arena stopped writing your full collection to Player.log in 2021, so Rhystic otherwise only infers it from
            draws, decklists and packs. When enabled, Rhystic reads your own visible profile data directly from the
            running client every 30 seconds: exact collection ownership, Gold/Gems/Wildcards/Vault/tokens/boosters,
            ranked ladder and daily quests. It is read-only — nothing is injected, hooked, written or sent to any
            server, and no opponent or hidden game state is ever read. Matches, decks and pack-opening history are
            never modified.
          </p>
        </div>
        <span
          style={{ backgroundColor: badge.color.bg, borderColor: badge.color.border, color: '#FFFFFF' }}
          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 border text-[12px] font-mono font-bold uppercase tracking-wider shrink-0 rounded-none"
        >
          <Cpu className="w-3 h-3" style={{ color: badge.color.text }} /> {badge.label}
        </span>
      </div>

      {/* Opt-in toggle */}
      <div className="flex items-center justify-between py-2 border border-white/10 rt-panel-elevated p-3">
        <div className="space-y-0.5 pr-4">
          <p className="text-sm font-bold text-white uppercase tracking-wide font-sans">Enable Live Library Sync</p>
          <p className="text-sm font-sans text-neutral-400">
            Opt-in and off by default. While off, nothing reads MTG Arena’s process memory. Collection, economy, rank
            and quest data continue updating from the log as before.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={!!status?.enabled}
          onClick={toggleEnabled}
          disabled={!status || toggling}
          style={
            status?.enabled
              ? { backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border }
              : undefined
          }
          className={`relative inline-flex items-center h-5 w-10 shrink-0 cursor-pointer border transition-colors rounded-none disabled:opacity-50 ${
            status?.enabled ? '' : 'bg-white/[0.04] border-white/15'
          }`}
        >
          <span
            style={status?.enabled ? { backgroundColor: MTG_COLORS.green.base } : undefined}
            className={`inline-block h-3.5 w-3.5 transform transition-transform rounded-none ${
              status?.enabled ? 'translate-x-5' : 'translate-x-0.5 bg-neutral-500'
            }`}
          />
        </button>
      </div>

      {panicMessage && (
        <div className="border border-white/10 rt-panel-inset p-3 text-sm font-sans" style={{ color: MTG_COLORS.red.text }}>
          {panicMessage}
        </div>
      )}
      {restoreMessage && (
        <div className="border border-white/10 rt-panel-inset p-3 text-sm font-sans" style={{ color: MTG_COLORS.green.text }}>
          {restoreMessage}
        </div>
      )}

      {/* Status / sync controls */}
      <div className="border border-white/10 rt-panel-elevated p-3 space-y-2.5">
        <div className="flex items-start justify-between gap-4">
          <div className="text-sm font-sans text-neutral-300 space-y-1">
            {!status?.enabled && (
              <p>Live Library Sync is off. Turn it on above, then sync once or let it sync automatically while Arena runs.</p>
            )}
            {status?.enabled && access?.state === 'ready' && !access.mtga_running && (
              <p>Ready. Start MTG Arena and log in; Rhystic syncs automatically while it is running, or use Sync Now.</p>
            )}
            {status?.enabled && access?.state === 'ready' && access.mtga_running && (
              <p>
                Arena is running.{' '}
                {access.transport === 'helper'
                  ? 'Reading through the rhystic-memread helper.'
                  : access.transport === 'direct'
                    ? 'Reading directly from Arena (no helper needed).'
                    : 'Rhystic will read directly from Arena, falling back to the helper if needed.'}
              </p>
            )}
            {access?.state === 'needs_permission' && (
              <p style={{ color: MTG_COLORS.gold.text }}>
                {access.detail} Opening /proc/&lt;pid&gt;/mem was refused by the kernel.
              </p>
            )}
            {access?.state === 'blocked' && (
              <p style={{ color: MTG_COLORS.red.text }}>
                Kernel ptrace is disabled entirely (kernel.yama.ptrace_scope = 3), which no capability can bypass.
                Lower it to 1 in <code className="font-mono text-white">/etc/sysctl.d</code>, reboot, then use the
                helper option below.
              </p>
            )}
            {unsupported && (
              <p>Memory reading is Linux-only for now. Log-derived collection and telemetry continue to work on this OS.</p>
            )}
            {helper && (
              <p className="text-[12px] font-mono text-neutral-500 break-all">helper: {helper}</p>
            )}
            {access?.state === 'ready' && !mtgaRunning && (
              <p className="text-[12px] font-sans text-neutral-500">
                Direct reading works automatically on Steam/Proton, umu and Lutris user-namespace setups; the helper is
                only needed if the kernel denies direct access.
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => runSync('sync_live_library_now')}
              disabled={!canRunSync}
              title={!status?.enabled ? 'Enable Live Library Sync first' : undefined}
              style={{ backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border }}
              className="px-4 py-2 border hover:brightness-125 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed text-sm font-mono font-bold uppercase tracking-wider text-white transition-all flex items-center gap-1.5 cursor-pointer shrink-0 rounded-none"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing === 'direct' ? 'animate-spin' : ''}`} /> Sync Now
            </button>
            {status?.can_elevate && (
              <button
                type="button"
                onClick={() => runSync('sync_live_library_elevated')}
                disabled={!canElevate}
                title={!status?.enabled ? 'Enable Live Library Sync first' : undefined}
                style={{ backgroundColor: MTG_COLORS.gold.bg, borderColor: MTG_COLORS.gold.border }}
                className="px-4 py-2 border hover:brightness-125 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed text-sm font-mono font-bold uppercase tracking-wider text-white transition-all flex items-center gap-1.5 cursor-pointer shrink-0 rounded-none"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing === 'elevated' ? 'animate-spin' : ''}`} /> Sync as Admin
              </button>
            )}
            <button
              type="button"
              onClick={refresh}
              disabled={checking}
              className="px-4 py-1.5 border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] active:scale-95 text-[12px] font-mono font-bold uppercase tracking-wider text-neutral-300 transition-all flex items-center justify-center gap-1.5 cursor-pointer rounded-none"
            >
              <RefreshCw className={`w-3 h-3 ${checking ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        </div>

        {!lastSync && persistedSections.length > 0 && (
          <div className="border-t border-white/10 pt-2 space-y-1.5">
            <span className="text-[12px] font-mono uppercase tracking-wider text-neutral-400">
              Profile sections (last persisted sync)
            </span>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-1">
              {persistedSections.map((row) => {
                const style = outcomeStyle(row.outcome as SectionOutcome['outcome']);
                return (
                  <div key={row.section} className="flex items-start justify-between gap-3 border border-white/5 rt-panel-inset px-2 py-1">
                    <div className="min-w-0">
                      <span className="text-[12px] font-sans font-semibold uppercase tracking-wider text-neutral-300">
                        {row.section.replace(/_/g, ' ')}
                      </span>
                      <p className="text-[12px] font-sans text-neutral-500 break-words">
                        {row.source} · {formatTime(row.updated_at)}
                        {row.detail ? ` · ${row.detail}` : ''}
                      </p>
                    </div>
                    <span className="text-[12px] font-mono font-bold uppercase tracking-wider shrink-0" style={{ color: style.color }}>
                      {style.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {lastSync && (
          <div className="border-t border-white/10 pt-2 space-y-1.5">
            <div className="flex items-center justify-between gap-4">
              <span className="text-[12px] font-mono uppercase tracking-wider text-neutral-400">
                Last sync attempt · {formatTime(lastSync.at)} · {lastSync.transport} · {lastSync.elapsed_ms} ms
              </span>
              <span
                className="text-[12px] font-mono font-bold uppercase tracking-wider"
                style={{
                  color:
                    lastSync.outcome === 'synced'
                      ? MTG_COLORS.green.text
                      : lastSync.outcome === 'failed'
                        ? MTG_COLORS.red.text
                        : lastSync.outcome === 'partial'
                          ? MTG_COLORS.gold.text
                          : '#a3a3a3',
                }}
              >
                {lastSync.outcome === 'failed' &&
                (lastSync.detail ?? '').toLowerCase().includes('not running')
                  ? 'Failed — Arena not running'
                  : SYNC_OUTCOME_LABELS[lastSync.outcome]}
              </span>
            </div>
            {lastSync.detail && (
              <p
                className="text-[13px] font-sans leading-relaxed"
                style={{
                  color:
                    lastSync.outcome === 'failed'
                      ? MTG_COLORS.red.text
                      : lastSync.outcome === 'partial'
                        ? MTG_COLORS.gold.text
                        : '#a3a3a3',
                }}
              >
                {lastSync.outcome === 'failed' ? `Reason: ${lastSync.detail}` : lastSync.detail}
              </p>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-1">
              {SECTION_LABELS.map(({ key, label }) => {
                const sec = lastSync[key];
                if (!sec) return null;
                const style = outcomeStyle(sec.outcome);
                const message = sec.detail || (sec.error ? ERROR_LABELS[sec.error] ?? sec.error : '');
                return (
                  <div key={key} className="flex items-start justify-between gap-3 border border-white/5 rt-panel-inset px-2 py-1">
                    <div className="min-w-0">
                      <span className="text-[12px] font-sans font-semibold uppercase tracking-wider text-neutral-300">
                        {label}
                      </span>
                      {message && (
                        <p className="text-[12px] font-sans text-neutral-500 break-words">
                          {sec.outcome === 'failed' && sec.error && ERROR_LABELS[sec.error]
                            ? `${ERROR_LABELS[sec.error]} ${sec.detail ? `(${sec.detail})` : ''}`
                            : message}
                        </p>
                      )}
                    </div>
                    <span
                      className="text-[12px] font-mono font-bold uppercase tracking-wider shrink-0"
                      style={{ color: style.color }}
                    >
                      {style.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Snapshot history and rollback */}
      <div className="border border-white/10 rt-panel-elevated p-3 space-y-2">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <History className="w-3.5 h-3.5" style={{ color: MTG_COLORS.blue.text }} />
            <span className="text-[13px] font-semibold uppercase tracking-wider text-neutral-300 font-sans">
              Collection Snapshot History &amp; Rollback
            </span>
          </div>
          <span className="text-[12px] font-mono text-neutral-500 uppercase tracking-wider">
            {snapshots.length} recent
          </span>
        </div>
        <p className="text-[13px] font-sans text-neutral-400">
          Every memory sync saves the collection state it replaced (and the exact snapshot it applied). Restoring a
          snapshot rewrites only collection ownership and preserves <code className="font-mono text-neutral-300">draw_seen</code>,
          matches, match cards and decks. A pre-restore snapshot is saved first so a restore can be undone.
        </p>
        {snapshots.length === 0 ? (
          <p className="text-[13px] font-sans text-neutral-500 py-1">
            No collection snapshots yet. The first successful memory sync will create one.
          </p>
        ) : (
          <div className="space-y-1">
            {snapshots.map((snap) => {
              const isMemory = snap.kind === 'memory' || snap.kind === 'restore';
              const confirming = confirmRestoreId === snap.id;
              return (
                <div
                  key={snap.id}
                  className="flex items-center justify-between gap-3 border border-white/5 rt-panel-inset px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="text-[12px] font-mono font-bold uppercase tracking-wider"
                        style={{ color: isMemory ? MTG_COLORS.green.text : MTG_COLORS.gold.text }}
                      >
                        {SNAPSHOT_KIND_LABELS[snap.kind] ?? snap.kind}
                      </span>
                      <span className="text-[12px] font-mono text-neutral-500">#{snap.id}</span>
                      <span className="text-[12px] font-sans text-neutral-400">{formatTime(snap.captured_at)}</span>
                      <span className="text-[12px] font-mono text-neutral-400 tabular-nums">
                        {snap.card_count.toLocaleString()} printings · {snap.total_copies.toLocaleString()} copies
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-neutral-600 truncate">
                      source: {snap.source} · checksum: {snap.checksum}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {confirming ? (
                      <>
                        <button
                          type="button"
                          onClick={() => restoreSnapshot(snap.id)}
                          disabled={restoringId !== null}
                          style={{ backgroundColor: MTG_COLORS.red.bg, borderColor: MTG_COLORS.red.border }}
                          className="px-2.5 py-1 border text-[12px] font-mono font-bold uppercase tracking-wider text-white hover:brightness-125 disabled:opacity-40 cursor-pointer rounded-none flex items-center gap-1"
                        >
                          <RotateCcw className={`w-3 h-3 ${restoringId === snap.id ? 'animate-spin' : ''}`} />
                          {restoringId === snap.id ? 'Restoring…' : 'Confirm Restore'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRestoreId(null)}
                          disabled={restoringId !== null}
                          className="px-2 py-1 border border-white/15 bg-white/[0.03] text-[12px] font-mono uppercase tracking-wider text-neutral-300 hover:bg-white/[0.08] cursor-pointer rounded-none"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRestoreId(snap.id)}
                        disabled={restoringId !== null}
                        title="Restore collection ownership from this snapshot"
                        className="px-2.5 py-1 border border-white/15 bg-white/[0.03] hover:bg-white/[0.08] text-[12px] font-mono font-bold uppercase tracking-wider text-neutral-300 hover:text-white disabled:opacity-40 cursor-pointer rounded-none flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" /> Restore
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Setup guide (always available, especially useful when permission denied) */}
      {!unsupported && (
        <details className="border border-white/10 rt-panel-elevated p-3" open={access?.state === 'needs_permission'}>
          <summary className="cursor-pointer text-[13px] font-semibold uppercase tracking-wider text-neutral-300 font-sans flex items-center gap-2">
            <ShieldAlert className="w-3.5 h-3.5" style={{ color: MTG_COLORS.gold.text }} />
            Optional helper setup (only if direct read is denied)
          </summary>
          <div className="pt-2 space-y-2">
            <HelperGuide platform={status?.platform ?? 'linux'} helper={helper} />
          </div>
        </details>
      )}

      <div className="flex items-start gap-2 text-[12px] font-sans text-neutral-500">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: MTG_COLORS.green.text }} />
        <p>
          Safety: Rhystic reads only your own visible profile fields (collection, inventory, rank, quests, daily/weekly
          wins). It never reads opponents or hidden match state, never writes or injects into Arena, never touches game
          files, and never calls Wizards’ servers. Every snapshot is validated; bad reads are rejected without wiping
          data. You can disable this feature at any time and restore any previous collection snapshot above.
        </p>
      </div>
    </div>
  );
};

export default LiveLibrarySyncPanel;
