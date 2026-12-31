import React from "react";
import { X, ExternalLink, Sparkles, ArrowRight } from "lucide-react";
import symbolIcon from "../assets/RhysticTrackerICON.svg";
import { BoosterPackGlyph, RewardHistoryGlyph } from "./common/SectionGlyphs";
import { useModalEscape } from "../utils/modalStack";

export const RHYSTIC_GITHUB_ISSUES_URL =
  "https://github.com/Balthazzahr/Rhystic-Tracker/issues";
export const RHYSTIC_GITHUB_PULLS_URL =
  "https://github.com/Balthazzahr/Rhystic-Tracker/pulls";

interface WhatsNewModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenPacks?: () => void;
  onOpenGitHubIssues?: () => void;
}

const V230_FEATURES = [
  {
    title: "Classic & Modern Frame Backgrounds",
    icon: <i className="ms ms-planeswalker text-amber-300 text-base" />,
    desc: "New Classic Frame (1993 Alpha/Beta) and Modern Frame (M15) wallpaper modes with seamless high-resolution textures, per-color brightness normalization, and a dedicated Frame Darkness selector (0 / 25 / 50 / 75%).",
    badge: "New",
  },
  {
    title: "Unified Translucent Surfaces",
    icon: <Sparkles className="w-4 h-4 text-sky-400" />,
    desc: "Every page, panel, modal, dropdown, and tab now shares the same theme-tinted translucent baseline as the sidebar, with brighter selected tabs, lighter/darker tiers, and a clearer Live Match HUD watermark.",
    badge: "Redesigned",
  },
  {
    title: "Live Leaderboards & Change Highlights",
    icon: <i className="ms ms-ability-constellation text-emerald-400 text-base" />,
    desc: "Leaderboards now load instantly from a saved snapshot and review the database in the background. When records change, rows slide into place with green/red movement arrows left of the artwork, value-change pills, and a highlight that stays until you leave the page.",
    badge: "New",
  },
  {
    title: "Reward History & Cosmetic Capture",
    icon: <RewardHistoryGlyph className="w-4 h-4 text-amber-400" />,
    desc: "In-game card, wildcard, and cosmetic rewards are tracked alongside pack openings in Pack & Card Reward History, with click-through focus into the Cosmetics previewer and more reliable reward capture.",
    badge: "Improved",
  },
  {
    title: "Readable Settings",
    icon: <i className="ms ms-ability-prototype text-amber-300 text-base" />,
    desc: "Settings now centers its content column and uses larger, easier-to-read typography across every tab, dropdown, and dialog.",
    badge: "Improved",
  },
  {
    title: "Fixes & Polish",
    icon: <BoosterPackGlyph className="w-4 h-4 text-amber-400" />,
    desc: "Fixed the Achievements card-view resize crash, removed unnecessary card-view background layers in Card/Deck Library and Rhystic Achievements, and refined the Cosmetics overview layout.",
    badge: "Fixed",
  },
];

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({
  isOpen,
  onClose,
  onOpenPacks,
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
                  Version 2.3.0 · Major Update
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 bg-emerald-400/10 text-emerald-300 border border-emerald-400/30 rounded-none uppercase">
                  Stable
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-display font-bold uppercase tracking-wider text-white">
                A New Look &amp; Live Leaderboards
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
            Welcome to <strong className="text-white">Rhystic Tracker v2.3.0</strong>! This release brings new{" "}
            <strong className="text-white">Classic &amp; Modern Frame backgrounds</strong>, a unified translucent visual
            system, instant cached <strong className="text-white">Leaderboards</strong> with live change animations,
            readable <strong className="text-white">Settings</strong>, and a round of reward and interface fixes.
          </p>

          {/* Frame backgrounds highlight */}
          <div className="p-3.5 bg-amber-500/10 border border-amber-400/40 rounded-none text-xs text-amber-100 leading-relaxed font-sans">
            <strong className="text-amber-300 uppercase font-mono tracking-wider">New Backgrounds Tip:</strong>{" "}
            Choose Classic Frame, Modern Frame, or one of the other wallpaper modes in Settings → Appearance &amp;
            Themes, then dial in the separate Frame Darkness control.
          </div>

          {/* Feature Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {V230_FEATURES.map((feat) => (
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
              <strong className="text-white">The v2.0.0 Live Draft Helper is still here</strong> with 17Lands CC BY 4.0
              ratings, pick spotlights, Live Draft Overlay, Multi-Build 40-Card Deck Builder, and Pick-by-Pick Replay.
            </p>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-white/10 bg-white/[0.02] flex items-center justify-between gap-3 flex-wrap">
          <span className="text-[10px] font-mono text-neutral-500 uppercase tracking-wider">
            Shown once on v2.3.0 · 17Lands Data (CC BY 4.0)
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
            {onOpenPacks && (
              <button
                onClick={() => {
                  onClose();
                  onOpenPacks();
                }}
                className="px-5 py-2 text-xs font-mono font-bold text-neutral-950 bg-amber-400 hover:bg-amber-300 transition-all cursor-pointer flex items-center gap-1.5 rounded-none uppercase tracking-wider"
              >
                <span>Open Packs Tab</span>
                <ArrowRight className="w-3.5 h-3.5 text-neutral-950" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
