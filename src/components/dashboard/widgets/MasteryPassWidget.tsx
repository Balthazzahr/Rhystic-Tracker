import React, { useRef, useEffect, useState, useMemo } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Sparkles, Check, ChevronLeft, ChevronRight, Lock, Crown, User, PawPrint, Layers, Coins, Gem, Ticket, Calculator } from "lucide-react";
import { WidgetProps } from "../types";
import { WidgetShell } from "../WidgetShell";
import { MasteryLevelRewards, useMasteryPass } from "./masteryCommon";
import { SetSymbol } from "../../common/SetSymbol";
import { SetTheme, useSetTheme } from "../../../utils/setThemeEngine";

export interface RewardItem {
  type:
    | "pack"
    | "orb"
    | "mythic"
    | "rare"
    | "uncommon"
    | "common"
    | "style"
    | "avatar"
    | "pet"
    | "sleeve"
    | "title"
    | "draft_token"
    | "gems"
    | "gold"
    | "unknown";
  label: string;
  count?: number;
  description: string;
  reference_id?: string;
  set_code?: string;
}

export interface LevelRewards {
  free: RewardItem[];
  premium: RewardItem[];
}

export function getRewardsForLevel(
  level: number,
  _setCode: string,
  schedule?: MasteryLevelRewards[]
): LevelRewards {
  const entry = schedule?.find((row) => row.level === level);
  return {
    free: (entry?.free ?? []) as RewardItem[],
    premium: (entry?.premium ?? []) as RewardItem[],
  };
}

export function getRewardTheme(item: RewardItem) {
  switch (item.type) {
    case "mythic":
      return {
        bg: "from-orange-600/30 via-red-950/40 to-neutral-950",
        border: "border-orange-500/60 hover:border-orange-400",
        glow: "shadow-[0_0_12px_rgba(249,115,22,0.35)]",
        badgeBg: "bg-orange-500/20 text-orange-300 border-orange-500/50",
        accent: "text-orange-400",
      };
    case "rare":
      return {
        bg: "from-amber-600/30 via-amber-950/40 to-neutral-950",
        border: "border-amber-500/60 hover:border-amber-400",
        glow: "shadow-[0_0_12px_rgba(245,158,11,0.3)]",
        badgeBg: "bg-amber-500/20 text-amber-300 border-amber-500/50",
        accent: "text-amber-400",
      };
    case "uncommon":
      return {
        bg: "from-sky-700/25 via-neutral-900/50 to-neutral-950",
        border: "border-sky-400/50 hover:border-sky-300",
        glow: "shadow-[0_0_10px_rgba(56,189,248,0.2)]",
        badgeBg: "bg-sky-500/20 text-sky-300 border-sky-500/50",
        accent: "text-sky-300",
      };
    case "common":
      return {
        bg: "from-neutral-700/25 via-neutral-900/50 to-neutral-950",
        border: "border-neutral-400/40 hover:border-neutral-300",
        glow: "shadow-none",
        badgeBg: "bg-white/10 text-neutral-300 border-white/20",
        accent: "text-neutral-300",
      };
    case "orb":
      return {
        bg: "from-sky-600/25 via-sky-950/40 to-neutral-950",
        border: "border-sky-500/50 hover:border-sky-400",
        glow: "shadow-[0_0_12px_rgba(56,189,248,0.25)]",
        badgeBg: "bg-sky-500/20 text-sky-300 border-sky-500/50",
        accent: "text-sky-400",
      };
    case "pack":
      return {
        bg: "from-amber-500/20 via-neutral-900/60 to-neutral-950",
        border: "border-amber-500/40 hover:border-amber-300",
        glow: "shadow-[0_0_10px_rgba(245,158,11,0.2)]",
        badgeBg: "bg-amber-500/20 text-amber-300 border-amber-500/40",
        accent: "text-amber-300",
      };
    case "draft_token":
      return {
        bg: "from-emerald-600/30 via-emerald-950/40 to-neutral-950",
        border: "border-emerald-500/60 hover:border-emerald-400",
        glow: "shadow-[0_0_12px_rgba(16,185,129,0.3)]",
        badgeBg: "bg-emerald-500/20 text-emerald-300 border-emerald-500/50",
        accent: "text-emerald-400",
      };
    case "gems":
      return {
        bg: "from-cyan-600/30 via-cyan-950/40 to-neutral-950",
        border: "border-cyan-500/60 hover:border-cyan-400",
        glow: "shadow-[0_0_12px_rgba(6,182,212,0.3)]",
        badgeBg: "bg-cyan-500/20 text-cyan-300 border-cyan-500/50",
        accent: "text-cyan-400",
      };
    case "gold":
      return {
        bg: "from-yellow-600/30 via-yellow-950/40 to-neutral-950",
        border: "border-yellow-500/60 hover:border-yellow-400",
        glow: "shadow-[0_0_12px_rgba(234,179,8,0.3)]",
        badgeBg: "bg-yellow-500/20 text-yellow-300 border-yellow-500/50",
        accent: "text-yellow-400",
      };
    case "avatar":
    case "pet":
    case "sleeve":
    case "title":
      return {
        bg: "from-purple-600/25 via-purple-950/40 to-neutral-950",
        border: "border-purple-500/50 hover:border-purple-400",
        glow: "shadow-[0_0_10px_rgba(168,85,247,0.25)]",
        badgeBg: "bg-purple-500/20 text-purple-300 border-purple-500/40",
        accent: "text-purple-300",
      };
    default:
      return {
        bg: "from-amber-600/20 via-neutral-900/40 to-neutral-950",
        border: "border-white/10 hover:border-amber-400/50",
        glow: "shadow-none",
        badgeBg: "bg-white/10 text-neutral-300 border-white/20",
        accent: "text-amber-300",
      };
  }
}

export const RewardVisual: React.FC<{
  item: RewardItem;
  setCode: string;
  size?: "sm" | "md" | "lg" | "rail";
  setTheme?: SetTheme;
}> = ({ item, setCode, size = "md", setTheme }) => {
  const rail = size === "rail";
  const cardDims = {
    sm: "w-7 h-9",
    md: "w-9 h-12 sm:w-10 sm:h-14 md:w-11 md:h-16",
    lg: "w-12 h-17 sm:w-14 sm:h-20",
    rail: "w-9 h-12",
  }[size];

  const orbDims = {
    sm: "w-6 h-6",
    md: "w-9 h-9 sm:w-10 sm:h-10 md:w-11 md:h-11",
    lg: "w-12 h-12 sm:w-14 sm:h-14",
    rail: "w-11 h-11",
  }[size];

  const frameWrap = rail
    ? "flex items-center justify-center"
    : "relative flex flex-col items-center justify-center";
  const orbWrap = rail
    ? "flex items-center justify-center"
    : "relative flex items-center justify-center";

  switch (item.type) {
    case "mythic":
      return (
        <div className={frameWrap}>
          <div className={`${cardDims} rounded-[3px] bg-gradient-to-b from-orange-500 via-red-950 to-neutral-950 border-2 border-orange-500 shadow-[0_0_14px_rgba(249,115,22,0.6)] flex flex-col items-center justify-center relative overflow-hidden transition-transform duration-150 group-hover:scale-105`}>
            <div className="w-[60%] h-[60%] rounded-full bg-gradient-to-b from-orange-400/40 to-black/80 flex items-center justify-center shadow-inner">
              <i className={`ms ms-planeswalker text-orange-200 ${rail ? "text-lg" : "text-sm sm:text-base"}`} />
            </div>
            {item.count && item.count > 1 && (
              <span className="absolute bottom-0.5 font-mono text-[9px] sm:text-[10px] font-black text-white px-1 rounded-sm bg-black/85 shadow">
                {item.count}
              </span>
            )}
          </div>
        </div>
      );
    case "rare":
    case "uncommon":
    case "common": {
      const tone =
        item.type === "rare"
          ? "from-amber-500 via-amber-950 to-neutral-950 border-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.35)]"
          : item.type === "uncommon"
          ? "from-sky-500 via-sky-950 to-neutral-950 border-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.3)]"
          : "from-neutral-500 via-neutral-900 to-neutral-950 border-neutral-400";
      return (
        <div className={frameWrap}>
          <div className={`${cardDims} rounded-[3px] bg-gradient-to-b ${tone} border-2 flex flex-col items-center justify-center relative overflow-hidden transition-transform duration-150 group-hover:scale-105`}>
            <span className={`font-sans font-black uppercase text-white/90 tracking-wider ${rail ? "text-[10px]" : "text-[8px] sm:text-[9px]"}`}>
              {item.type === "rare" ? "RARE" : item.type === "uncommon" ? "UNC" : "COM"}
            </span>
            {item.count && item.count > 1 && (
              <span className="absolute bottom-0.5 font-mono text-[9px] sm:text-[10px] font-black text-white px-1 rounded-sm bg-black/85 shadow">
                {item.count}
              </span>
            )}
          </div>
        </div>
      );
    }
    case "pack": {
      const packAccent = setTheme?.accent ?? "#5AA9D6";
      const packBright = setTheme?.accentBright ?? "#8CC8EA";
      const packRgb = setTheme?.accentRgb ?? "90, 169, 214";
      return (
        <div className={frameWrap}>
          <div
            className={`${cardDims} rounded-[2px] bg-gradient-to-b from-neutral-800 via-neutral-900 to-black border-2 flex flex-col items-center justify-center transition-transform duration-150 group-hover:scale-105`}
            style={{
              borderColor: `rgba(${packRgb}, 0.65)`,
              boxShadow: `0 0 10px rgba(${packRgb}, 0.25)`,
            }}
          >
            <SetSymbol
              setCode={item.set_code || setCode || "c19"}
              className={rail ? "text-xl" : "text-base sm:text-lg"}
              style={{ color: packBright }}
            />
            <span
              className={`font-sans font-black uppercase mt-1 leading-none tracking-tight ${rail ? "text-[7px]" : "text-[7px] sm:text-[8px]"}`}
              style={{ color: packAccent }}
            >
              PACK
            </span>
          </div>
        </div>
      );
    }
    case "orb":
      return (
        <div className={orbWrap}>
          <div className={`${orbDims} rounded-full bg-gradient-to-b from-sky-400 via-sky-700 to-indigo-950 border-2 border-sky-300 shadow-[0_0_16px_rgba(56,189,248,0.7)] flex items-center justify-center transition-transform duration-150 group-hover:scale-105`}>
            <Sparkles className={`${rail ? "w-1/2 h-1/2" : "w-5 h-5 sm:w-6 sm:h-6"} text-white`} />
          </div>
        </div>
      );
    case "style":
      return (
        <div className={frameWrap}>
          <div className={`${cardDims} rounded-[3px] bg-gradient-to-b from-sky-900/60 via-purple-950/60 to-black border-2 border-cyan-400/60 shadow-[0_0_10px_rgba(6,182,212,0.3)] flex flex-col items-center justify-center relative transition-transform duration-150 group-hover:scale-105`}>
            <Sparkles className={`${rail ? "w-1/2 h-1/2" : "w-5 h-5"} text-cyan-300`} />
            <span className={`font-sans font-bold uppercase text-cyan-300 mt-1 leading-none ${rail ? "text-[7px]" : "text-[7px] sm:text-[8px]"}`}>STYLE</span>
          </div>
        </div>
      );
    case "avatar":
      return (
        <div className={orbWrap}>
          <div className={`${orbDims} rounded-full bg-purple-500/20 border-2 border-purple-400/70 flex items-center justify-center shadow-[0_0_10px_rgba(168,85,247,0.4)]`}>
            <User className={`${rail ? "w-1/2 h-1/2" : "w-5 h-5"} text-purple-200`} />
          </div>
        </div>
      );
    case "pet":
      return (
        <div className={orbWrap}>
          <div className={`${orbDims} rounded-full bg-purple-500/20 border-2 border-purple-400/70 flex items-center justify-center shadow-[0_0_10px_rgba(168,85,247,0.4)]`}>
            <PawPrint className={`${rail ? "w-1/2 h-1/2" : "w-5 h-5"} text-purple-200`} />
          </div>
        </div>
      );
    case "sleeve":
      return (
        <div className={frameWrap}>
          <div className={`${cardDims} rounded-[3px] bg-purple-900/50 border-2 border-purple-400/70 flex items-center justify-center shadow-[0_0_10px_rgba(168,85,247,0.4)]`}>
            <Layers className={`${rail ? "w-1/2 h-1/2" : "w-5 h-5"} text-purple-200`} />
          </div>
        </div>
      );
    case "draft_token":
      return (
        <div className={orbWrap}>
          <div className={`${orbDims} rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center shadow-[0_0_14px_rgba(16,185,129,0.5)]`}>
            <Ticket className={`${rail ? "w-1/2 h-1/2" : "w-5 h-5 sm:w-6 sm:h-6"} text-emerald-300`} />
          </div>
        </div>
      );
    case "gems":
      return (
        <div className={rail ? "h-full w-full flex flex-col items-center justify-center" : "flex flex-col items-center justify-center"}>
          <Gem className={`${rail ? "w-9 h-9" : "w-7 h-7 sm:w-8 sm:h-8"} text-cyan-400`} />
          <span className={`font-mono font-bold text-cyan-300 leading-none mt-1 ${rail ? "text-[8px]" : "text-[9px] sm:text-[10px]"}`}>{item.count}</span>
        </div>
      );
    case "gold":
      return (
        <div className={rail ? "h-full w-full flex flex-col items-center justify-center" : "flex flex-col items-center justify-center"}>
          <Coins className={`${rail ? "w-9 h-9" : "w-7 h-7 sm:w-8 sm:h-8"} text-yellow-400`} />
          <span className={`font-mono font-bold text-yellow-300 leading-none mt-1 ${rail ? "text-[8px]" : "text-[9px] sm:text-[10px]"}`}>{item.count}</span>
        </div>
      );
    default:
      return <div className="w-3 h-3 rounded-full bg-white/20" />;
  }
};

import { MasteryLevelModal } from "./MasteryLevelModal";
import { MasteryCalculatorModal } from "./MasteryCalculatorModal";

export const MasteryPassWidget: React.FC<WidgetProps> = React.memo(({ widget }) => {
  const { pass, loading } = useMasteryPass();
  const railScrollRef = useRef<HTMLDivElement>(null);
  const [selectedModalLevel, setSelectedModalLevel] = useState<number | null>(null);
  const [calculatorOpen, setCalculatorOpen] = useState(false);

  const currentLevel = pass?.current_level ?? 1;
  const currentXp = pass?.current_xp ?? 0;
  const xpPerLevel = pass?.xp_per_level ?? 1000;
  const xpPercent = Math.min(100, Math.round((currentXp / xpPerLevel) * 100));
  const isPremium = pass?.is_premium ?? false;
  const orbs = pass?.orbs ?? 0;
  const passName = pass?.pass_name ?? "Mastery Pass";
  const setCode = pass?.set_code ?? "";
  const setTheme = useSetTheme(setCode);
  const accentRgb = setTheme.accentRgb;
  const claimedLevels = useMemo(() => new Set(pass?.claimed_levels ?? []), [pass?.claimed_levels]);
  const maxTrackLevel = Math.max(pass?.track_max_level ?? pass?.current_level ?? 1, currentLevel);
  const freeMaxLevel = pass?.free_max_level ?? maxTrackLevel;
  const trackMetadataVerified = pass?.track_metadata_verified ?? false;
  const rewardsKnown = pass?.rewards_known ?? false;
  const hasPremiumBonusLevels = Boolean(pass?.premium_bonus_levels && isPremium);
  const expirationLabel = pass?.expiration_time
    ? (() => {
        const d = new Date(pass.expiration_time as string);
        return Number.isNaN(d.getTime())
          ? ""
          : ` · Ends ${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
      })()
    : "";
  const premiumBonusStart = pass?.premium_max_level ?? 0;

  const allLevels = useMemo(() => {
    const arr: number[] = [];
    for (let l = 1; l <= maxTrackLevel; l++) arr.push(l);
    return arr;
  }, [maxTrackLevel]);

  // Mount only the visible rail cards. Rendering all 72-80 levels (each with
  // two reward visuals) is too heavy for WebKitGTK's software renderer.
  const railVirtualizer = useVirtualizer({
    count: allLevels.length,
    getScrollElement: () => railScrollRef.current,
    estimateSize: () => 144,
    horizontal: true,
    overscan: 2,
  });

  const handleScroll = (direction: "left" | "right") => {
    if (railScrollRef.current) {
      const scrollAmount = 400;
      railScrollRef.current.scrollLeft += direction === "left" ? -scrollAmount : scrollAmount;
    }
  };

  useEffect(() => {
    if (railScrollRef.current && allLevels.length > 0) {
      railVirtualizer.scrollToIndex(
        Math.min(allLevels.length - 1, Math.max(0, currentLevel - 1)),
        { align: "center" }
      );
    }
  }, [currentLevel, allLevels.length]);

  return (
    <WidgetShell
      title={passName}
      subtitle={`${isPremium ? "Mastery Pass Unlocked" : "Free Track"} · ${currentLevel} / ${maxTrackLevel}${expirationLabel}`}
      titleIcon={
        setCode ? (
          <SetSymbol
            setCode={setCode}
            className="text-sm"
            style={{ color: setTheme.accentBright }}
          />
        ) : undefined
      }
      isLoading={loading}
      isEmpty={!pass && !loading}
      emptyMessage="No Mastery Pass progress logged yet."
      background={
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          {setTheme.backdropUrl && (
            <img
              src={setTheme.backdropUrl}
              alt=""
              loading="lazy"
              className="absolute inset-0 w-full h-full object-cover opacity-[0.14] scale-105"
            />
          )}
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(90deg, rgba(10,10,12,0.92) 0%, rgba(10,10,12,0.78) 50%, rgba(10,10,12,0.88) 100%)",
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background: `radial-gradient(ellipse 60% 80% at 14% 0%, rgba(${accentRgb}, 0.14), transparent 65%), radial-gradient(ellipse 55% 75% at 88% 100%, rgba(${setTheme.washRgb}, 0.22), transparent 70%)`,
            }}
          />
          {setCode && (
            <div
              className="absolute -right-5 -bottom-8 opacity-[0.05]"
              style={{ color: setTheme.accent, fontSize: "172px", lineHeight: 1 }}
            >
              <SetSymbol setCode={setCode} />
            </div>
          )}
        </div>
      }
      headerActions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCalculatorOpen(true)}
            className="flex items-center gap-1 px-2 py-1 text-[10px] font-mono uppercase tracking-wider border border-white/15 hover:bg-white/10 text-neutral-300 hover:text-white transition-colors cursor-pointer rounded-none"
            title="Open Mastery XP Calculator"
          >
            <Calculator className="w-3 h-3" /> <span className="hidden lg:inline">XP Calc</span>
          </button>
          {/* Spend Orbs Badge */}
          <div
            className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-none border"
            style={{
              backgroundColor: `rgba(${accentRgb}, 0.14)`,
              borderColor: `rgba(${accentRgb}, 0.45)`,
              color: setTheme.accentBright,
            }}
          >
            <Sparkles className="w-3 h-3" style={{ color: setTheme.accentBright }} />
            <span className="text-[10px] font-sans font-bold uppercase tracking-wider tabular-nums">
              {orbs} {orbs === 1 ? "Orb" : "Orbs"}
            </span>
          </div>

          {/* Premium Pass Crown Badge */}
          {isPremium ? (
            <div
              className="flex items-center gap-1 px-2 py-0.5 border text-[10px] font-sans font-bold uppercase tracking-wider"
              style={{
                backgroundColor: `rgba(${accentRgb}, 0.12)`,
                borderColor: `rgba(${accentRgb}, 0.4)`,
                color: setTheme.accentBright,
              }}
            >
              <Crown className="w-3 h-3" style={{ color: setTheme.accentBright }} />
              <span className="hidden sm:inline">Pass Activated</span>
            </div>
          ) : (
            <div className="flex items-center gap-1 px-2 py-0.5 bg-white/5 border border-white/10 text-neutral-400 text-[10px] font-sans">
              <Lock className="w-2.5 h-2.5 text-neutral-400" />
              <span className="hidden sm:inline">Free Track</span>
            </div>
          )}
        </div>
      }
    >
      <div className="flex-1 flex flex-col justify-between gap-1.5 min-h-0 pt-0.5 relative">
        {/* Header Ribbon: Level Crest & XP Bar */}
        <div
          className="shrink-0 flex items-center gap-3 border border-white/10 p-2 relative overflow-hidden"
          style={{
            background: `linear-gradient(90deg, rgba(${accentRgb}, 0.12), rgba(15,15,18,0.65) 55%, rgba(10,10,12,0.75))`,
          }}
        >
          {/* Level Crest / Badge */}
          <div
            onClick={() => setSelectedModalLevel(currentLevel)}
            className="relative shrink-0 flex flex-col items-center justify-center w-12 h-12 rounded-none bg-neutral-950/90 border-2 cursor-pointer transition-colors"
            style={{
              borderColor: setTheme.accent,
              boxShadow: `0 0 14px rgba(${accentRgb}, 0.25)`,
            }}
            title="Click to view current level rewards"
          >
            <span
              className="text-[8px] font-sans font-bold uppercase tracking-widest -mb-0.5 opacity-80"
              style={{ color: setTheme.accentBright }}
            >
              LVL
            </span>
            <span
              className="text-xl font-mono font-black tracking-tight leading-none tabular-nums"
              style={{ color: setTheme.accentBright }}
            >
              {currentLevel}
            </span>
          </div>

          {/* Level Progression & XP Track */}
          <div className="flex-1 min-w-0 flex flex-col justify-center gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-baseline gap-1.5 min-w-0">
                <span className="text-xs font-sans font-bold uppercase tracking-wider text-white truncate">
                  Level {currentLevel}
                </span>
                <span className="text-[11px] font-sans text-neutral-400 truncate">
                  Progress to Level {currentLevel + 1}
                </span>
              </div>
              <div
                className="text-[11px] font-mono tabular-nums font-semibold shrink-0"
                style={{ color: setTheme.accentBright }}
              >
                {currentXp.toLocaleString()} <span className="text-neutral-500 font-normal">/ {xpPerLevel.toLocaleString()} XP</span>
                <span className="text-neutral-400 text-[10px] ml-1.5 font-normal">({xpPercent}%)</span>
              </div>
            </div>

            {/* Set-Themed XP Progress Bar */}
            <div className="w-full h-2 bg-neutral-950/90 border border-white/10 rounded-none overflow-hidden relative">
              <div
                className="h-full transition-[width] duration-500"
                style={{
                  width: `${Math.max(3, xpPercent)}%`,
                  background: `linear-gradient(90deg, rgba(${accentRgb}, 0.65), ${setTheme.accentBright})`,
                }}
              />
            </div>
          </div>

          {/* Scroll Navigation Arrows */}
          <div className="flex items-center gap-1 shrink-0 ml-1">
            <button
              onClick={() => handleScroll("left")}
              className="p-1.5 rounded-none bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white transition-colors border border-white/10"
              title="Scroll Left"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => handleScroll("right")}
              className="p-1.5 rounded-none bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white transition-colors border border-white/10"
              title="Scroll Right"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Dual-Rail Mastery Track Preview with Horizontal Scroll */}
        <div className="flex-1 min-h-0 flex flex-col justify-between bg-black/40 border border-white/10 p-1.5">
          {/* Rails Header Label */}
          <div className="shrink-0 flex items-center justify-between text-[9px] font-sans uppercase font-bold tracking-wider text-neutral-400 pb-1 border-b border-white/5">
            <span className="text-neutral-400">
              All Levels (1 – {maxTrackLevel}{hasPremiumBonusLevels ? `, ${premiumBonusStart}+ bonus` : ""}) — Click any level to inspect
            </span>
            <span
              className="flex items-center gap-1"
              style={{ color: setTheme.accentBright }}
            >
              <Crown className="w-2.5 h-2.5" /> Mastery Reward Track
            </span>
          </div>

          {/* Horizontally Scrollable Track Rail Container (virtualized) */}
          <div
            ref={railScrollRef}
            className="flex-1 min-h-0 overflow-x-auto overflow-y-hidden py-1.5 scrollbar-thin scrollbar-thumb-white/20 scrollbar-track-transparent"
          >
            <div
              style={{
                width: `${railVirtualizer.getTotalSize()}px`,
                height: "100%",
                position: "relative",
              }}
            >
              {railVirtualizer.getVirtualItems().map((virtualRow) => {
                const lvl = allLevels[virtualRow.index];
                const isCurrent = lvl === currentLevel;
                const isClaimed = claimedLevels.has(lvl);
                const isPast = lvl < currentLevel;
                const isAchieved = isClaimed || (isPast && !isCurrent);
                const freeTrackEnded = lvl > freeMaxLevel;
                const rewards = rewardsKnown
                  ? getRewardsForLevel(lvl, setCode, pass?.rewards)
                  : { free: [], premium: [] };

                const primaryFree = rewards.free[0];
                const primaryPrem = rewards.premium[0];
                const hasFreeReward = !freeTrackEnded && rewards.free.length > 0;
                const hasPremiumReward = rewards.premium.length > 0;

                const cardStyle: React.CSSProperties = isCurrent
                  ? {
                      borderColor: setTheme.accent,
                      backgroundColor: `rgba(${accentRgb}, 0.13)`,
                      boxShadow: `0 0 12px rgba(${accentRgb}, 0.28)`,
                    }
                  : isAchieved
                  ? {
                      borderColor: `rgba(${accentRgb}, 0.36)`,
                      background: `linear-gradient(180deg, rgba(${accentRgb}, 0.13), rgba(${accentRgb}, 0.03))`,
                    }
                  : {
                      borderColor: "rgba(255, 255, 255, 0.08)",
                      backgroundColor: "rgba(255, 255, 255, 0.015)",
                    };

                const headerBarStyle: React.CSSProperties = isCurrent
                  ? {
                      backgroundColor: setTheme.accent,
                      color: "#09090b",
                      borderColor: setTheme.accentBright,
                    }
                  : isAchieved
                  ? {
                      backgroundColor: `rgba(${accentRgb}, 0.22)`,
                      color: setTheme.accentBright,
                      borderColor: `rgba(${accentRgb}, 0.28)`,
                    }
                  : {
                      backgroundColor: "rgba(255, 255, 255, 0.025)",
                      color: "#737373",
                      borderColor: "rgba(255, 255, 255, 0.06)",
                    };

                return (
                  <div
                    key={lvl}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: `${virtualRow.size}px`,
                      height: "100%",
                      transform: `translateX(${virtualRow.start}px)`,
                    }}
                    className="pr-2"
                  >
                    <div
                      id={`mastery-level-${lvl}`}
                      onClick={() => setSelectedModalLevel(lvl)}
                      role="button"
                      tabIndex={0}
                      className="h-full w-full flex flex-col rounded-none border relative cursor-pointer select-none transition-colors"
                      style={cardStyle}
                    >
                  {/* Level Header Bar */}
                  <div
                    className={`h-6 px-1 flex items-center justify-center shrink-0 border-b ${
                      isCurrent ? "font-black" : "font-bold"
                    }`}
                    style={headerBarStyle}
                  >
                    <span className="text-[10px] font-mono tabular-nums tracking-tight">
                      {isCurrent ? `★ Level ${lvl}` : `Level ${lvl}`}
                    </span>
                  </div>

                  {/* Free Track Rail (Top Box) */}
                  <div
                    className="flex-1 min-h-0 flex flex-col items-center justify-center p-1.5 relative transition-colors"
                    style={
                      hasFreeReward && isCurrent
                        ? { backgroundColor: `rgba(${accentRgb}, 0.08)` }
                        : undefined
                    }
                  >
                    {!hasFreeReward ? (
                      <div className="w-full h-full" />
                    ) : isAchieved ? (
                      <div className="relative flex items-center justify-center w-full h-full">
                        <div className="pointer-events-none opacity-85 h-full flex items-center justify-center">
                          <RewardVisual item={primaryFree} setCode={setCode} size="rail" setTheme={setTheme} />
                        </div>
                        <Check
                          className="absolute w-5 h-5 sm:w-6 sm:h-6 stroke-[3] drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]"
                          style={{ color: setTheme.accentBright }}
                        />
                      </div>
                    ) : isCurrent ? (
                      <RewardVisual item={primaryFree} setCode={setCode} size="rail" setTheme={setTheme} />
                    ) : (
                      <div className="pointer-events-none grayscale opacity-55 h-full flex items-center justify-center">
                        <RewardVisual item={primaryFree} setCode={setCode} size="rail" setTheme={setTheme} />
                      </div>
                    )}
                  </div>

                  {/* Premium Track Rail (Bottom Box) */}
                  <div
                    className="flex-1 min-h-0 flex flex-col items-center justify-center p-1.5 border-t relative transition-colors"
                    style={
                      isPremium && isAchieved
                        ? {
                            borderColor: `rgba(${accentRgb}, 0.28)`,
                            backgroundColor: `rgba(${accentRgb}, 0.06)`,
                          }
                        : isPremium && isCurrent
                        ? {
                            borderColor: `rgba(${accentRgb}, 0.45)`,
                            backgroundColor: `rgba(${accentRgb}, 0.10)`,
                          }
                        : {
                            borderColor: "rgba(255, 255, 255, 0.06)",
                            backgroundColor: "rgba(0, 0, 0, 0.32)",
                          }
                    }
                  >
                    {!hasPremiumReward ? (
                      <div className="w-full h-full" />
                    ) : isPremium && isAchieved ? (
                      <div className="relative flex items-center justify-center w-full h-full">
                        <div className="pointer-events-none opacity-85 h-full flex items-center justify-center">
                          <RewardVisual item={primaryPrem} setCode={setCode} size="rail" setTheme={setTheme} />
                        </div>
                        <Check
                          className="absolute w-5 h-5 sm:w-6 sm:h-6 stroke-[3] drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]"
                          style={{ color: setTheme.accentBright }}
                        />
                      </div>
                    ) : isPremium && isCurrent ? (
                      <div className="h-full w-full flex items-center justify-center">
                        {rewards.premium.length > 1 ? (
                          <div className="flex items-center gap-1 justify-center h-full">
                            {rewards.premium.slice(0, 3).map((item, idx) => (
                              <RewardVisual key={idx} item={item} setCode={setCode} size="rail" setTheme={setTheme} />
                            ))}
                          </div>
                        ) : (
                          <RewardVisual item={primaryPrem} setCode={setCode} size="rail" setTheme={setTheme} />
                        )}
                      </div>
                    ) : isPremium ? (
                      <div className="pointer-events-none grayscale opacity-55 h-full w-full flex items-center justify-center">
                        {rewards.premium.length > 1 ? (
                          <div className="flex items-center gap-1 justify-center h-full">
                            {rewards.premium.slice(0, 3).map((item, idx) => (
                              <RewardVisual key={idx} item={item} setCode={setCode} size="rail" setTheme={setTheme} />
                            ))}
                          </div>
                        ) : (
                          <RewardVisual item={primaryPrem} setCode={setCode} size="rail" setTheme={setTheme} />
                        )}
                      </div>
                    ) : (
                      <div className="relative flex items-center justify-center w-full h-full">
                        <div className="pointer-events-none grayscale opacity-45 h-full flex items-center justify-center">
                          {rewards.premium.length > 1 ? (
                            <div className="flex items-center gap-1 justify-center h-full">
                              {rewards.premium.slice(0, 3).map((item, idx) => (
                                <RewardVisual key={idx} item={item} setCode={setCode} size="rail" setTheme={setTheme} />
                              ))}
                            </div>
                          ) : (
                            <RewardVisual item={primaryPrem} setCode={setCode} size="rail" setTheme={setTheme} />
                          )}
                        </div>
                        <div className="absolute inset-0 flex items-center justify-center">
                          <Lock className="w-4 h-4 text-neutral-200 drop-shadow-[0_1px_3px_rgba(0,0,0,0.98)]" />
                        </div>
                      </div>
                    )}
                    </div>
                  </div>
                </div>
              );
            })}
            </div>
          </div>

          {/* Footer Legend */}
          <div className="shrink-0 flex items-center justify-between text-[9px] font-sans text-neutral-400 pt-1">
            <span className="truncate">
              {!rewardsKnown
                ? `${trackMetadataVerified ? "Track length verified" : "Track length estimated"} · Accurate reward details are not bundled for this set yet. Click any level for progress.`
                : "Earn XP through Daily & Weekly wins and Quests. Click any level to inspect rewards & progress."}
            </span>
            <div className="flex items-center gap-3 shrink-0">
              <span className="flex items-center gap-1" style={{ color: setTheme.accentBright }}>
                <span className="w-1.5 h-1.5" style={{ backgroundColor: setTheme.accent }} /> Achieved
              </span>
              <span className="flex items-center gap-1 text-neutral-500">
                <span className="w-1.5 h-1.5 bg-neutral-600" /> Upcoming
              </span>
            </div>
          </div>
        </div>

        {/* Modal Popup for Level Details */}
        <MasteryLevelModal
          level={selectedModalLevel}
          pass={pass}
          onClose={() => setSelectedModalLevel(null)}
          onSelectLevel={(newLevel) => setSelectedModalLevel(newLevel)}
        />
        <MasteryCalculatorModal
          isOpen={calculatorOpen}
          onClose={() => setCalculatorOpen(false)}
        />
      </div>
    </WidgetShell>
  );
});
