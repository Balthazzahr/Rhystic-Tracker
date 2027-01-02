import React from 'react';
import { X, DownloadCloud, RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react';
import {
  formatUpdateBytes,
  UpdaterController,
} from '../hooks/useUpdater';

interface UpdateBannerProps {
  updater: UpdaterController;
}

const GOLD = '#E5C678';
const GOLD_BORDER = 'rgba(197, 160, 89, 0.45)';
const GOLD_BG = 'rgba(197, 160, 89, 0.08)';

const ProgressBar: React.FC<{ progress: number | null }> = ({ progress }) => {
  const pct = progress === null ? 0 : Math.max(0, Math.min(100, Math.round(progress)));
  return (
    <div className="flex-1 h-1.5 bg-black/40 border border-white/10 rounded-none overflow-hidden min-w-[120px]">
      <div
        className="h-full transition-[width] duration-150"
        style={{ width: `${pct}%`, backgroundColor: GOLD }}
      />
    </div>
  );
};

export const UpdateBanner: React.FC<UpdateBannerProps> = ({ updater }) => {
  const {
    enabled,
    phase,
    update,
    progress,
    error,
    dismissed,
    liveMatchActive,
    startUpdate,
    install,
    retry,
    dismissBanner,
    openReleaseNotes,
  } = updater;

  if (!enabled || dismissed || !update) return null;

  const visiblePhases = new Set([
    'available',
    'downloading',
    'ready',
    'installing',
    'installed',
    'error',
  ]);
  if (!visiblePhases.has(phase)) return null;

  const percent =
    phase === 'downloading'
      ? progress?.total && progress.total > 0
        ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100))
        : null
      : phase === 'ready' || phase === 'installing' || phase === 'installed'
        ? 100
        : null;

  const canDismiss =
    phase === 'available' || phase === 'ready' || phase === 'error';

  const shortNotes = update.notes
    ? update.notes.replace(/\s+/g, ' ').trim().slice(0, 140)
    : '';

  const isError = phase === 'error';

  return (
    <div
      className="shrink-0 flex items-center gap-3 px-4 py-2.5 border rounded-none select-none"
      style={{
        borderColor: isError ? 'rgba(184, 80, 58, 0.6)' : GOLD_BORDER,
        backgroundColor: isError ? 'rgba(184, 80, 58, 0.10)' : GOLD_BG,
      }}
      role="status"
      aria-live="polite"
    >
      {/* Icon + message */}
      <div
        className="shrink-0 flex items-center justify-center w-8 h-8 border rounded-none"
        style={{
          borderColor: isError ? 'rgba(184, 80, 58, 0.5)' : GOLD_BORDER,
          backgroundColor: 'rgba(0, 0, 0, 0.28)',
          color: isError ? '#D57C69' : GOLD,
        }}
      >
        {isError ? (
          <AlertTriangle className="w-4 h-4" />
        ) : phase === 'ready' || phase === 'installing' || phase === 'installed' ? (
          <CheckCircle2 className="w-4 h-4" />
        ) : phase === 'downloading' ? (
          <RefreshCw className="w-4 h-4 animate-spin" />
        ) : (
          <DownloadCloud className="w-4 h-4" />
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className="text-sm font-sans font-bold uppercase tracking-wider"
            style={{ color: isError ? '#D57C69' : '#F4F4F6' }}
          >
            {phase === 'available' && `Update v${update.version} Available`}
            {phase === 'downloading' && `Downloading Update v${update.version}`}
            {phase === 'ready' &&
              (liveMatchActive
                ? `Update v${update.version} Ready — Finish Your Match First`
                : `Update v${update.version} Ready to Install`)}
            {phase === 'installing' && `Installing Update v${update.version}`}
            {phase === 'installed' && `Update v${update.version} Installed — Restarting`}
            {phase === 'error' && `Update v${update.version} Failed`}
          </span>
          {phase === 'available' && (
            <button
              type="button"
              onClick={openReleaseNotes}
              className="text-[11px] font-mono uppercase tracking-wider text-neutral-400 hover:text-white underline underline-offset-2 cursor-pointer"
            >
              Release Notes
            </button>
          )}
        </div>

        {/* Subtitle / progress */}
        <div className="mt-1 flex items-center gap-3 min-w-0">
          {phase === 'available' && (
            <span className="text-xs text-neutral-300 font-sans truncate">
              {shortNotes || 'A newer signed release is ready to download and install.'}
              {liveMatchActive ? ' · Installs after your current match.' : ''}
            </span>
          )}

          {phase === 'downloading' && (
            <>
              <ProgressBar progress={percent} />
              <span className="text-[11px] font-mono text-neutral-300 tabular-nums shrink-0">
                {percent !== null ? `${percent}%` : '…'}
                {progress
                  ? ` · ${formatUpdateBytes(progress.downloaded)}${
                      progress.total ? ` / ${formatUpdateBytes(progress.total)}` : ''
                    }`
                  : ''}
              </span>
            </>
          )}

          {phase === 'ready' && (
            <span className="text-xs text-neutral-300 font-sans">
              {liveMatchActive
                ? 'Install & Restart will unlock automatically once your live match ends — you will never be interrupted mid-match.'
                : 'Update downloaded and verified. Install and restart into the new version.'}
            </span>
          )}

          {(phase === 'installing' || phase === 'installed') && (
            <span className="text-xs text-neutral-300 font-sans">
              {phase === 'installing'
                ? 'Installing the verified update. Rhystic Tracker will restart automatically.'
                : 'Restarting into the new version…'}
            </span>
          )}

          {phase === 'error' && (
            <span className="text-xs font-sans" style={{ color: '#D57C69' }}>
              {error || 'The update could not be completed.'}
            </span>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="shrink-0 flex items-center gap-2">
        {(phase === 'available' || phase === 'error') && (
          <button
            type="button"
            onClick={phase === 'error' ? retry : startUpdate}
            className="px-3 py-1.5 text-xs font-sans font-bold uppercase tracking-wider rounded-none border transition-colors cursor-pointer"
            style={{
              backgroundColor: isError ? 'rgba(184, 80, 58, 0.25)' : 'rgba(197, 160, 89, 0.25)',
              borderColor: isError ? 'rgba(184, 80, 58, 0.6)' : GOLD_BORDER,
              color: isError ? '#F0B4A8' : GOLD,
            }}
          >
            {phase === 'error' ? 'Retry' : liveMatchActive ? 'Download Update' : 'Update Now'}
          </button>
        )}
        {phase === 'ready' && (
          <button
            type="button"
            onClick={install}
            disabled={liveMatchActive}
            className="px-3 py-1.5 text-xs font-sans font-bold uppercase tracking-wider rounded-none border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              backgroundColor: 'rgba(197, 160, 89, 0.25)',
              borderColor: GOLD_BORDER,
              color: GOLD,
            }}
          >
            Install &amp; Restart
          </button>
        )}
        {canDismiss && (
          <button
            type="button"
            onClick={dismissBanner}
            className="p-1 text-neutral-400 hover:text-white transition-colors cursor-pointer"
            title="Dismiss for this session"
            aria-label="Dismiss update banner"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
