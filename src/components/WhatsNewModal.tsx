import React from "react";
import { X, ExternalLink, Sparkles, ArrowRight } from "lucide-react";
import symbolIcon from "../assets/RhysticTrackerICON.svg";
import { BoosterPackGlyph } from "./common/SectionGlyphs";
import { useModalEscape } from "../utils/modalStack";

export const RHYSTIC_GITHUB_ISSUES_URL =
  "https://github.com/Balthazzahr/Rhystic-Tracker/issues";
export const RHYSTIC_GITHUB_PULLS_URL =
  "https://github.com/Balthazzahr/Rhystic-Tracker/pulls";

interface WhatsNewModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenCardLibrary?: () => void;
  onOpenGitHubIssues?: () => void;
}

const V240_FEATURES = [
  {
    title: "Card Inspector Rebuilt",
    icon: <i className="ms ms-ability-scry text-amber-300 text-base" />,
    desc: "Single, double and triple-column layouts with a larger title bar, printing/style controls, mechanic chips with offline rules reminders, keyword-highlighted Oracle text, Legal In chips, deck rows and deck round-trip navigation.",
    badge: "New",
  },
  {
    title: "Draft Analytics & Play Stats",
    icon: <i className="ms ms-ability-constellation text-emerald-400 text-base" />,
    desc: "17Lands format selector in the header, grade scale and pick advice, color-pair insights, Last Seen vs Taken, weighted Deck Win Rate / Card Impact, Last 10 Played, mulligans, turn heat and damage splits.",
    badge: "New",
  },
  {
    title: "Smart Accordion Defaults",
    icon: <i className="ms ms-ability-prototype text-sky-400 text-base" />,
    desc: "Choose Expanded, Collapsed or Smart independently for Draft Analytics and Combat & Play Stats. Smart opens Draft for the newest standard sets with ratings and Play Stats when Games Cast is at least one.",
    badge: "New",
  },
  {
    title: "17Lands Dataset Browser",
    icon: <i className="ms ms-ability-adventure text-teal-300 text-base" />,
    desc: "Browse every published set from the datasets branch, check cached/update/missing status, and download single sets or all missing/outdated datasets on demand for Draft and Card Inspector ratings.",
    badge: "New",
  },
  {
    title: "Ranked Ladder & Toughest Matchups",
    icon: <i className="ms ms-planeswalker text-violet-300 text-base" />,
    desc: "Ranked Ladder plots season progression on a true time axis from official season dates with fixed rolling windows. Fun Facts Toughest Matchups now uses art crops with commander names and rotates the top three every 5s.",
    badge: "Improved",
  },
  {
    title: "Packs Fixes & Visual Polish",
    icon: <BoosterPackGlyph className="w-4 h-4 text-amber-400" />,
    desc: "Fixed memory booster capture for repeated identical openings and stale feed entries, repaired over-counted rows, sorted reward history cards by rarity with subtle borders, and added modern-frame card placeholders plus a new loading spinner.",
    badge: "Fixed",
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
                  Version 2.4.1 · Major Update
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 bg-emerald-400/10 text-emerald-300 border border-emerald-400/30 rounded-none uppercase">
                  Stable
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-display font-bold uppercase tracking-wider text-white">
                Card Inspector Overhaul &amp; Community Feedback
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
            Welcome to <strong className="text-white">Rhystic Tracker v2.4.1</strong>! The{" "}
            <strong className="text-white">Card Inspector</strong> has been rebuilt from the ground up with three
            responsive layouts, full <strong className="text-white">Draft Analytics</strong> and{" "}
            <strong className="text-white">Combat &amp; Play Stats</strong>, mechanic reminders, previous/next
            navigation and <strong className="text-white">Smart fold defaults</strong>. Draft adds a 17Lands{" "}
            <strong className="text-white">Dataset Browser</strong>, Ranked Ladder moves to a true season time axis,
            and Packs/Rewards get important reliability fixes.
          </p>

          {/* Frame backgrounds highlight */}
          <div className="p-3.5 bg-amber-500/10 border border-amber-400/40 rounded-none text-xs text-amber-100 leading-relaxed font-sans">
            <strong className="text-amber-300 uppercase font-mono tracking-wider">Card Inspector Tip:</strong>{" "}
            Open any card, switch between Single / Double / Triple layouts from the title bar, click a mechanic chip
            for its rules reminder, and set Expanded / Collapsed / Smart defaults in Settings → General → Card
            Inspector.
          </div>

          {/* Feature Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {V240_FEATURES.map((feat) => (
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
              <strong className="text-white">The Live Draft Helper is still here</strong> — now with an in-app 17Lands
              Dataset Browser to download missing sets and historical ratings on demand, alongside pick spotlights,
              Live Draft Overlay, Multi-Build 40-Card Deck Builder and Pick-by-Pick Replay.
            </p>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-white/10 bg-white/[0.02] flex items-center justify-between gap-3 flex-wrap">
          <span className="text-[10px] font-mono text-neutral-500 uppercase tracking-wider">
            Shown once on v2.4.1 · 17Lands Data (CC BY 4.0)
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
