import React, { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Calculator, X, Clock, Target, Flame, ListChecks, CalendarDays } from "lucide-react";
import { CountdownTimer } from "./questCommon";

interface CalcLevel {
  level: number;
  xp_required: number;
}
interface MasteryCalc {
  pass_id: string;
  set_code: string;
  pass_name: string;
  is_premium: boolean;
  current_level: number;
  current_xp: number;
  xp_per_level: number;
  track_max_level: number;
  free_max_level: number;
  premium_max_level: number;
  rewards_known: boolean;
  expiration_time: string | null;
  days_remaining: number | null;
  xp_to_next_level: number;
  xp_total_to_max: number;
  levels: CalcLevel[];
  target: {
    level: number;
    xp_required: number;
    quests_needed: number;
    daily_wins_needed: number;
    weekly_wins_needed: number;
    estimated_days: number;
    feasible_before_expiry: boolean | null;
  };
  sources: {
    daily_wins: { completed: number; max: number; remaining: number; xp_per_win: number; xp_total: number; xp_remaining: number; reset_timestamp: string | null };
    weekly_wins: { completed: number; max: number; remaining: number; xp_per_win: number; xp_total: number; xp_remaining: number; reset_timestamp: string | null };
    quests: { active_count: number; xp_available: number; xp_per_quest_estimate: number };
  };
  available: {
    today_xp: number;
    this_week_xp: number;
    before_expiry_xp: number;
    estimated_daily_income: number;
  };
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  palette?: any;
}

const fmt = (n: number) => Math.round(n).toLocaleString();

export const MasteryCalculatorModal: React.FC<Props> = ({ isOpen, onClose, palette }) => {
  const [data, setData] = useState<MasteryCalc | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [targetLevel, setTargetLevel] = useState<number>(1);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    invoke<MasteryCalc | null>("get_mastery_calculator")
      .then((res) => {
        if (cancelled) return;
        setData(res);
        if (res) setTargetLevel(res.target.level);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  const projection = useMemo(() => {
    if (!data) return null;
    const clamped = Math.max(data.current_level, Math.min(data.track_max_level, targetLevel));
    const levelRow = data.levels.find((l) => l.level === clamped);
    const xpRequired = levelRow?.xp_required ?? 0;
    const questXp = Math.max(1, data.sources.quests.xp_per_quest_estimate);
    const dailyXp = Math.max(1, data.sources.daily_wins.xp_per_win);
    const weeklyXp = Math.max(1, data.sources.weekly_wins.xp_per_win);
    const ceil = (a: number, b: number) => (a <= 0 ? 0 : Math.ceil(a / b));
    const income = Math.max(1, data.available.estimated_daily_income);
    const feasible = data.expiration_time
      ? data.days_remaining !== null && data.days_remaining > 0
        ? xpRequired <= data.available.before_expiry_xp
        : xpRequired === 0
      : null;
    return {
      level: clamped,
      xpRequired,
      quests: ceil(xpRequired, questXp),
      dailyWins: ceil(xpRequired, dailyXp),
      weeklyWins: ceil(xpRequired, weeklyXp),
      days: xpRequired === 0 ? 0 : Math.ceil(xpRequired / income),
      feasible,
    };
  }, [data, targetLevel]);

  if (!isOpen) return null;
  const accent = palette?.accent || "#A855F7";

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/80 p-4" onClick={onClose}>
      <div
        className="bg-neutral-950 border border-white/20 shadow-2xl rounded-none w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Calculator className="w-5 h-5 shrink-0" style={{ color: accent }} />
            <div className="min-w-0">
              <h2 className="text-base font-display font-bold uppercase tracking-wider text-white truncate">
                Mastery XP Calculator
              </h2>
              {data && (
                <p className="text-[10px] font-mono text-neutral-500">
                  {data.set_code} · Level {data.current_level} · {data.current_xp}/{data.xp_per_level} XP
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 border border-white/15 hover:bg-white/[0.08] text-neutral-300 hover:text-white cursor-pointer rounded-none"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 py-4 space-y-4">
          {loading ? (
            <div className="py-16 text-center text-xs font-mono uppercase tracking-wider text-neutral-500">
              Calculating Mastery projections...
            </div>
          ) : error ? (
            <div className="py-12 text-center text-xs font-mono text-rose-400">{error}</div>
          ) : !data || !projection ? (
            <div className="py-12 text-center text-xs font-sans text-neutral-400">
              No Mastery Pass progression available yet. Log into Arena and sync your profile.
            </div>
          ) : (
            <>
              {/* Current progress */}
              <div className="border border-white/10 bg-white/[0.02] p-3 space-y-2">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2 text-xs font-sans font-semibold uppercase tracking-wider text-neutral-200">
                    <Target className="w-3.5 h-3.5" style={{ color: accent }} />
                    Current Progress
                  </div>
                  <div className="flex items-center gap-3 text-[10px] font-mono text-neutral-400">
                    <span>
                      Level <span className="text-white font-bold">{data.current_level}</span> / {data.track_max_level}
                    </span>
                    <span>
                      <span className="text-white font-bold">{fmt(data.xp_to_next_level)}</span> XP to next level
                    </span>
                    {data.expiration_time && (
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-amber-400" />
                        {data.days_remaining !== null && data.days_remaining > 0 ? (
                          <>Ends in <CountdownTimer targetIso={data.expiration_time} /></>
                        ) : (
                          "Season ended"
                        )}
                      </span>
                    )}
                  </div>
                </div>
                <div className="h-2 bg-white/[0.06] overflow-hidden">
                  <div
                    className="h-full"
                    style={{
                      width: `${Math.max(2, Math.min(100, Math.round((data.current_xp / Math.max(1, data.xp_per_level)) * 100)))}%`,
                      backgroundColor: accent,
                    }}
                  />
                </div>
              </div>

              {/* Target selector */}
              <div className="border border-white/10 bg-white/[0.02] p-3 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-xs font-sans font-semibold uppercase tracking-wider text-neutral-200">
                    <Flame className="w-3.5 h-3.5" style={{ color: accent }} />
                    Target Level
                  </span>
                  <span className="text-sm font-mono font-bold text-white tabular-nums">
                    Level {projection.level}
                    <span className="text-[10px] text-neutral-500 font-normal ml-2">
                      ({fmt(projection.xpRequired)} XP needed)
                    </span>
                  </span>
                </div>
                <input
                  type="range"
                  min={data.current_level}
                  max={Math.max(data.current_level, data.track_max_level)}
                  value={projection.level}
                  onChange={(e) => setTargetLevel(Number(e.target.value))}
                  className="w-full accent-current cursor-pointer"
                  style={{ accentColor: accent }}
                />
                <div className="flex justify-between text-[10px] font-mono text-neutral-500">
                  <span>Level {data.current_level}</span>
                  <span>Max track: Level {data.track_max_level}</span>
                </div>
              </div>

              {/* Projection */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[
                  { label: "Est. Days", value: `~${projection.days}`, icon: <CalendarDays className="w-3.5 h-3.5" /> },
                  { label: "Quests (500 XP)", value: formatNum(projection.quests), icon: <ListChecks className="w-3.5 h-3.5" /> },
                  { label: "Daily Wins (25 XP)", value: formatNum(projection.dailyWins), icon: <Flame className="w-3.5 h-3.5" /> },
                  { label: "Weekly Wins (250 XP)", value: formatNum(projection.weeklyWins), icon: <Flame className="w-3.5 h-3.5" /> },
                  { label: "Today's Remaining XP", value: formatNum(data.available.today_xp), icon: <Target className="w-3.5 h-3.5" /> },
                  { label: "Projected Before End", value: formatNum(data.available.before_expiry_xp), icon: <Clock className="w-3.5 h-3.5" /> },
                ].map((s) => (
                  <div key={s.label} className="border border-white/10 bg-white/[0.02] px-3 py-2 min-w-0">
                    <div className="flex items-center gap-1.5 text-[10px] font-sans uppercase tracking-wider text-neutral-400">
                      <span style={{ color: accent }}>{s.icon}</span>
                      <span className="truncate">{s.label}</span>
                    </div>
                    <div className="mt-1 text-base font-mono font-bold text-white tabular-nums">{s.value}</div>
                  </div>
                ))}
              </div>

              {projection.feasible !== null && (
                <div
                  className={`border px-3 py-2 text-xs font-sans ${
                    projection.feasible
                      ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                      : "border-amber-500/35 bg-amber-500/10 text-amber-300"
                  }`}
                >
                  {projection.feasible
                    ? `On track: estimated available XP before season end (${fmt(data.available.before_expiry_xp)}) covers Level ${projection.level} (${fmt(projection.xpRequired)} XP needed).`
                    : `Tight: Level ${projection.level} needs ${fmt(projection.xpRequired)} XP, while max daily/weekly/quest XP before season end is estimated at ${fmt(data.available.before_expiry_xp)}.`}
                </div>
              )}

              {/* XP sources */}
              <div className="border border-white/10 bg-white/[0.02] p-3 space-y-2">
                <div className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-300 pb-1 border-b border-white/10">
                  Current XP Sources
                </div>
                <div className="space-y-1.5 text-[11px] font-mono text-neutral-300">
                  <div className="flex justify-between gap-3">
                    <span>Daily wins remaining ({data.sources.daily_wins.completed}/{data.sources.daily_wins.max})</span>
                    <span className="text-neutral-400">
                      +{fmt(data.sources.daily_wins.xp_remaining)} XP
                      {data.sources.daily_wins.reset_timestamp && (
                        <span className="ml-2 text-neutral-500">resets in <CountdownTimer targetIso={data.sources.daily_wins.reset_timestamp} /></span>
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span>Weekly wins remaining ({data.sources.weekly_wins.completed}/{data.sources.weekly_wins.max})</span>
                    <span className="text-neutral-400">
                      +{fmt(data.sources.weekly_wins.xp_remaining)} XP
                      {data.sources.weekly_wins.reset_timestamp && (
                        <span className="ml-2 text-neutral-500">resets in <CountdownTimer targetIso={data.sources.weekly_wins.reset_timestamp} /></span>
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span>Active daily quests ({data.sources.quests.active_count})</span>
                    <span className="text-neutral-400">+{fmt(data.sources.quests.xp_available)} XP</span>
                  </div>
                  <div className="flex justify-between gap-3 pt-1 border-t border-white/[0.06] text-neutral-400">
                    <span>Estimated daily income (max wins + 1 quest + weekly pace)</span>
                    <span>{fmt(data.available.estimated_daily_income)} XP/day</span>
                  </div>
                </div>
              </div>

              <p className="text-[10px] font-sans text-neutral-500 leading-relaxed">
                Estimates use Arena's standard daily win (up to 10 × 25 XP), weekly win (15 × 250 XP), and one 500 XP daily quest per day.
                Actual play time, quest availability, and season purchases can change the result.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

function formatNum(n: number): string {
  return Math.round(n).toLocaleString();
}

export default MasteryCalculatorModal;
