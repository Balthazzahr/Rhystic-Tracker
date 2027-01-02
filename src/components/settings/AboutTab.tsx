import React from 'react';
import {
  ShieldCheck,
  DownloadCloud,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Lock,
} from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { MTG_COLORS } from './types';
import { RHYSTIC_WEBSITE_URL } from '../WhatsNewModal';
import {
  formatUpdateBytes,
  UpdaterController,
} from '../../hooks/useUpdater';

export interface AboutTabProps {
  isSearching: boolean;
  matchAboutSummary: boolean;
  matchLegal: boolean;
  matchUpdater?: boolean;
  version: string;
  updater?: UpdaterController;
}

const GOLD = '#E5C678';
const GOLD_BORDER = 'rgba(197, 160, 89, 0.45)';

export const AboutTab: React.FC<AboutTabProps> = ({
  isSearching,
  matchAboutSummary,
  matchLegal,
  matchUpdater = false,
  version,
  updater,
}) => {
  const showUpdater = Boolean(updater) && (matchUpdater || !isSearching);

  const percent =
    updater && updater.progress
      ? updater.progress.total && updater.progress.total > 0
        ? Math.min(100, Math.round((updater.progress.downloaded / updater.progress.total) * 100))
        : null
      : null;

  const busyCheck =
    updater &&
    (updater.phase === 'checking' ||
      updater.phase === 'downloading' ||
      updater.phase === 'ready' ||
      updater.phase === 'installing' ||
      updater.phase === 'installed');

  return (
    <div className="space-y-6">
      {/* App Summary */}
      {(matchAboutSummary || !isSearching) && (
        <div className="space-y-3">
          <div className="border-b border-white/10 pb-3 flex items-center justify-between">
            <div className="space-y-0.5">
              <h3 className="text-lg font-bold font-sans uppercase tracking-wide text-white">
                Rhystic Tracker
              </h3>
              <p className="text-sm font-sans text-neutral-400">
                The Next-Generation Native MTG Arena Combat Analytics & Match Companion.
              </p>
            </div>
            <div className="text-right">
              <span className="text-base font-mono font-bold tabular-nums" style={{ color: MTG_COLORS.gold.text }}>v{version}</span>
              <p className="text-[12px] font-mono text-neutral-500">Tauri 2.0 / Rust / React</p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center pt-1">
            <div className="border border-white/10 rt-panel-elevated p-2.5">
              <p className="text-[11px] font-mono uppercase text-neutral-500">Framework</p>
              <p className="text-sm font-mono font-bold text-white mt-0.5">Tauri 2.0</p>
            </div>
            <div className="border border-white/10 rt-panel-elevated p-2.5">
              <p className="text-[11px] font-mono uppercase text-neutral-500">Engine</p>
              <p className="text-sm font-mono font-bold text-white mt-0.5">Rust (WebKit)</p>
            </div>
            <div className="border border-white/10 rt-panel-elevated p-2.5">
              <p className="text-[11px] font-mono uppercase text-neutral-500">Database</p>
              <p className="text-sm font-mono font-bold text-white mt-0.5">SQLite 3</p>
            </div>
            <div className="border border-white/10 rt-panel-elevated p-2.5">
              <p className="text-[11px] font-mono uppercase text-neutral-500">License</p>
              <p className="text-sm font-mono font-bold text-white mt-0.5" style={{ color: MTG_COLORS.green.text }}>Open Source</p>
            </div>
          </div>
        </div>
      )}

      {/* Software Updates */}
      {updater && showUpdater && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div className="flex items-center gap-2" style={{ color: MTG_COLORS.gold.text }}>
              <DownloadCloud className="w-4 h-4" />
              <span className="text-sm font-sans font-bold uppercase tracking-wider">
                Software Updates
              </span>
            </div>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => invoke('open_external_url', { url: RHYSTIC_WEBSITE_URL }).catch(console.error)}
                className="flex items-center gap-1.5 text-xs font-sans uppercase tracking-wider text-neutral-400 hover:text-white transition-colors cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Website
              </button>
              {updater.enabled && (
                <button
                  type="button"
                  onClick={updater.openReleaseNotes}
                  className="flex items-center gap-1.5 text-xs font-sans uppercase tracking-wider text-neutral-400 hover:text-white transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Release Notes
                </button>
              )}
            </div>
          </div>

          {!updater.enabled ? (
            <div className="border border-white/10 rt-panel-elevated p-4 flex items-start gap-3">
              <Lock className="w-4 h-4 mt-0.5 shrink-0 text-neutral-400" />
              <div className="space-y-1">
                <p className="text-sm font-sans font-semibold text-neutral-200">
                  {updater.disabledReason || 'Updates are disabled in this build'}
                </p>
                <p className="text-xs font-sans text-neutral-500 leading-relaxed">
                  In-app updates only run in the production installation. Test Environment builds can never download or install updates over your production app.
                </p>
              </div>
            </div>
          ) : (
            <div className="border border-white/10 rt-panel-elevated p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2.5 text-sm font-sans text-neutral-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={updater.autoCheck}
                    onChange={(e) => updater.setAutoCheck(e.target.checked)}
                    className="w-4 h-4 accent-amber-400 cursor-pointer"
                  />
                  Automatically check for updates on launch
                </label>
                <button
                  type="button"
                  onClick={() => updater.check(true)}
                  disabled={Boolean(busyCheck)}
                  className="flex items-center gap-2 px-3 py-1.5 text-xs font-sans font-bold uppercase tracking-wider rounded-none border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{
                    borderColor: GOLD_BORDER,
                    backgroundColor: 'rgba(197, 160, 89, 0.14)',
                    color: GOLD,
                  }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${updater.phase === 'checking' ? 'animate-spin' : ''}`} />
                  {updater.phase === 'checking' ? 'Checking…' : 'Check for Updates'}
                </button>
              </div>

              <div className="border-t border-white/10 pt-3 space-y-3">
                {/* Idle */}
                {updater.phase === 'idle' && (
                  <p className="text-sm font-sans text-neutral-400">
                    You are running <span className="font-mono text-neutral-200">v{updater.currentVersion || version}</span>. New signed releases are checked automatically in the background.
                  </p>
                )}

                {/* Checking */}
                {updater.phase === 'checking' && (
                  <p className="text-sm font-sans text-neutral-300 flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin" style={{ color: GOLD }} />
                    Checking GitHub Releases for a newer version…
                  </p>
                )}

                {/* Up to date */}
                {updater.phase === 'up_to_date' && (
                  <p className="text-sm font-sans text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4" />
                    Rhystic Tracker v{updater.currentVersion || version} is up to date.
                  </p>
                )}

                {/* Update available */}
                {updater.phase === 'available' && updater.update && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-sans font-semibold" style={{ color: GOLD }}>
                          Update v{updater.update.version} is available
                        </p>
                        <p className="text-xs font-mono text-neutral-500 mt-0.5">
                          Installed v{updater.currentVersion || version}
                          {updater.update.date ? ` · Published ${updater.update.date.slice(0, 10)}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={updater.startUpdate}
                        className="px-3 py-1.5 text-xs font-sans font-bold uppercase tracking-wider rounded-none border transition-colors cursor-pointer"
                        style={{
                          borderColor: GOLD_BORDER,
                          backgroundColor: 'rgba(197, 160, 89, 0.22)',
                          color: GOLD,
                        }}
                      >
                        {updater.liveMatchActive ? 'Download Update' : 'Update Now'}
                      </button>
                    </div>
                    {updater.update.notes && (
                      <div className="border border-white/10 bg-black/20 p-3 max-h-40 overflow-y-auto custom-scrollbar">
                        <pre className="text-xs font-sans text-neutral-300 whitespace-pre-wrap leading-relaxed">
                          {updater.update.notes}
                        </pre>
                      </div>
                    )}
                    {updater.liveMatchActive && (
                      <p className="text-xs font-sans text-amber-200/80">
                        A live match is in progress. The update will download now and wait for your match to end before installing — Rhystic Tracker will never force-restart mid-match.
                      </p>
                    )}
                  </div>
                )}

                {/* Downloading */}
                {updater.phase === 'downloading' && (
                  <div className="space-y-2">
                    <p className="text-sm font-sans text-neutral-300 flex items-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin" style={{ color: GOLD }} />
                      Downloading and verifying update v{updater.update?.version}…
                    </p>
                    <div className="flex items-center gap-3">
                      <div className="flex-1 h-1.5 bg-black/40 border border-white/10 rounded-none overflow-hidden">
                        <div
                          className="h-full transition-[width] duration-150"
                          style={{ width: `${percent ?? 0}%`, backgroundColor: GOLD }}
                        />
                      </div>
                      <span className="text-[11px] font-mono text-neutral-300 tabular-nums shrink-0">
                        {percent !== null ? `${percent}%` : '…'}
                        {updater.progress
                          ? ` · ${formatUpdateBytes(updater.progress.downloaded)}${
                              updater.progress.total
                                ? ` / ${formatUpdateBytes(updater.progress.total)}`
                                : ''
                            }`
                          : ''}
                      </span>
                    </div>
                  </div>
                )}

                {/* Ready to install */}
                {updater.phase === 'ready' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-sm font-sans text-emerald-300 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4" />
                        Update v{updater.update?.version} downloaded and verified.
                      </p>
                      <button
                        type="button"
                        onClick={updater.install}
                        disabled={updater.liveMatchActive}
                        className="px-3 py-1.5 text-xs font-sans font-bold uppercase tracking-wider rounded-none border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        style={{
                          borderColor: GOLD_BORDER,
                          backgroundColor: 'rgba(197, 160, 89, 0.22)',
                          color: GOLD,
                        }}
                      >
                        Install &amp; Restart
                      </button>
                    </div>
                    {updater.liveMatchActive && (
                      <p className="text-xs font-sans text-amber-200/80">
                        Finish your current live match to unlock Install &amp; Restart.
                      </p>
                    )}
                  </div>
                )}

                {/* Installing / installed */}
                {(updater.phase === 'installing' || updater.phase === 'installed') && (
                  <p className="text-sm font-sans text-neutral-300 flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin" style={{ color: GOLD }} />
                    {updater.phase === 'installing'
                      ? 'Installing the verified update. The app will restart automatically…'
                      : 'Update installed — restarting into the new version…'}
                  </p>
                )}

                {/* Error */}
                {updater.phase === 'error' && (
                  <div className="space-y-2">
                    <p className="text-sm font-sans flex items-start gap-2" style={{ color: MTG_COLORS.red.text }}>
                      <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                      <span>{updater.error || 'The update check failed.'}</span>
                    </p>
                    <button
                      type="button"
                      onClick={updater.retry}
                      className="px-3 py-1.5 text-xs font-sans font-bold uppercase tracking-wider rounded-none border transition-colors cursor-pointer"
                      style={{
                        borderColor: 'rgba(184, 80, 58, 0.6)',
                        backgroundColor: 'rgba(184, 80, 58, 0.2)',
                        color: MTG_COLORS.red.text,
                      }}
                    >
                      {updater.update ? 'Retry Update' : 'Try Again'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Legal Attribution */}
      {(matchLegal || !isSearching) && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-2" style={{ color: MTG_COLORS.gold.text }}>
            <ShieldCheck className="w-4 h-4" />
            <span className="text-sm font-sans font-bold uppercase tracking-wider">
              Fan Content Policy & Legal Disclosures
            </span>
          </div>
          <div className="text-sm text-neutral-400 space-y-2 leading-relaxed font-sans border border-white/10 rt-panel-elevated p-4">
            <p>
              <strong className="text-white">Rhystic Tracker</strong> is unofficial Fan Content permitted under the Wizards of the Coast Fan Content Policy. Not approved or endorsed by Wizards of the Coast. Portions of the materials used are property of Wizards of the Coast. © Wizards of the Coast LLC.
            </p>
            <p>
              Card metadata, symbol artwork, and mana pips are fetched via <strong className="text-white">Scryfall's API</strong> under Scryfall's Free Attribution License. Rhystic Tracker is free, open-source software built for the Magic: The Gathering community.
            </p>
            <p>
              Draft card ratings, archetype win rates, and winning-deck targets are aggregated from <strong className="text-white">17Lands Public Data Sets</strong> under the <strong className="text-white">CC BY 4.0</strong> license. Not affiliated with or endorsed by 17Lands.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
