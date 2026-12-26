import React from "react";
import { X, ExternalLink, MessageSquareWarning, ArrowRight } from "lucide-react";
import symbolIcon from "../assets/RhysticTrackerICON.svg";
import { useModalEscape } from "../utils/modalStack";

export const RHYSTIC_GITHUB_ISSUES_URL =
  "https://github.com/Balthazzahr/Rhystic-Tracker/issues";
export const RHYSTIC_GITHUB_PULLS_URL =
  "https://github.com/Balthazzahr/Rhystic-Tracker/pulls";

interface WhatsNewModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenDraft?: () => void;
  onOpenGitHubIssues?: () => void;
  onOpenGitHubPulls?: () => void;
}

const V2_DRAFT_FEATURES = [
  {
    title: "Live Draft Ratings & Grades",
    icon: <i className="ms ms-conspiracy text-amber-400 text-base" />,
    desc: "Real-time GIH win rates, colour-coded A+ to F grades, ALSA wheel signals, IWD, and owned playset diamonds powered by preprocessed 17Lands CC BY 4.0 datasets.",
    badge: "Auto-Synced",
  },
  {
    title: "Smart Pick Spotlights",
    icon: <i className="ms ms-planeswalker text-sky-400 text-base" />,
    desc: "Instant highlights for Best Overall, Best For Your Deck (curve, colours & synergy), early Pivot alerts, and cheeky purple Rare-Draft Greed calls.",
    badge: "Pick Advice",
  },
  {
    title: "Multi-Build 40-Card Deck Builder",
    icon: <i className="ms ms-land text-emerald-400 text-base" />,
    desc: "Automatically ranks up to three feasible 40-card builds with guild/archetype names, pip-balanced lands, and one-click MTGA clipboard export.",
    badge: "Deck Builder",
  },
  {
    title: "Live Overlay & Pick Replay",
    icon: <i className="ms ms-untap text-purple-400 text-base" />,
    desc: "Always-on-top Draft Overlay that auto-opens on real drafts, plus full P1P1–P3P15 pick-by-pick replays linked to your Arena match W–L and trophies.",
    badge: "Overlay + Replay",
  },
];

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({
  isOpen,
  onClose,
  onOpenDraft,
  onOpenGitHubIssues,
  onOpenGitHubPulls,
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
                  Version 2.0.0 — Major Release
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 bg-amber-400/10 text-amber-300 border border-amber-400/30 rounded-none uppercase">
                  Live Beta
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-display font-bold uppercase tracking-wider text-white">
                The Live Draft Helper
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
            Welcome to <strong className="text-white">Rhystic Tracker v2.0.0</strong>! A full{" "}
            <strong className="text-white">Draft Helper</strong> has landed — complete with an always-on-top Live Draft Overlay, automatic multi-set 17Lands ratings, synergy-aware pick spotlights, a multi-build 40-card Deck Builder, and full pick-by-pick Draft Replay.
          </p>

          {/* Feature Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {V2_DRAFT_FEATURES.map((feat) => (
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

          {/* Cheeky Community Call-to-Arms Banner */}
          <div className="p-4 bg-amber-950/25 border border-amber-500/40 flex items-start gap-3.5 rounded-none">
            <div className="p-2 bg-amber-500/10 border border-amber-500/30 text-amber-400 shrink-0 mt-0.5 rounded-none">
              <MessageSquareWarning className="w-4 h-4" />
            </div>
            <div className="space-y-2">
              <div className="text-xs font-mono font-bold uppercase tracking-wider text-amber-300">
                Help Battle-Test Draft Live (Confession From the Dev)
              </div>
              <p className="text-xs text-neutral-200 leading-relaxed font-sans">
                Full transparency: live Arena draft recommendations have had{" "}
                <strong className="text-white">limited real-table testing</strong> so far. I'm not much of a Limited grinder myself — and I am proudly holding out for the next set release because I have{" "}
                <span className="text-amber-200 font-semibold">
                  zero intention of spending my hard-earned gold drafting Star Trek
                </span>
                . Boldly going where no boring draft format has gone before is a job for braver souls than me.
              </p>
              <p className="text-xs text-neutral-300 leading-relaxed font-sans">
                If you're actually firing up Quick, Premier, Traditional, or Pick Two drafts and spot a funky pick recommendation, a missed pack event, or anything you'd love improved,{" "}
                <strong className="text-white">please help build this live with me!</strong> Drop bug reports, ideas, or comments on the{" "}
                <button
                  type="button"
                  onClick={onOpenGitHubIssues}
                  className="text-amber-300 hover:text-amber-200 underline underline-offset-2 font-semibold cursor-pointer"
                >
                  GitHub Issues page
                </button>{" "}
                — and{" "}
                <button
                  type="button"
                  onClick={onOpenGitHubPulls}
                  className="text-amber-300 hover:text-amber-200 underline underline-offset-2 font-semibold cursor-pointer"
                >
                  Pull Requests
                </button>{" "}
                are always wide open.
              </p>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-white/10 bg-white/[0.02] flex items-center justify-between gap-3 flex-wrap">
          <span className="text-[10px] font-mono text-neutral-500 uppercase tracking-wider">
            Shown once on v2.0.0 · 17Lands Data (CC BY 4.0)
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
                Send Draft Feedback
              </button>
            )}
            {onOpenDraft && (
              <button
                onClick={() => {
                  onClose();
                  onOpenDraft();
                }}
                className="px-5 py-2 text-xs font-mono font-bold text-neutral-950 bg-amber-400 hover:bg-amber-300 transition-all cursor-pointer flex items-center gap-1.5 rounded-none uppercase tracking-wider"
              >
                <span>Open Draft Tab</span>
                <ArrowRight className="w-3.5 h-3.5 text-neutral-950" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

