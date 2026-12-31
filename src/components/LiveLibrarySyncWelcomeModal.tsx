import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Coins,
  Database,
  History,
  Layers,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { useModalEscape } from '../utils/modalStack';

type Access =
  | { state: 'unsupported' }
  | { state: 'ready'; transport: string; helper: string | null; mtga_running: boolean }
  | { state: 'needs_permission'; helper: string | null; ptrace_scope: number | null; detail: string }
  | { state: 'blocked'; helper: string | null };

interface LiveSyncStatus {
  enabled: boolean;
  platform: string;
  can_elevate: boolean;
  access: Access;
  last_sync: any;
}

interface LiveLibrarySyncWelcomeModalProps {
  isOpen: boolean;
  palette?: any;
  onDismiss: () => void;
  onOpenSettings: () => void;
}

const STEPS = [
  { n: 1, label: 'What it is' },
  { n: 2, label: 'Safe by design' },
  { n: 3, label: 'Your choice' },
];

const FEATURES = [
  {
    title: 'Exact Collection',
    icon: <Database className="w-4 h-4" />,
    desc: 'Every owned printing and copy count, validated.',
  },
  {
    title: 'Live Economy & Inventory',
    icon: <Coins className="w-4 h-4" />,
    desc: 'Gold, Gems, Wildcards, Vault %, tokens, and packs.',
  },
  {
    title: 'Rank, Quests & Wins',
    icon: <Award className="w-4 h-4" />,
    desc: 'Ranked ladder, daily quests, and win progress.',
  },
  {
    title: 'Snapshots & Rollback',
    icon: <History className="w-4 h-4" />,
    desc: 'Validated snapshots you can restore anytime.',
  },
];

const SAFETY_ITEMS = [
  {
    icon: <ShieldCheck className="w-4 h-4 text-emerald-300" />,
    title: 'Read-only, own profile only',
    desc: 'Your own client data only. Never opponents or hidden state.',
  },
  {
    icon: <X className="w-4 h-4 text-rose-300" />,
    title: 'No injection or network',
    desc: 'No hooks, writes, game-file edits, or network calls.',
  },
  {
    icon: <RefreshCw className="w-4 h-4 text-sky-300" />,
    title: 'Opt-in and reversible',
    desc: 'Off by default. Disable or restore snapshots anytime.',
  },
  {
    icon: <Layers className="w-4 h-4 text-amber-300" />,
    title: 'History preserved',
    desc: 'Matches, decks, and draw history are never modified.',
  },
];

export const LiveLibrarySyncWelcomeModal: React.FC<LiveLibrarySyncWelcomeModalProps> = ({
  isOpen,
  palette,
  onDismiss,
  onOpenSettings,
}) => {
  const [step, setStep] = useState(1);
  const [status, setStatus] = useState<LiveSyncStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [enabling, setEnabling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accent = palette?.accent || '#C5A059';

  useModalEscape(isOpen, onDismiss, 30);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setStep(1);
    setError(null);
    setLoadingStatus(true);
    invoke<LiveSyncStatus>('get_live_library_sync_status')
      .then((s) => {
        if (!cancelled) setStatus(s);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      })
      .finally(() => {
        if (!cancelled) setLoadingStatus(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const access = status?.access;
  const supported = Boolean(status && access?.state !== 'unsupported' && status.platform !== 'macos' && status.platform !== 'windows');
  const enabled = Boolean(status?.enabled);
  const accessNeedsSetup = access?.state === 'needs_permission' || access?.state === 'blocked';

  const enableSync = async () => {
    setEnabling(true);
    setError(null);
    try {
      await invoke('set_live_library_sync_enabled', { enabled: true });
      window.dispatchEvent(new Event('rhystic-live-sync-changed'));
      let next: LiveSyncStatus | null = null;
      try {
        next = await invoke<LiveSyncStatus>('get_live_library_sync_status');
      } catch {
        // Keep the optimistic enabled state if status refresh fails.
      }
      if (next) setStatus(next);
      else setStatus((prev) => (prev ? { ...prev, enabled: true } : prev));
      // Kick off an immediate sync attempt; auto-sync keeps it current afterwards.
      invoke('sync_live_library_now').catch(() => {});
    } catch (e) {
      setError(String(e));
    } finally {
      setEnabling(false);
    }
  };

  const accessSummary = (() => {
    if (loadingStatus) return { tone: 'neutral', label: 'Checking access…', detail: 'Checking whether Rhystic can read Arena.' };
    if (!status) return { tone: 'neutral', label: 'Status unavailable', detail: 'You can enable this later in Settings.' };
    if (!supported) {
      return {
        tone: 'neutral',
        label: 'Linux only in v1.10.0',
        detail: 'macOS and Windows keep log-derived tracking.',
      };
    }
    if (access?.state === 'ready') {
      if (access.mtga_running) {
        return {
          tone: 'green',
          label: access.transport === 'helper' ? 'Ready via helper' : 'Ready — direct read',
          detail: 'Arena is running and ready.',
        };
      }
      return {
        tone: 'green',
        label: access.transport === 'helper' ? 'Ready via helper' : 'Ready',
        detail: 'Syncs automatically when Arena is running.',
      };
    }
    if (access?.state === 'needs_permission') {
      return {
        tone: 'amber',
        label: 'Setup step needed',
        detail: 'Optional helper setup is in Settings after enabling.',
      };
    }
    if (access?.state === 'blocked') {
      return {
        tone: 'rose',
        label: 'Blocked by kernel',
        detail: 'Review setup in Settings.',
      };
    }
    return { tone: 'neutral', label: 'Status unavailable', detail: 'You can enable this later in Settings.' };
  })();

  const badgeColors: Record<string, { bg: string; border: string; text: string }> = {
    green: { bg: 'rgba(74,120,86,0.20)', border: 'rgba(74,120,86,0.55)', text: '#9ad2a8' },
    amber: { bg: 'rgba(197,160,89,0.16)', border: 'rgba(197,160,89,0.45)', text: '#E5C678' },
    rose: { bg: 'rgba(184,80,58,0.18)', border: 'rgba(184,80,58,0.50)', text: '#E39383' },
    neutral: { bg: 'rgba(255,255,255,0.04)', border: 'rgba(255,255,255,0.14)', text: '#a3a3a3' },
  };
  const badge = badgeColors[accessSummary.tone] || badgeColors.neutral;

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center p-3 sm:p-5 bg-black/85 select-none">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Live Library Sync welcome"
        className="relative w-full max-w-3xl max-h-[92vh] rt-panel-solid border border-white/20 shadow-2xl flex flex-col overflow-hidden animate-scale-in"
      >
        {/* Header Ribbon */}
        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-4 border-b border-white/10 bg-white/[0.02] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-300 shadow-inner">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-amber-400">
                  Version 1.10.0 · New Feature
                </span>
                <span className="text-[9px] font-mono px-1.5 py-0.5 bg-amber-400/10 text-amber-300 border border-amber-400/20 uppercase tracking-wider">
                  Welcome Wizard
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-display font-bold uppercase tracking-wider text-white leading-tight mt-0.5">
                Live Library Sync
              </h2>
              <p className="text-[11px] sm:text-xs text-neutral-400 font-sans mt-0.5">
                Exact collection, economy, rank &amp; quests from the live client.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="p-1.5 text-neutral-400 hover:text-white hover:bg-white/[0.08] transition-all cursor-pointer border border-transparent hover:border-white/10 shrink-0"
            aria-label="Close welcome wizard"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Rail */}
        <div className="flex items-stretch border-b border-white/10 rt-panel-inset shrink-0">
          {STEPS.map((s) => {
            const active = step === s.n;
            const done = step > s.n;
            return (
              <div
                key={s.n}
                className="flex-1 px-3 py-2 flex items-center justify-center gap-2 border-r last:border-r-0 border-white/10"
                style={active ? { backgroundColor: 'rgba(197,160,89,0.10)' } : undefined}
              >
                <span
                  className="w-5 h-5 inline-flex items-center justify-center text-[10px] font-mono font-bold border shrink-0"
                  style={{
                    borderColor: active || done ? accent : 'rgba(255,255,255,0.18)',
                    color: active || done ? '#fff' : '#737373',
                    backgroundColor: active || done ? 'rgba(197,160,89,0.22)' : 'transparent',
                  }}
                >
                  {done ? <Check className="w-3 h-3" /> : s.n}
                </span>
                <span
                  className="text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-wider truncate"
                  style={{ color: active ? '#fff' : done ? '#d4d4d4' : '#737373' }}
                >
                  {s.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto custom-scrollbar flex-1 min-h-0">
          {step === 1 && (
            <div className="space-y-4">
              <p className="text-sm font-sans text-neutral-200 leading-relaxed">
                Arena stopped logging your full collection in 2021. <strong className="text-white">Live Library Sync</strong> reads your exact profile data from the running client.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {FEATURES.map((feat) => (
                  <div key={feat.title} className="p-3.5 bg-white/[0.02] border border-white/10 flex flex-col gap-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span style={{ color: accent }} className="shrink-0">{feat.icon}</span>
                      <span className="font-sans font-bold text-sm text-neutral-100 truncate">{feat.title}</span>
                    </div>
                    <p className="text-xs text-neutral-400 leading-normal font-sans">{feat.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <h3 className="text-base sm:text-lg font-display font-bold uppercase tracking-wider text-white">
                Safe by design
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {SAFETY_ITEMS.map((item) => (
                  <div key={item.title} className="p-3.5 bg-white/[0.02] border border-white/10 space-y-1.5">
                    <div className="flex items-center gap-2">
                      {item.icon}
                      <span className="font-sans font-bold text-sm text-neutral-100">{item.title}</span>
                    </div>
                    <p className="text-xs text-neutral-400 leading-normal font-sans">{item.desc}</p>
                  </div>
                ))}
              </div>
              <p className="text-[11px] font-sans text-neutral-500">
                Linux only. Helper setup (if needed) is in Settings.
              </p>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              {!enabled ? (
                <>
                  <h3 className="text-base sm:text-lg font-display font-bold uppercase tracking-wider text-white">
                    Enable Live Library Sync?
                  </h3>

                  <div className="p-3 border border-white/10 bg-white/[0.02] flex items-center justify-between gap-3 flex-wrap">
                    <span
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 border text-[10px] font-mono font-bold uppercase tracking-wider"
                      style={{ backgroundColor: badge.bg, borderColor: badge.border, color: badge.text }}
                    >
                      {accessSummary.label}
                    </span>
                    <span className="text-xs font-sans text-neutral-300">{accessSummary.detail}</span>
                  </div>

                  {error && (
                    <div className="p-3 border border-rose-500/40 bg-rose-950/30 text-xs font-mono text-rose-300">
                      {error}
                    </div>
                  )}

                  {supported && access?.state !== 'blocked' && (
                    <button
                      type="button"
                      onClick={enableSync}
                      disabled={enabling || loadingStatus}
                      style={{ backgroundColor: '#4A7856', borderColor: '#76A382' }}
                      className="w-full px-5 py-3.5 border hover:brightness-110 active:scale-[0.99] disabled:opacity-50 disabled:cursor-wait transition-all text-sm font-mono font-bold uppercase tracking-wider text-white flex items-center justify-center gap-2.5 shadow-lg cursor-pointer"
                    >
                      {enabling ? (
                        <RefreshCw className="w-4 h-4 animate-spin" />
                      ) : (
                        <Sparkles className="w-4 h-4" />
                      )}
                      {enabling ? 'Enabling…' : 'Enable Live Library Sync'}
                    </button>
                  )}
                </>
              ) : (
                <div className="p-4 border border-emerald-500/40 bg-emerald-950/25 flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-emerald-300 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h3 className="text-base font-display font-bold uppercase tracking-wider text-white">
                      Live Library Sync is enabled
                    </h3>
                    <p className="text-xs sm:text-sm font-sans text-neutral-200 leading-relaxed">
                      {accessNeedsSetup
                        ? 'Finish setup in Settings → MTGA Connection.'
                        : 'Exact data syncs automatically while Arena is running.'}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-4 border-t border-white/10 bg-white/[0.02] flex items-center justify-end gap-3 shrink-0">
          <div className="flex items-center gap-2 flex-wrap justify-end">
            {step === 1 && (
              <>
                <button
                  type="button"
                  onClick={onDismiss}
                  className="px-3.5 py-2 text-xs font-mono font-semibold text-neutral-400 hover:text-white hover:bg-white/[0.06] border border-transparent hover:border-white/10 transition-all cursor-pointer uppercase tracking-wider"
                >
                  Not now
                </button>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-4 py-2 text-xs font-mono font-bold text-neutral-950 bg-amber-400 hover:bg-amber-300 active:scale-95 transition-all cursor-pointer uppercase tracking-wider flex items-center gap-1.5"
                >
                  Continue <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            {step === 2 && (
              <>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="px-3.5 py-2 text-xs font-mono font-semibold text-neutral-300 hover:text-white hover:bg-white/[0.06] border border-white/10 transition-all cursor-pointer uppercase tracking-wider flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="px-4 py-2 text-xs font-mono font-bold text-neutral-950 bg-amber-400 hover:bg-amber-300 active:scale-95 transition-all cursor-pointer uppercase tracking-wider flex items-center gap-1.5"
                >
                  Continue <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            {step === 3 && !enabled && (
              <>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-3.5 py-2 text-xs font-mono font-semibold text-neutral-300 hover:text-white hover:bg-white/[0.06] border border-white/10 transition-all cursor-pointer uppercase tracking-wider flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back
                </button>
                {supported && access?.state === 'blocked' ? (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="px-4 py-2 text-xs font-mono font-bold text-neutral-950 bg-amber-400 hover:bg-amber-300 active:scale-95 transition-all cursor-pointer uppercase tracking-wider flex items-center gap-1.5"
                  >
                    Open Settings
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onDismiss}
                    className="px-3.5 py-2 text-xs font-mono font-semibold text-neutral-400 hover:text-white hover:bg-white/[0.06] border border-transparent hover:border-white/10 transition-all cursor-pointer uppercase tracking-wider"
                  >
                    {supported ? 'Not now' : 'Done'}
                  </button>
                )}
                {supported && access?.state === 'blocked' && (
                  <button
                    type="button"
                    onClick={onDismiss}
                    className="px-3.5 py-2 text-xs font-mono font-semibold text-neutral-400 hover:text-white hover:bg-white/[0.06] border border-transparent hover:border-white/10 transition-all cursor-pointer uppercase tracking-wider"
                  >
                    Done
                  </button>
                )}
              </>
            )}
            {step === 3 && enabled && (
              <>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="px-3.5 py-2 text-xs font-mono font-semibold text-neutral-200 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 transition-all cursor-pointer uppercase tracking-wider flex items-center gap-1.5"
                >
                  Open Settings
                </button>
                <button
                  type="button"
                  onClick={onDismiss}
                  className="px-4 py-2 text-xs font-mono font-bold text-neutral-950 bg-amber-400 hover:bg-amber-300 active:scale-95 transition-all cursor-pointer uppercase tracking-wider flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Done
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default LiveLibrarySyncWelcomeModal;
