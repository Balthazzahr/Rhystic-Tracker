import React from "react";
import { X, ExternalLink, Sparkles, ArrowRight, RefreshCw, Globe } from "lucide-react";
import symbolIcon from "../assets/RhysticTrackerICON.svg";
import { useModalEscape } from "../utils/modalStack";

export const RHYSTIC_GITHUB_ISSUES_URL =
  "https://github.com/Balthazzahr/Rhystic-Tracker/issues";
export const RHYSTIC_GITHUB_PULLS_URL =
  "https://github.com/Balthazzahr/Rhystic-Tracker/pulls";
export const RHYSTIC_WEBSITE_URL =
  "https://balthazzahr.github.io/Rhystic-Tracker/";

interface WhatsNewModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenCardLibrary?: () => void;
  onOpenGitHubIssues?: () => void;
}

const V250_FEATURES = [
  {
    title: "Single-Click In-App Updates",
    icon: <RefreshCw className="w-4 h-4 text-emerald-400" />,
    desc: "Signed GitHub Releases updates check quietly on launch, show a non-intrusive banner, and download, verify, install and restart in one click. Never interrupts an active match.",
    badge: "New",
  },
  {
    title: "Settings → About Update Center",
    icon: <i className="ms ms-ability-prototype text-amber-300 text-base" />,
    desc: "Check for Updates manually, see current version and update status, toggle automatic launch checks, and read release notes — with actionable offline and signature errors.",
    badge: "New",
  },
  {
    title: "Auto-Updating Linux AppImage",
    icon: <i className="ms ms-planeswalker text-sky-400 text-base" />,
    desc: "The one-line installer now installs the AppImage with bundled rhystic-memread helper, desktop launcher and in-app updates. The raw tarball remains available as manual-update legacy.",
    badge: "Improved",
  },
  {
    title: "Official Homepage",
    icon: <Globe className="w-4 h-4 text-violet-300" />,
    desc: "A new static homepage at balthazzahr.github.io/Rhystic-Tracker with OS-specific downloads, approved screenshots, feature highlights, FAQ and legal attributions — no analytics.",
    badge: "New",
  },
  {
    title: "macOS & Windows Updates",
    icon: <i className="ms ms-ability-duels-renowned text-amber-400 text-base" />,
    desc: "Windows NSIS installs and the ad-hoc signed macOS app bundle now receive signed updates through the same manifest. Gatekeeper and SmartScreen steps are documented on the site.",
    badge: "New",
  },
  {
    title: "Test Environment Guard",
    icon: <i className="ms ms-ability-scry text-emerald-300 text-base" />,
    desc: "Updates are hard-disabled in Test Environment builds, so rhystic_dev.db sessions can never download or overwrite your production installation.",
    badge: "Safe",
  },
];

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({
  isOpen,
  onClose,
  onOpenCardLibrary,
  onOpenGitHubIssues,
}) => {
  useModalEscape(isOpen, onClose, 20);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 select-none">
      <div className="relative w-full max-w-2xl rt-panel-solid border border-white/20 shadow-2xl rounded-none overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header Ribbon */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-300 rounded-none">
              <img src={symbolIcon} alt="Rhystic Tracker" className="w-5 h-5 object-contain" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold uppercase tracking-widest text-amber-400">
                  Version 2.5.0 · Major Update
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 bg-emerald-400/10 text-emerald-300 border border-emerald-400/30 rounded-none uppercase">
                  Stable
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-display font-bold uppercase tracking-wider text-white">
                One-Click Updates &amp; Official Homepage
              </h2>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-neutral-400 hover:text-white hover:bg-white/[0.08] transition-all cursor-pointer rounded-none border border-transparent hover:border-white/10"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-5 custom-scrollbar">
          <p className="text-sm text-neutral-300 leading-relaxed font-sans">
            Welcome to <strong className="text-white">Rhystic Tracker v2.5.0</strong>! Rhystic Tracker can now{" "}
            <strong className="text-white">update itself with one click</strong>: signed releases are verified and
            installed from GitHub Releases, then the app restarts into the new version. Linux moves to a recommended
            auto-updating AppImage, and there is a new official homepage with downloads and documentation.
          </p>

          {/* Update tip */}
          <div className="p-3.5 bg-amber-500/10 border border-amber-400/40 rounded-none text-xs text-amber-100 leading-relaxed font-sans">
            <strong className="text-amber-300 uppercase font-mono tracking-wider">Update Tip:</strong>{" "}
            Open <strong>Settings → About &amp; Updates</strong> to check for updates manually and choose whether to check
            automatically on launch. If a live match is active, the update waits until the match ends before restarting.
          </div>

          {/* Feature Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {V250_FEATURES.map((feat) => (
              <div
                key={feat.title}
                className="p-3.5 bg-white/[0.02] border border-white/10 hover:border-white/20 transition-all flex flex-col gap-1.5 rounded-none"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {feat.icon}
                    <span className="font-sans font-bold text-sm text-neutral-100">
                      {feat.title}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 bg-white/[0.05] text-neutral-400 border border-white/10 rounded-none">
                    {feat.badge}
                  </span>
                </div>
                <p className="text-xs text-neutral-400 leading-normal font-sans">
                  {feat.desc}
                </p>
              </div>
            ))}
          </div>

          <div className="p-3.5 bg-sky-950/20 border border-sky-500/30 flex items-start gap-3 rounded-none">
            <Sparkles className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
            <p className="text-xs text-neutral-300 leading-relaxed font-sans">
              <strong className="text-white">Everything from v2.4.x is still here</strong> — Card Inspector, Draft
              Helper with 17Lands datasets, Live Library Sync, Packs &amp; Rewards, Leaderboards, Achievements and all
              your local data in SQLite. Your database and settings are preserved across updates.
            </p>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-white/10 bg-white/[0.02] flex items-center justify-between gap-3 flex-wrap">
          <span className="text-[10px] font-mono text-neutral-500 uppercase tracking-wider">
            Shown once on v2.5.0 · 17Lands Data (CC BY 4.0)
          </span>
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-mono font-semibold text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-all cursor-pointer border border-transparent hover:border-white/10 rounded-none uppercase tracking-wider"
            >
              Got It
            </button>
            {onOpenGitHubIssues && (
              <button
                onClick={onOpenGitHubIssues}
                className="px-4 py-2 text-xs font-mono font-semibold text-amber-200 hover:text-white bg-amber-500/10 hover:bg-amber-500/20 transition-all cursor-pointer border border-amber-500/40 rounded-none uppercase tracking-wider flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5 text-amber-300" />
                GitHub Issues
              </button>
            )}
            {onOpenCardLibrary && (
              <button
                onClick={() => {
                  onClose();
                  onOpenCardLibrary();
                }}
                className="px-5 py-2 text-xs font-mono font-bold text-neutral-950 bg-amber-400 hover:bg-amber-300 transition-all cursor-pointer flex items-center gap-1.5 rounded-none uppercase tracking-wider"
              >
                <span>Open Card Library</span>
                <ArrowRight className="w-3.5 h-3.5 text-neutral-950" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
