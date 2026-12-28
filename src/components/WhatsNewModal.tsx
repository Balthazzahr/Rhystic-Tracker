import React from "react";
import { X, ExternalLink, Sparkles, ArrowRight } from "lucide-react";
import symbolIcon from "../assets/RhysticTrackerICON.svg";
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

const V21_FEATURES = [
  {
    title: "Packs & Live Capture",
    icon: <i className="ms ms-counter-gold text-amber-400 text-base" />,
    desc: "Dedicated Packs page with Linux memory-driven booster capture, 8-card pack accounting, per-set stacked bars + rarity breakdown, First-pull badges, clickable Top Pulls, and paginated Pack Opening History.",
    badge: "Live Capture",
  },
  {
    title: "Cosmetics Gallery",
    icon: <i className="ms ms-ability-gift text-fuchsia-400 text-base" />,
    desc: "Its own sidebar section with real Arena CardArt style previews (Parallax & Alternate Art filters), owned/unowned catalogs for avatars, pets, sleeves, titles, stickers and emotes, release dates, and equipped highlights.",
    badge: "New Page",
  },
  {
    title: "Collection Completion",
    icon: <i className="ms ms-library text-sky-400 text-base" />,
    desc: "Arena-inspired set gallery with large set-symbol progress rings, 1+ copy vs 4× playset completion, wildcard crafting needs, set-type/status filters, and an interactive missing-card detail modal.",
    badge: "Redesigned",
  },
  {
    title: "Arena Achievements",
    icon: <i className="ms ms-ability-duels-renowned text-emerald-400 text-base" />,
    desc: "Localized Arena achievement categories with collapsible groups, persisted expand/collapse state, completion fills (gold Core, mana colors, set colors), and richer progress/description details.",
    badge: "New Tab",
  },
  {
    title: "Mastery XP Calculator",
    icon: <i className="ms ms-planeswalker text-purple-400 text-base" />,
    desc: "Calculate XP to target levels using daily/weekly win rewards, quests and season expiry; live memory captures periodic reset timestamps, mastery progress, richer rank snapshots and per-section sync diagnostics.",
    badge: "Profile Sync",
  },
  {
    title: "Cleaner Sidebar & Reports",
    icon: <i className="ms ms-ability-prototype text-rose-400 text-base" />,
    desc: "Arena Decks was removed in favour of Tracker Decks, Card Library keeps Cards + Completion, and Cosmetics now lives directly below Packs in the sidebar.",
    badge: "Streamlined",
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
      <div className="relative w-full max-w-2xl bg-neutral-950 border border-white/20 shadow-2xl rounded-none overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header Ribbon */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-300 rounded-none">
              <img src={symbolIcon} alt="Rhystic Tracker" className="w-5 h-5 object-contain" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold uppercase tracking-widest text-amber-400">
                  Version 2.1.0 · Major Release
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 bg-emerald-400/10 text-emerald-300 border border-emerald-400/30 rounded-none uppercase">
                  Stable
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-display font-bold uppercase tracking-wider text-white">
                Packs, Cosmetics & Profile Depth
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
            Welcome to <strong className="text-white">Rhystic Tracker v2.1.0</strong>! This release adds a dedicated{" "}
            <strong className="text-white">Packs</strong> workspace with live booster capture, a full{" "}
            <strong className="text-white">Cosmetics</strong> gallery, redesigned{" "}
            <strong className="text-white">Collection Completion</strong>, localized{" "}
            <strong className="text-white">Arena Achievements</strong>, and deeper read-only Live Library Sync profile data.
          </p>

          {/* Feature Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {V21_FEATURES.map((feat) => (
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
            Shown once on v2.1.0 · 17Lands Data (CC BY 4.0)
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
