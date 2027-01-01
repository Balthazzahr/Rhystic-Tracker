import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";

export interface PlayerRankStatus {
  season_ordinal: number;
  constructed_tier: string;
  constructed_level: number;
  constructed_step: number;
  constructed_wins: number;
  constructed_losses: number;
  constructed_draws: number;
  constructed_percentile: number;
  constructed_leaderboard_place: number;
  limited_tier: string;
  limited_level: number;
  limited_step: number;
  limited_wins: number;
  limited_losses: number;
  limited_draws: number;
  limited_percentile: number;
  limited_leaderboard_place: number;
  season_start_time?: string;
  season_end_time?: string;
  updated_at: string;
}

export interface PlayerRankSnapshot {
  id: number;
  timestamp: string;
  season_ordinal: number;
  constructed_tier: string;
  constructed_level: number;
  constructed_step: number;
  constructed_wins: number;
  constructed_losses: number;
  constructed_draws: number;
  constructed_percentile: number;
  constructed_leaderboard_place: number;
  limited_tier: string;
  limited_level: number;
  limited_step: number;
  limited_wins: number;
  limited_losses: number;
  limited_draws: number;
  limited_percentile: number;
  limited_leaderboard_place: number;
  season_end_time?: string;
  season_start_time?: string;
}

export function formatRomanLevel(level: number): string {
  switch (level) {
    case 1:
      return "I";
    case 2:
      return "II";
    case 3:
      return "III";
    case 4:
      return "IV";
    default:
      return `${level}`;
  }
}

export function getTierTheme(tier: string): {
  badgeBg: string;
  badgeBorder: string;
  textColor: string;
  pipActive: string;
  pipText: string;
  pipInnerBorder: string;
  glow: string;
} {
  const t = tier.toLowerCase();
  switch (t) {
    case "mythic":
      return {
        badgeBg: "bg-gradient-to-br from-amber-500/20 via-rose-500/20 to-purple-600/30",
        badgeBorder: "border-amber-400/70",
        textColor: "text-amber-300",
        pipActive: "bg-gradient-to-r from-amber-400 via-rose-500 to-purple-600 border-amber-300 border-t-amber-200/90 border-b-purple-950/60 shadow-[0_2px_4px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.7)]",
        pipText: "text-white font-black drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]",
        pipInnerBorder: "border-white/50",
        glow: "shadow-[0_0_12px_rgba(245,158,11,0.25)]",
      };
    case "diamond":
      return {
        badgeBg: "bg-gradient-to-br from-cyan-500/20 to-blue-600/30",
        badgeBorder: "border-cyan-400/70",
        textColor: "text-cyan-300",
        pipActive: "bg-gradient-to-b from-cyan-300 via-cyan-400 to-cyan-600 border-cyan-300 border-t-cyan-100/90 border-b-cyan-950/60 shadow-[0_2px_4px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.8)]",
        pipText: "text-neutral-950 font-black",
        pipInnerBorder: "border-black/20",
        glow: "shadow-[0_0_10px_rgba(6,182,212,0.25)]",
      };
    case "platinum":
      return {
        badgeBg: "bg-gradient-to-br from-teal-500/20 to-emerald-600/30",
        badgeBorder: "border-teal-400/70",
        textColor: "text-teal-300",
        pipActive: "bg-gradient-to-b from-teal-300 via-teal-400 to-teal-600 border-teal-300 border-t-teal-100/90 border-b-teal-950/60 shadow-[0_2px_4px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.8)]",
        pipText: "text-neutral-950 font-black",
        pipInnerBorder: "border-black/20",
        glow: "shadow-[0_0_10px_rgba(20,184,166,0.25)]",
      };
    case "gold":
      return {
        badgeBg: "bg-gradient-to-br from-amber-500/20 to-yellow-600/30",
        badgeBorder: "border-amber-500/70",
        textColor: "text-amber-400",
        pipActive: "bg-gradient-to-b from-amber-300 via-amber-400 to-amber-600 border-yellow-300 border-t-yellow-100/90 border-b-amber-950/60 shadow-[0_2px_4px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.8)]",
        pipText: "text-neutral-950 font-black",
        pipInnerBorder: "border-black/20",
        glow: "shadow-[0_0_10px_rgba(245,158,11,0.25)]",
      };
    case "silver":
      return {
        badgeBg: "bg-gradient-to-br from-slate-400/20 to-zinc-500/30",
        badgeBorder: "border-slate-400/70",
        textColor: "text-slate-200",
        pipActive: "bg-gradient-to-b from-slate-200 via-slate-300 to-slate-400 border-slate-200 border-t-white/90 border-b-slate-600/60 shadow-[0_2px_4px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.9)]",
        pipText: "text-neutral-950 font-black",
        pipInnerBorder: "border-black/25",
        glow: "shadow-[0_0_8px_rgba(203,213,225,0.2)]",
      };
    case "bronze":
    default:
      return {
        badgeBg: "bg-gradient-to-br from-amber-700/20 to-orange-900/30",
        badgeBorder: "border-amber-700/60",
        textColor: "text-amber-500",
        pipActive: "bg-gradient-to-b from-amber-600 via-amber-700 to-amber-800 border-amber-500 border-t-amber-300/60 border-b-black/60 shadow-[0_2px_4px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.4)]",
        pipText: "text-white font-black drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]",
        pipInnerBorder: "border-amber-300/30",
        glow: "shadow-[0_0_8px_rgba(217,119,6,0.2)]",
      };
  }
}

export function getMaxStepsForTier(tier: string, isLimited: boolean): number {
  const t = tier.toLowerCase();
  if (t === "mythic") return 1;
  if (isLimited) {
    if (t === "bronze") return 4;
    return 5;
  }
  return 6;
}

export const TIER_ORDER = ["bronze", "silver", "gold", "platinum", "diamond", "mythic"] as const;

export function getRankClimbScore(
  tier: string,
  level: number,
  step: number,
  isLimited: boolean
): number {
  const t = (tier || "bronze").toLowerCase();
  const tierIdx = Math.max(0, TIER_ORDER.indexOf(t as any));
  if (t === "mythic") {
    return 120 + (step || 0);
  }
  const maxSteps = getMaxStepsForTier(tier, isLimited);
  const divIndex = Math.max(0, Math.min(3, 4 - (level || 4)));
  // Normalize each division to 6 units so background bands and ticks remain perfectly uniform
  const scaledStep = maxSteps === 6 ? Math.max(0, step || 0) : Math.round((Math.max(0, step || 0) / maxSteps) * 6);
  return tierIdx * 24 + divIndex * 6 + scaledStep;
}

export function formatRankLabel(
  tier: string,
  level: number,
  step: number,
  isLimited: boolean = false
): string {
  const t = (tier || "Bronze").charAt(0).toUpperCase() + (tier || "Bronze").slice(1).toLowerCase();
  if (t.toLowerCase() === "mythic") {
    return "Mythic";
  }
  const maxSteps = getMaxStepsForTier(tier, isLimited);
  return `${t} ${formatRomanLevel(level)} (${step} / ${maxSteps} Tier Points)`;
}

let cachedRankStatus: PlayerRankStatus | null = null;
let cachedRankJson = "";
let lastRankFetchAt = 0;
let inFlightRankPromise: Promise<PlayerRankStatus | null> | null = null;

export function usePlayerRank() {
  const [rank, setRank] = useState<PlayerRankStatus | null>(cachedRankStatus);
  const [loading, setLoading] = useState(cachedRankStatus === null);

  const fetchRank = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && cachedRankStatus !== null && now - lastRankFetchAt < 5000) {
      setRank((prev) => (prev === cachedRankStatus ? prev : cachedRankStatus));
      setLoading(false);
      return;
    }

    try {
      if (!inFlightRankPromise) {
        inFlightRankPromise = invoke<PlayerRankStatus | null>("get_player_rank_status").finally(() => {
          inFlightRankPromise = null;
        });
      }
      const res = await inFlightRankPromise;
      lastRankFetchAt = Date.now();
      const nextJson = JSON.stringify(res);
      if (nextJson !== cachedRankJson) {
        cachedRankJson = nextJson;
        cachedRankStatus = res;
      }
      setRank((prev) => (prev === cachedRankStatus ? prev : cachedRankStatus));
    } catch (e) {
      console.error("Failed to fetch player rank status:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRank();
    const interval = setInterval(() => fetchRank(false), 30000);
    const handleSync = () => fetchRank(true);
    window.addEventListener("rhystic-rank-updated", handleSync);
    return () => {
      clearInterval(interval);
      window.removeEventListener("rhystic-rank-updated", handleSync);
    };
  }, [fetchRank]);

  return { rank, loading, refetch: () => fetchRank(true) };
}

export function usePlayerRankHistory(limit = 500) {
  const [history, setHistory] = useState<PlayerRankSnapshot[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchHistory = useCallback(async () => {
    try {
      const res = await invoke<PlayerRankSnapshot[]>("get_player_rank_history", { limit });
      setHistory(res || []);
    } catch (e) {
      console.error("Failed to fetch rank history:", e);
    } finally {
      setLoading(false);
    }
  }, [limit]);

  useEffect(() => {
    fetchHistory();
    const handleSync = () => fetchHistory();
    window.addEventListener("rhystic-rank-updated", handleSync);
    return () => window.removeEventListener("rhystic-rank-updated", handleSync);
  }, [fetchHistory]);

  return { history, loading, refetch: fetchHistory };
}
