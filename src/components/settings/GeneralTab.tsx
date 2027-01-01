import React from 'react';
import { Sliders } from 'lucide-react';
import { CustomDropdown } from '../CustomDropdown';
import { MTG_COLORS } from './types';
import { InspectorAccordionMode } from '../../utils/cardInspectorDefaults';

export interface GeneralTabProps {
  palette: any;
  isSearching: boolean;
  // Search flags
  matchMinimize: boolean;
  matchAutoSwitch: boolean;
  matchAlwaysOnTop: boolean;
  matchAutoOpenDeckTracker?: boolean;
  matchAutoOpenDraftOverlay?: boolean;
  matchAudioCues: boolean;
  matchExcludeSparky: boolean;
  matchConfirmDelete: boolean;
  matchAllowDelete: boolean;
  matchAutoExport: boolean;
  matchStartupTab: boolean;
  matchPersistDashboardPage: boolean;
  matchCardInspectorView: boolean;
  matchSetupWizard: boolean;

  // State values
  minimizeToTray: boolean;
  autoSwitchLiveHud: boolean;
  liveHudAlwaysOnTop: boolean;
  autoOpenDeckTracker?: boolean;
  rememberDeckTrackerPosition?: boolean;
  autoOpenDraftOverlay?: boolean;
  excludeSparkyMatches: boolean;
  enableAudioCues: boolean;
  confirmDeckDelete: boolean;
  allowMatchDeletion: boolean;
  autoExportMatches: boolean;
  autoExportFormat: string;
  defaultStartupTab: string;
  persistDashboardPage: boolean;
  cardInspectorDefaultView: 'card' | 'details' | 'full';
  cardInspectorDraftMode: InspectorAccordionMode;
  cardInspectorStatsMode: InspectorAccordionMode;

  // Options
  autoExportFormatOptions: { value: string; label: string }[];
  startupTabOptions: { value: string; label: string }[];

  // Action Handlers
  onToggleMinimizeToTray: (val: boolean) => void;
  onToggleAutoSwitchLiveHud: (val: boolean) => void;
  onToggleAlwaysOnTop: (val: boolean) => void;
  onToggleAutoOpenDeckTracker?: (val: boolean) => void;
  onToggleRememberDeckTrackerPosition?: (val: boolean) => void;
  onToggleAutoOpenDraftOverlay?: (val: boolean) => void;
  onToggleExcludeSparky: (val: boolean) => void;
  onToggleAudioCues: (val: boolean) => void;
  onToggleConfirmDeckDelete: (val: boolean) => void;
  onToggleAllowMatchDeletion: (val: boolean) => void;
  onToggleAutoExport: (val: boolean) => void;
  onChangeAutoExportFormat: (val: string) => void;
  onChangeDefaultStartupTab: (val: string) => void;
  onTogglePersistDashboardPage: (val: boolean) => void;
  onChangeCardInspectorDefaultView: (val: 'card' | 'details' | 'full') => void;
  onChangeCardInspectorDraftMode: (val: InspectorAccordionMode) => void;
  onChangeCardInspectorStatsMode: (val: InspectorAccordionMode) => void;
  onOpenResetWizardModal: () => void;
}

export const GeneralTab: React.FC<GeneralTabProps> = ({
  palette,
  isSearching,
  matchMinimize,
  matchAutoSwitch,
  matchAlwaysOnTop,
  matchAutoOpenDeckTracker,
  matchAutoOpenDraftOverlay,
  matchAudioCues,
  matchExcludeSparky,
  matchConfirmDelete,
  matchAllowDelete,
  matchAutoExport,
  matchStartupTab,
  matchPersistDashboardPage,
  matchCardInspectorView,
  matchSetupWizard,
  minimizeToTray,
  autoSwitchLiveHud,
  liveHudAlwaysOnTop,
  autoOpenDeckTracker,
  rememberDeckTrackerPosition,
  autoOpenDraftOverlay,
  excludeSparkyMatches,
  enableAudioCues,
  confirmDeckDelete,
  allowMatchDeletion,
  autoExportMatches,
  autoExportFormat,
  defaultStartupTab,
  persistDashboardPage,
  cardInspectorDefaultView,
  cardInspectorDraftMode,
  cardInspectorStatsMode,
  autoExportFormatOptions,
  startupTabOptions,
  onToggleMinimizeToTray,
  onToggleAutoSwitchLiveHud,
  onToggleAlwaysOnTop,
  onToggleAutoOpenDeckTracker,
  onToggleRememberDeckTrackerPosition,
  onToggleAutoOpenDraftOverlay,
  onToggleExcludeSparky,
  onToggleAudioCues,
  onToggleConfirmDeckDelete,
  onToggleAllowMatchDeletion,
  onToggleAutoExport,
  onChangeAutoExportFormat,
  onChangeDefaultStartupTab,
  onTogglePersistDashboardPage,
  onChangeCardInspectorDefaultView,
  onChangeCardInspectorDraftMode,
  onChangeCardInspectorStatsMode,
  onOpenResetWizardModal,
}) => {
  return (
    <div className="space-y-6">
      {/* Application Behavior Sub-section */}
      {(matchMinimize || matchAutoSwitch || matchAlwaysOnTop || matchAutoOpenDeckTracker || matchAutoOpenDraftOverlay || matchAudioCues || matchExcludeSparky || matchConfirmDelete || matchAllowDelete || !isSearching) && (
        <div className="space-y-3">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <span className="text-[13px] font-semibold uppercase tracking-wider text-neutral-300 font-sans">
              Application Behavior
            </span>
            <span className="text-[12px] font-mono text-neutral-500 uppercase tracking-wider">
              Desktop Lifecycle
            </span>
          </div>

          <div className="divide-y divide-white/5">
            {/* Minimize to Tray */}
            {(matchMinimize || !isSearching) && (
              <div className="flex items-center justify-between py-3">
                <div className="space-y-0.5 pr-4">
                  <p className="text-sm font-bold text-white uppercase tracking-wide font-sans">
                    Minimize to System Tray on Close
                  </p>
                  <p className="text-sm font-sans text-neutral-400">
                    Keep Rhystic Tracker actively tracking matches in the background when the main window is closed.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={minimizeToTray}
                  onClick={() => onToggleMinimizeToTray(!minimizeToTray)}
                  style={minimizeToTray ? { backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border } : undefined}
                  className={`relative inline-flex items-center h-5 w-10 shrink-0 cursor-pointer border transition-colors ${
                    minimizeToTray ? '' : 'bg-white/[0.04] border-white/15'
                  }`}
                >
                  <span
                    style={minimizeToTray ? { backgroundColor: MTG_COLORS.green.base } : undefined}
                    className={`inline-block h-3.5 w-3.5 transform transition-transform ${
                      minimizeToTray ? 'translate-x-5' : 'translate-x-0.5 bg-neutral-500'
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Auto Switch Live HUD */}
            {(matchAutoSwitch || !isSearching) && (
              <div className="flex items-center justify-between py-3">
                <div className="space-y-0.5 pr-4">
                  <p className="text-sm font-bold text-white uppercase tracking-wide font-sans">
                    Auto-Switch to Live Match HUD on Game Start
                  </p>
                  <p className="text-sm font-sans text-neutral-400">
                    Automatically switch to the Live Match HUD tab whenever a new match begins in MTGA.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoSwitchLiveHud}
                  onClick={() => onToggleAutoSwitchLiveHud(!autoSwitchLiveHud)}
                  style={autoSwitchLiveHud ? { backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border } : undefined}
                  className={`relative inline-flex items-center h-5 w-10 shrink-0 cursor-pointer border transition-colors ${
                    autoSwitchLiveHud ? '' : 'bg-white/[0.04] border-white/15'
                  }`}
                >
                  <span
                    style={autoSwitchLiveHud ? { backgroundColor: MTG_COLORS.green.base } : undefined}
                    className={`inline-block h-3.5 w-3.5 transform transition-transform ${
                      autoSwitchLiveHud ? 'translate-x-5' : 'translate-x-0.5 bg-neutral-500'
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Live HUD Always on Top */}
            {(matchAlwaysOnTop || !isSearching) && (
              <div className="flex items-center justify-between py-3">
                <div className="space-y-0.5 pr-4">
                  <p className="text-sm font-bold text-white uppercase tracking-wide font-sans">
                    Pin Window Always on Top (In-Game Overlay)
                  </p>
                  <p className="text-sm font-sans text-neutral-400">
                    Keep Rhystic Tracker floating on top of MTG Arena when playing in windowed or borderless mode.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={liveHudAlwaysOnTop}
                  onClick={() => onToggleAlwaysOnTop(!liveHudAlwaysOnTop)}
                  style={liveHudAlwaysOnTop ? { backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border } : undefined}
                  className={`relative inline-flex items-center h-5 w-10 shrink-0 cursor-pointer border transition-colors ${
                    liveHudAlwaysOnTop ? '' : 'bg-white/[0.04] border-white/15'
                  }`}
                >
                  <span
                    style={liveHudAlwaysOnTop ? { backgroundColor: MTG_COLORS.green.base } : undefined}
                    className={`inline-block h-3.5 w-3.5 transform transition-transform ${
                      liveHudAlwaysOnTop ? 'translate-x-5' : 'translate-x-0.5 bg-neutral-500'
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Auto Open Live Deck Tracker Popup */}
            {(matchAutoOpenDeckTracker || !isSearching) && (
              <div className="flex items-center justify-between py-3">
                <div className="space-y-0.5 pr-4">
                  <p className="text-sm font-bold text-white uppercase tracking-wide font-sans">
                    Auto-Open Live Deck Tracker Overlay
                  </p>
                  <p className="text-sm font-sans text-neutral-400">
                    Automatically launch the floating, detached live deck tracker pop-up window when a new match begins.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoOpenDeckTracker}
                  onClick={() => onToggleAutoOpenDeckTracker?.(!autoOpenDeckTracker)}
                  style={autoOpenDeckTracker ? { backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border } : undefined}
                  className={`relative inline-flex items-center h-5 w-10 shrink-0 cursor-pointer border transition-colors ${
                    autoOpenDeckTracker ? '' : 'bg-white/[0.04] border-white/15'
                  }`}
                >
                  <span
                    style={autoOpenDeckTracker ? { backgroundColor: MTG_COLORS.green.base } : undefined}
                    className={`inline-block h-3.5 w-3.5 transform transition-transform ${
                      autoOpenDeckTracker ? 'translate-x-5' : 'translate-x-0.5 bg-neutral-500'
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Remember Deck Tracker Window Position & Size */}
            {(matchAutoOpenDeckTracker || !isSearching) && (
              <div className="flex items-center justify-between py-3">
                <div className="space-y-0.5 pr-4">
                  <p className="text-sm font-bold text-white uppercase tracking-wide font-sans">
                    Remember Deck Tracker Position &amp; Size
                  </p>
                  <p className="text-sm font-sans text-neutral-400">
                    Preserve the exact screen coordinates and dimensions where you last positioned the deck tracker pop-up on this machine.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={rememberDeckTrackerPosition}
                  onClick={() => onToggleRememberDeckTrackerPosition?.(!rememberDeckTrackerPosition)}
                  style={rememberDeckTrackerPosition ? { backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border } : undefined}
                  className={`relative inline-flex items-center h-5 w-10 shrink-0 cursor-pointer border transition-colors ${
                    rememberDeckTrackerPosition ? '' : 'bg-white/[0.04] border-white/15'
                  }`}
                >
                  <span
                    style={rememberDeckTrackerPosition ? { backgroundColor: MTG_COLORS.green.base } : undefined}
                    className={`inline-block h-3.5 w-3.5 transform transition-transform ${
                      rememberDeckTrackerPosition ? 'translate-x-5' : 'translate-x-0.5 bg-neutral-500'
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Auto Open Live Draft Overlay */}
            {(matchAutoOpenDraftOverlay || !isSearching) && (
              <div className="flex items-center justify-between py-3">
                <div className="space-y-0.5 pr-4">
                  <p className="text-sm font-bold text-white uppercase tracking-wide font-sans">
                    Auto-Open Live Draft Overlay
                  </p>
                  <p className="text-sm font-sans text-neutral-400">
                    Automatically open the floating Live Draft Helper overlay when you enter a draft in MTG Arena. Closing it dismisses it for the rest of that draft.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoOpenDraftOverlay}
                  onClick={() => onToggleAutoOpenDraftOverlay?.(!autoOpenDraftOverlay)}
                  style={autoOpenDraftOverlay ? { backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border } : undefined}
                  className={`relative inline-flex items-center h-5 w-10 shrink-0 cursor-pointer border transition-colors ${
                    autoOpenDraftOverlay ? '' : 'bg-white/[0.04] border-white/15'
                  }`}
                >
                  <span
                    style={autoOpenDraftOverlay ? { backgroundColor: MTG_COLORS.green.base } : undefined}
                    className={`inline-block h-3.5 w-3.5 transform transition-transform ${
                      autoOpenDraftOverlay ? 'translate-x-5' : 'translate-x-0.5 bg-neutral-500'
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Exclude Sparky / Bot Matches */}
            {(matchExcludeSparky || !isSearching) && (
              <div className="flex items-center justify-between py-3">
                <div className="space-y-0.5 pr-4">
                  <p className="text-sm font-bold text-white uppercase tracking-wide font-sans">
                    Exclude Sparky & Tutorial Matches
                  </p>
                  <p className="text-sm font-sans text-neutral-400">
                    Ignore practice matches against Sparky or tutorial challenges in match history and win-rate statistics.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={excludeSparkyMatches}
                  onClick={() => onToggleExcludeSparky(!excludeSparkyMatches)}
                  style={excludeSparkyMatches ? { backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border } : undefined}
                  className={`relative inline-flex items-center h-5 w-10 shrink-0 cursor-pointer border transition-colors ${
                    excludeSparkyMatches ? '' : 'bg-white/[0.04] border-white/15'
                  }`}
                >
                  <span
                    style={excludeSparkyMatches ? { backgroundColor: MTG_COLORS.green.base } : undefined}
                    className={`inline-block h-3.5 w-3.5 transform transition-transform ${
                      excludeSparkyMatches ? 'translate-x-5' : 'translate-x-0.5 bg-neutral-500'
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Audio Cues */}
            {(matchAudioCues || !isSearching) && (
              <div className="flex items-center justify-between py-3">
                <div className="space-y-0.5 pr-4">
                  <p className="text-sm font-bold text-white uppercase tracking-wide font-sans">
                    Sound Effects & Audio Cues
                  </p>
                  <p className="text-sm font-sans text-neutral-400">
                    Play subtle audio notifications when a match starts, when a victory/defeat is recorded, and on achievement unlock.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enableAudioCues}
                  onClick={() => onToggleAudioCues(!enableAudioCues)}
                  style={enableAudioCues ? { backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border } : undefined}
                  className={`relative inline-flex items-center h-5 w-10 shrink-0 cursor-pointer border transition-colors ${
                    enableAudioCues ? '' : 'bg-white/[0.04] border-white/15'
                  }`}
                >
                  <span
                    style={enableAudioCues ? { backgroundColor: MTG_COLORS.green.base } : undefined}
                    className={`inline-block h-3.5 w-3.5 transform transition-transform ${
                      enableAudioCues ? 'translate-x-5' : 'translate-x-0.5 bg-neutral-500'
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Confirm Deck Delete */}
            {(matchConfirmDelete || !isSearching) && (
              <div className="flex items-center justify-between py-3">
                <div className="space-y-0.5 pr-4">
                  <p className="text-sm font-bold text-white uppercase tracking-wide font-sans">
                    Confirm Before Deleting Decks
                  </p>
                  <p className="text-sm font-sans text-neutral-400">
                    Prompt with a confirmation dialog when deleting a deck from the Deck Library.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={confirmDeckDelete}
                  onClick={() => onToggleConfirmDeckDelete(!confirmDeckDelete)}
                  style={confirmDeckDelete ? { backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border } : undefined}
                  className={`relative inline-flex items-center h-5 w-10 shrink-0 cursor-pointer border transition-colors ${
                    confirmDeckDelete ? '' : 'bg-white/[0.04] border-white/15'
                  }`}
                >
                  <span
                    style={confirmDeckDelete ? { backgroundColor: MTG_COLORS.green.base } : undefined}
                    className={`inline-block h-3.5 w-3.5 transform transition-transform ${
                      confirmDeckDelete ? 'translate-x-5' : 'translate-x-0.5 bg-neutral-500'
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Allow Match Deletion in History */}
            {(matchAllowDelete || !isSearching) && (
              <div className="flex items-center justify-between py-3">
                <div className="space-y-0.5 pr-4">
                  <p className="text-sm font-bold text-white uppercase tracking-wide font-sans">
                    Enable Match Deletion in History
                  </p>
                  <p className="text-sm font-sans text-neutral-400">
                    Add a Delete column with a trash icon to Match History table view, allowing permanent removal of specific matches from the database.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={allowMatchDeletion}
                  onClick={() => onToggleAllowMatchDeletion(!allowMatchDeletion)}
                  style={allowMatchDeletion ? { backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border } : undefined}
                  className={`relative inline-flex items-center h-5 w-10 shrink-0 cursor-pointer border transition-colors ${
                    allowMatchDeletion ? '' : 'bg-white/[0.04] border-white/15'
                  }`}
                >
                  <span
                    style={allowMatchDeletion ? { backgroundColor: MTG_COLORS.green.base } : undefined}
                    className={`inline-block h-3.5 w-3.5 transform transition-transform ${
                      allowMatchDeletion ? 'translate-x-5' : 'translate-x-0.5 bg-neutral-500'
                    }`}
                  />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Data Export Sub-section */}
      {(matchAutoExport || !isSearching) && (
        <div className="space-y-3 pt-2">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <span className="text-[13px] font-semibold uppercase tracking-wider text-neutral-300 font-sans">
              Automated Data Export
            </span>
            <span className="text-[12px] font-mono text-neutral-500 uppercase tracking-wider">
              Match Archives
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            <div className="flex items-center justify-between p-3 border border-white/10 rt-panel-elevated">
              <div className="space-y-0.5 pr-2">
                <p className="text-sm font-bold text-white font-sans uppercase">Auto-Export Completed Matches</p>
                <p className="text-[13px] font-sans text-neutral-400">Save structured record files upon match end.</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoExportMatches}
                onClick={() => onToggleAutoExport(!autoExportMatches)}
                style={autoExportMatches ? { backgroundColor: MTG_COLORS.green.bg, borderColor: MTG_COLORS.green.border } : undefined}
                className={`relative inline-flex items-center h-5 w-9 shrink-0 cursor-pointer border transition-colors ${
                  autoExportMatches ? '' : 'bg-white/[0.04] border-white/15'
                }`}
              >
                <span
                  style={autoExportMatches ? { backgroundColor: MTG_COLORS.green.base } : undefined}
                  className={`inline-block h-3 w-3 transform transition-transform ${
                    autoExportMatches ? 'translate-x-5' : 'translate-x-1 bg-neutral-500'
                  }`}
                />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-[12px] font-mono uppercase text-neutral-400 font-bold">
                Export File Format
              </label>
              <CustomDropdown
                options={autoExportFormatOptions}
                value={autoExportFormat}
                onChange={onChangeAutoExportFormat}
                palette={palette}
              />
            </div>
          </div>
        </div>
      )}

      {/* Startup & Navigation Sub-section */}
      {(matchStartupTab || matchPersistDashboardPage || matchSetupWizard || !isSearching) && (
        <div className="space-y-3 pt-2">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <span className="text-[13px] font-semibold uppercase tracking-wider text-neutral-300 font-sans">
              Startup & Navigation
            </span>
            <span className="text-[12px] font-mono text-neutral-500 uppercase tracking-wider">
              Workspaces
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-1">
            {(matchStartupTab || !isSearching) && (
              <div className="space-y-2">
                <label className="text-[12px] font-mono uppercase text-neutral-400 font-bold">
                  Default Startup Tab
                </label>
                <CustomDropdown
                  options={startupTabOptions}
                  value={defaultStartupTab}
                  onChange={onChangeDefaultStartupTab}
                  palette={palette}
                />
                <p className="text-[13px] font-sans text-neutral-500">
                  View loaded automatically when Rhystic Tracker starts.
                </p>
              </div>
            )}

            {(matchPersistDashboardPage || !isSearching) && (
              <div className="flex items-center justify-between p-3 border border-white/10 rt-panel-elevated">
                <div className="space-y-0.5 pr-2">
                  <p className="text-sm font-bold text-white font-sans uppercase">Remember Dashboard Page</p>
                  <p className="text-[13px] font-sans text-neutral-400">
                    {persistDashboardPage
                      ? "Keep last viewed dashboard page across tab switches and restarts."
                      : "Always reset to Dashboard Page 1 when navigating to dashboard."}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={persistDashboardPage}
                  onClick={() => onTogglePersistDashboardPage(!persistDashboardPage)}
                  style={persistDashboardPage ? { backgroundColor: MTG_COLORS.blue.bg, borderColor: MTG_COLORS.blue.border } : undefined}
                  className={`relative inline-flex items-center h-5 w-9 shrink-0 cursor-pointer border transition-colors ${
                    persistDashboardPage ? '' : 'bg-white/[0.04] border-white/15'
                  }`}
                >
                  <span
                    style={persistDashboardPage ? { backgroundColor: MTG_COLORS.blue.base } : undefined}
                    className={`inline-block h-3 w-3 transform transition-transform ${
                      persistDashboardPage ? 'translate-x-5' : 'translate-x-1 bg-neutral-500'
                    }`}
                  />
                </button>
              </div>
            )}

            {(matchSetupWizard || !isSearching) && (
              <div className="space-y-2 md:col-span-2">
                <label className="text-[12px] font-mono uppercase text-neutral-400 font-bold">
                  First-Time Setup Assistant
                </label>
                <div>
                  <button
                    onClick={onOpenResetWizardModal}
                    className="w-full sm:w-auto px-4 py-2 border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] active:scale-95 text-sm font-mono font-bold uppercase tracking-wider text-white transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Sliders className="w-3.5 h-3.5" style={{ color: MTG_COLORS.blue.text }} /> Re-run Setup Wizard
                  </button>
                </div>
                <p className="text-[13px] font-sans text-neutral-500">
                  Re-opens the wizard to re-scan log paths and card databases.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Card Inspector Sub-section */}
      {(matchCardInspectorView || !isSearching) && (
        <div className="space-y-3 pt-2">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <span className="text-[13px] font-semibold uppercase tracking-wider text-neutral-300 font-sans">
              Card Inspector
            </span>
            <span className="text-[12px] font-mono text-neutral-500 uppercase tracking-wider">
              Defaults
            </span>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-bold text-white font-sans">
              Card inspector default view
            </label>
            <p className="text-[13px] font-sans text-neutral-400">
              How the inspector opens. You can still switch views while it's open.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              {(
                [
                  { id: 'card' as const, label: 'Single column' },
                  { id: 'details' as const, label: 'Double column' },
                  { id: 'full' as const, label: 'Triple column' },
                ]
              ).map((opt) => {
                const active = cardInspectorDefaultView === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeCardInspectorDefaultView(opt.id)}
                    aria-pressed={active}
                    className={`px-4 py-3 border text-sm font-sans font-bold cursor-pointer rounded-none transition-colors ${
                      active ? 'text-white' : 'text-neutral-300 hover:text-white'
                    }`}
                    style={{
                      borderColor: active
                        ? palette?.accent || MTG_COLORS.blue.border
                        : 'rgba(255,255,255,0.12)',
                      backgroundColor: active
                        ? 'rgba(74, 127, 163, 0.28)'
                        : 'rgba(255,255,255,0.03)',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              {
                title: 'Draft Analytics default',
                description:
                  'Expanded always opens Draft Analytics. Collapsed always folds it. Smart opens it for cards with 17Lands data from the three newest standard expansion sets.',
                value: cardInspectorDraftMode,
                onChange: onChangeCardInspectorDraftMode,
              },
              {
                title: 'Combat & Play Stats default',
                description:
                  'Expanded always opens Combat & Play Stats. Collapsed always folds it. Smart opens it only when the card has at least one Games Cast.',
                value: cardInspectorStatsMode,
                onChange: onChangeCardInspectorStatsMode,
              },
            ].map((setting) => (
              <div key={setting.title} className="space-y-2">
                <label className="text-sm font-bold text-white font-sans">
                  {setting.title}
                </label>
                <p className="text-[13px] font-sans text-neutral-400">{setting.description}</p>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {(
                    [
                      { val: 'expanded' as const, label: 'Expanded' },
                      { val: 'collapsed' as const, label: 'Collapsed' },
                      { val: 'smart' as const, label: 'Smart' },
                    ]
                  ).map((opt) => {
                    const active = setting.value === opt.val;
                    return (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => setting.onChange(opt.val)}
                        aria-pressed={active}
                        className={`px-3 py-2 border text-xs font-sans font-bold cursor-pointer rounded-none transition-colors ${
                          active ? 'text-white' : 'text-neutral-300 hover:text-white'
                        }`}
                        style={{
                          borderColor: active
                            ? palette?.accent || MTG_COLORS.blue.border
                            : 'rgba(255,255,255,0.12)',
                          backgroundColor: active
                            ? 'rgba(74, 127, 163, 0.28)'
                            : 'rgba(255,255,255,0.03)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
