import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { ManaPip } from '../ManaPip';
import { CardImage } from '../CardImage';
import { RenderManaCost } from '../../utils/manaUtils';

interface DraftViewProps {
  palette?: {
    accent?: string;
    border?: string;
    text?: string;
    subtext?: string;
    surface?: string;
  } | null;
  isTestEnv?: boolean;
}

type TestScenarioId =
  | 'quick'
  | 'premier-missing-p1p1'
  | 'pick-two'
  | 'mid-draft-launch'
  | 'duplicate-lines'
  | 'unknown-grpid';

type MemoryTestMode = 'match' | 'mismatch' | 'unavailable';

interface DraftCardInfo {
  grp_id: number;
  name: string;
  mana_cost: string | null;
  cmc: number;
  card_type: string | null;
  colors: string;
  set_code: string | null;
  rarity: number;
  owned_count: number;
  known: boolean;
}

interface DraftTraceEntry {
  id: number;
  timestamp: string;
  raw_line: string;
  format_tag: string;
  parser_summary: string;
  resulting_state: string;
  status: string;
  error_detail: string | null;
}

interface DraftStateView {
  phase: 'idle' | 'drafting' | 'completed';
  draft_id: string | null;
  event_name: string | null;
  set_code: string | null;
  format: string;
  pack_number: number;
  pick_number: number;
  picks_per_step: number;
  current_pack: DraftCardInfo[];
  picked_pool: DraftCardInfo[];
  active_source: string; // "Idle" | "Memory" | "Log"
  memory_verified: boolean;
  last_updated: string | null;
  fallback_reason: string | null;
  memory_locked_to_log: boolean;
  winning_source_reason: string | null;
}

interface DraftSimStatus {
  running: boolean;
  auto_playing: boolean;
  scenario: TestScenarioId | null;
  memory_mode: MemoryTestMode;
  pack_source: string;
  fake_log_path: string | null;
  fixture_verified_count: number;
  provisional_count: number;
  trace: DraftTraceEntry[];
  state: DraftStateView;
}

type ColorGroupKey = 'W' | 'U' | 'B' | 'R' | 'G' | 'M' | 'C' | 'L' | 'X';

const COLOR_GROUP_META: { key: ColorGroupKey; label: string }[] = [
  { key: 'W', label: 'White' },
  { key: 'U', label: 'Blue' },
  { key: 'B', label: 'Black' },
  { key: 'R', label: 'Red' },
  { key: 'G', label: 'Green' },
  { key: 'M', label: 'Multicolor' },
  { key: 'C', label: 'Colorless' },
  { key: 'L', label: 'Lands' },
  { key: 'X', label: 'Unknown' },
];

const TEST_SCENARIOS: { id: TestScenarioId; label: string; summary: string }[] = [
  { id: 'quick', label: 'Quick Draft', summary: 'Bot draft pack & pick flow' },
  { id: 'premier-missing-p1p1', label: 'Premier (Missing P1P1)', summary: 'EventJoin without P1P1 Draft.Notify' },
  { id: 'pick-two', label: 'Pick Two', summary: 'Two picks per step, pack shrinks by 2' },
  { id: 'mid-draft-launch', label: 'Mid-Draft Launch', summary: 'Pre-written P1P1–P2P3 before app attach' },
  { id: 'duplicate-lines', label: 'Duplicate Lines', summary: 'Repeated pack/pick log lines (idempotency)' },
  { id: 'unknown-grpid', label: 'Unknown grpId', summary: 'Uncached grpId mixed with real cards' },
];

const MEMORY_MODES: { id: MemoryTestMode; label: string; detail: string }[] = [
  { id: 'match', label: 'Match', detail: 'Fake memory agrees with fake log' },
  { id: 'mismatch', label: 'Mismatch', detail: 'Disagrees with log — locks to log for rest of draft' },
  { id: 'unavailable', label: 'Unavailable', detail: 'Memory unavailable — log-only path' },
];

const NotBuiltBadge: React.FC<{ stage?: string }> = ({ stage }) => (
  <span className="inline-block rounded-none border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-amber-300 whitespace-nowrap">
    {stage ? `Not built yet · ${stage}` : 'Not built yet'}
  </span>
);

const renderOwnedDiamonds = (count: number) => {
  const clamped = Math.max(0, Math.min(4, count));
  return (
    <span className="font-mono text-[11px] tracking-tight whitespace-nowrap" title={`${clamped} of 4 owned`}>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={i < clamped ? 'text-sky-400' : 'text-neutral-700'}>
          {i < clamped ? '◆' : '◇'}
        </span>
      ))}
    </span>
  );
};

const formatTimestamp = (iso: string | null) => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString();
  } catch {
    return iso;
  }
};

const shortCardType = (cardType: string | null) => {
  if (!cardType) return '';
  const main = cardType.split(/[—–-]/)[0]?.trim() || cardType;
  return main.replace(/^Legendary\s+/i, 'Leg. ');
};

const cardTypeIconClass = (cardType: string | null): string => {
  const t = (cardType || '').toLowerCase();
  if (t.includes('creature')) return 'ms-creature';
  if (t.includes('planeswalker')) return 'ms-planeswalker';
  if (t.includes('instant')) return 'ms-instant';
  if (t.includes('sorcery')) return 'ms-sorcery';
  if (t.includes('enchantment')) return 'ms-enchantment';
  if (t.includes('artifact')) return 'ms-artifact';
  if (t.includes('battle')) return 'ms-battle';
  if (t.includes('land')) return 'ms-land';
  return 'ms-multiple';
};

// Authentic DESIGN_SYSTEM.md §5 rarity tier colors (MTGA rarity: 2=Common, 3=Uncommon, 4=Rare, 5=Mythic)
const rarityColor = (rarity: number): string => {
  switch (rarity) {
    case 5:
      return '#F97316'; // Mythic Orange
    case 4:
      return '#FBBF24'; // Rare Gold
    case 3:
      return '#38BDF8'; // Uncommon Sky
    default:
      return '#94A3B8'; // Common Slate
  }
};

const rarityShort = (rarity: number): string => {
  switch (rarity) {
    case 5:
      return 'M';
    case 4:
      return 'R';
    case 3:
      return 'U';
    case 2:
      return 'C';
    default:
      return '—';
  }
};

// Sort priority for Current Pack (before Stage C ratings sort):
// Mythic (0) -> Rare incl. Rare Lands (1) -> Uncommon non-land (2) -> Common non-land (3)
// -> Non-rare Lands (4) -> Unknown grpIds (5)
const packRaritySortBucket = (card: DraftCardInfo): number => {
  if (!card.known) return 5;
  const isLand = (card.card_type || '').toLowerCase().includes('land');
  if (card.rarity >= 5) return 0; // Mythic (incl. Mythic land)
  if (card.rarity === 4) return 1; // Rare (incl. Rare land)
  if (isLand) return 4;            // Common / Uncommon / Basic lands at the bottom
  if (card.rarity === 3) return 2; // Uncommon
  return 3;                        // Common
};

const classifyColorGroup = (card: DraftCardInfo): ColorGroupKey => {
  if (!card.known) return 'X';
  if ((card.card_type || '').toLowerCase().includes('land')) return 'L';
  const source = (card.colors || '').toUpperCase();
  const found = new Set<string>();
  for (const c of ['W', 'U', 'B', 'R', 'G']) {
    if (source.includes(c)) found.add(c);
  }
  if (found.size === 0 && card.mana_cost) {
    const mc = card.mana_cost.toUpperCase();
    for (const c of ['W', 'U', 'B', 'R', 'G']) {
      if (mc.includes(`{${c}}`) || mc.includes(`O${c}`)) found.add(c);
    }
  }
  if (found.size === 0) return 'C';
  if (found.size > 1) return 'M';
  return Array.from(found)[0] as ColorGroupKey;
};

const renderGroupIcon = (key: ColorGroupKey) => {
  if (key === 'W' || key === 'U' || key === 'B' || key === 'R' || key === 'G' || key === 'C') {
    return <ManaPip symbol={key} size={13} />;
  }
  if (key === 'M') {
    return <span className="ms ms-multicolor text-xs text-amber-300" />;
  }
  if (key === 'L') {
    return <span className="ms ms-land text-xs text-neutral-300" />;
  }
  return <span className="font-mono text-[11px] text-rose-300">?</span>;
};

export const DraftView: React.FC<DraftViewProps> = ({ palette, isTestEnv = false }) => {
  const accentColor = palette?.accent || '#4A7FA3';
  const [selectedScenario, setSelectedScenario] = useState<TestScenarioId>('quick');
  const [selectedMemoryMode, setSelectedMemoryMode] = useState<MemoryTestMode>('unavailable');
  const [traceExpanded, setTraceExpanded] = useState<boolean>(false);

  const [draftState, setDraftState] = useState<DraftStateView | null>(null);
  const [simStatus, setSimStatus] = useState<DraftSimStatus | null>(null);
  const [pendingPicks, setPendingPicks] = useState<number[]>([]);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hoveredCard, setHoveredCard] = useState<{
    card: DraftCardInfo;
    x: number;
    y: number;
  } | null>(null);

  const refresh = useCallback(async () => {
    try {
      if (isTestEnv) {
        const status = await invoke<DraftSimStatus>('get_draft_sim_status');
        setSimStatus(status);
        setDraftState(status.state);
        if (status.scenario) {
          setSelectedScenario(status.scenario);
        }
        setSelectedMemoryMode(status.memory_mode);
      } else {
        const state = await invoke<DraftStateView>('get_draft_state');
        setDraftState(state);
      }
    } catch (err) {
      setErrorMsg(String(err));
    }
  }, [isTestEnv]);

  useEffect(() => {
    refresh();
    const unlistenPromise = listen('draft-state-updated', () => {
      refresh();
    });
    return () => {
      unlistenPromise.then((fn) => fn());
    };
  }, [refresh]);

  useEffect(() => {
    setPendingPicks([]);
    setHoveredCard(null);
  }, [draftState?.pack_number, draftState?.pick_number, draftState?.phase]);

  const handleStart = async () => {
    setBusy(true);
    setErrorMsg(null);
    setPendingPicks([]);
    try {
      const status = await invoke<DraftSimStatus>('draft_sim_start', {
        scenario: selectedScenario,
        memoryMode: selectedMemoryMode,
      });
      setSimStatus(status);
      setDraftState(status.state);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePick = async (grpIds: number[]) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const status = await invoke<DraftSimStatus>('draft_sim_pick', { grpIds });
      setSimStatus(status);
      setDraftState(status.state);
      setPendingPicks([]);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCardClick = (grpId: number) => {
    if (!isTestEnv || !simStatus?.running || simStatus.auto_playing || busy) return;
    const needed = Math.min(
      draftState?.picks_per_step || 1,
      draftState?.current_pack.length || 1
    );
    if (needed <= 1) {
      handlePick([grpId]);
      return;
    }
    if (pendingPicks.includes(grpId)) {
      setPendingPicks(pendingPicks.filter((id) => id !== grpId));
      return;
    }
    const next = [...pendingPicks, grpId];
    if (next.length >= needed) {
      handlePick(next);
    } else {
      setPendingPicks(next);
    }
  };

  const handleSetAuto = async (enabled: boolean) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const status = await invoke<DraftSimStatus>('draft_sim_set_auto', {
        enabled,
        delayMs: 850,
      });
      setSimStatus(status);
      setDraftState(status.state);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleMemoryModeChange = async (mode: MemoryTestMode) => {
    setSelectedMemoryMode(mode);
    if (!isTestEnv) return;
    try {
      const status = await invoke<DraftSimStatus>('draft_sim_set_memory_mode', {
        memoryMode: mode,
      });
      setSimStatus(status);
      setDraftState(status.state);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleReset = async () => {
    setBusy(true);
    setErrorMsg(null);
    setPendingPicks([]);
    setHoveredCard(null);
    try {
      const status = await invoke<DraftSimStatus>('draft_sim_reset');
      setSimStatus(status);
      setDraftState(status.state);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const activeSource = draftState?.active_source || 'Idle';
  const isIdle = activeSource === 'Idle';
  const pool = draftState?.picked_pool || [];
  const rawPack = draftState?.current_pack || [];
  const pack = useMemo(() => {
    return [...rawPack].sort(
      (a, b) =>
        packRaritySortBucket(a) - packRaritySortBucket(b) ||
        b.rarity - a.rarity ||
        a.cmc - b.cmc ||
        a.name.localeCompare(b.name)
    );
  }, [rawPack]);
  const picksPerStep = draftState?.picks_per_step || 1;

  const creatureCount = pool.filter((c) =>
    (c.card_type || '').toLowerCase().includes('creature')
  ).length;
  const landCount = pool.filter((c) =>
    (c.card_type || '').toLowerCase().includes('land')
  ).length;
  const spellCount = Math.max(0, pool.length - creatureCount - landCount);

  // Group picked pool by colour, sorted by mana value (cmc) ascending then name,
  // collapsing duplicate copies cleanly with an xN count.
  const groupedPool = useMemo(() => {
    const buckets = new Map<ColorGroupKey, Map<number, { card: DraftCardInfo; qty: number }>>();
    for (const card of pool) {
      const key = classifyColorGroup(card);
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = new Map();
        buckets.set(key, bucket);
      }
      const existing = bucket.get(card.grp_id);
      if (existing) {
        existing.qty += 1;
      } else {
        bucket.set(card.grp_id, { card, qty: 1 });
      }
    }
    return COLOR_GROUP_META.filter((m) => buckets.has(m.key)).map((m) => {
      const items = Array.from(buckets.get(m.key)!.values()).sort(
        (a, b) => a.card.cmc - b.card.cmc || a.card.name.localeCompare(b.card.name)
      );
      const total = items.reduce((sum, it) => sum + it.qty, 0);
      return { ...m, items, total };
    });
  }, [pool]);

  const trace = simStatus?.trace || [];
  const errorCount = trace.filter((t) => t.status === 'error').length;
  const ignoredCount = trace.filter((t) => t.status === 'ignored').length;

  const activeMemoryModeMeta =
    MEMORY_MODES.find((m) => m.id === selectedMemoryMode) || MEMORY_MODES[2];
  const canClickPack = Boolean(isTestEnv && simStatus?.running && !simStatus.auto_playing && !busy);

  const showCardPreview = (card: DraftCardInfo, e: React.MouseEvent) => {
    if (!card.known) {
      setHoveredCard(null);
      return;
    }
    setHoveredCard({ card, x: e.clientX, y: e.clientY });
  };

  const moveCardPreview = (card: DraftCardInfo, e: React.MouseEvent) => {
    if (!card.known) return;
    setHoveredCard({ card, x: e.clientX, y: e.clientY });
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col space-y-3 overflow-hidden select-none">
      {/* Page Header & Global Draft Toolbar */}
      <div className="flex items-center justify-between gap-4 pb-2 border-b border-white/10 shrink-0 flex-wrap">
        <div className="flex items-center gap-2.5">
          <span className="ms ms-conspiracy text-2xl" style={{ color: accentColor }} />
          <h1 className="text-[26px] font-display font-bold tracking-[0.12em] uppercase text-white leading-none">
            DRAFT
          </h1>
          <span className="text-xs text-neutral-400 font-sans ml-1">
            Live Companion, Provenance &amp; Replay
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-2 px-2.5 py-1.5 bg-neutral-950/85 border border-white/10 rounded-none">
            <span className="text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-400">
              Ratings Dataset
            </span>
            <span className="text-xs font-mono tabular-nums text-neutral-300">
              None loaded · Updated: —
            </span>
            <NotBuiltBadge stage="Stage C" />
          </div>

          <button
            type="button"
            disabled
            title="Refresh 17Lands CC BY 4.0 ratings dataset — Not built yet (Stage C)"
            className="flex items-center gap-2 px-3 py-1.5 rounded-none border border-white/15 bg-white/[0.03] text-neutral-500 text-xs font-sans font-semibold uppercase tracking-wider cursor-not-allowed"
          >
            <span>Refresh Ratings</span>
            <span className="font-mono text-[9px] text-amber-300/80">[Not built yet]</span>
          </button>

          <button
            type="button"
            disabled
            title="Open separate Draft HUD overlay window — Not built yet (Stage D)"
            className="flex items-center gap-2 px-3 py-1.5 rounded-none border border-white/15 bg-white/[0.03] text-neutral-500 text-xs font-sans font-semibold uppercase tracking-wider cursor-not-allowed"
          >
            <span>Open Live Overlay</span>
            <span className="font-mono text-[9px] text-amber-300/80">[Not built yet]</span>
          </button>
        </div>
      </div>

      {/* Scrollable Workspace Body (fills full header width) */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-1">
        <div className="w-full space-y-3 pb-4">
          {/* 1. Data Source Status Strip (shows only the active source; "Idle" when idle) */}
          <section className="bg-neutral-950/85 border border-white/10 rounded-none px-4 py-2">
            <div className="flex items-center justify-between gap-4 flex-wrap text-xs">
              <div className="flex items-center gap-4 flex-wrap">
                <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-300">
                  Data Source
                </span>
                {isIdle ? (
                  <span className="font-mono text-neutral-200">Idle</span>
                ) : activeSource === 'Memory' ? (
                  <span className="font-mono text-amber-300">
                    Memory {draftState?.memory_verified ? '' : '(Unverified)'}
                  </span>
                ) : (
                  <span className="font-mono text-teal-300">Log</span>
                )}
                <span className="text-white/15">|</span>
                <span className="font-mono tabular-nums text-neutral-400">
                  Last Updated:{' '}
                  <span className="text-neutral-200">
                    {formatTimestamp(draftState?.last_updated || null)}
                  </span>
                </span>
                <span className="text-white/15">|</span>
                <span className="font-sans text-neutral-400">
                  Fallback:{' '}
                  <span
                    className={
                      draftState?.fallback_reason
                        ? 'font-mono text-amber-300'
                        : 'font-mono text-neutral-300'
                    }
                  >
                    {draftState?.fallback_reason || '—'}
                  </span>
                </span>
              </div>
              {errorMsg && (
                <span className="font-mono text-[11px] text-rose-400">{errorMsg}</span>
              )}
            </div>
          </section>

          {/* 2. Compact Test Controls — STRICTLY Test Environment Only, above Current Draft */}
          {isTestEnv && (
            <section className="bg-neutral-950/90 border border-purple-500/35 rounded-none px-4 py-2 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-purple-200">
                    Test Controls
                  </span>
                  <span className="rounded-none border border-purple-400/40 bg-purple-500/15 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-purple-200">
                    Test Env Only
                  </span>
                  {simStatus?.running && (
                    <span className="rounded-none border border-teal-500/40 bg-teal-500/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-teal-300">
                      {simStatus.auto_playing ? 'Auto Running' : 'Step Mode'}
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-mono text-neutral-400">
                  Fake Player.log → Real Tailer &amp; Parser · Never touches real Player.log or rhystic.db
                </span>
              </div>

              {/* Row 1: Scenarios + Playback buttons */}
              <div className="flex items-center justify-between gap-3 flex-wrap pt-1 border-t border-white/10">
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-500 mr-1">
                    Scenario:
                  </span>
                  {TEST_SCENARIOS.map((sc) => {
                    const active = sc.id === selectedScenario;
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => setSelectedScenario(sc.id)}
                        title={sc.summary}
                        className={`px-2 py-0.5 rounded-none border text-[11px] font-mono transition-colors cursor-pointer ${
                          active
                            ? 'border-white/50 bg-white/[0.12] text-white font-semibold'
                            : 'border-white/15 bg-white/[0.02] text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200'
                        }`}
                      >
                        {sc.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleStart}
                    className="px-2.5 py-0.5 rounded-none border border-teal-500/50 bg-teal-500/15 hover:bg-teal-500/25 text-teal-200 text-[11px] font-mono uppercase cursor-pointer disabled:opacity-40"
                  >
                    Start
                  </button>
                  <button
                    type="button"
                    disabled={busy || !simStatus?.running || simStatus.auto_playing}
                    onClick={() => handlePick([])}
                    className="px-2 py-0.5 rounded-none border border-white/25 bg-white/[0.06] hover:bg-white/[0.12] text-neutral-200 text-[11px] font-mono uppercase cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    Next Pick
                  </button>
                  <button
                    type="button"
                    disabled={busy || !simStatus?.running || simStatus.auto_playing}
                    onClick={() => handleSetAuto(true)}
                    className="px-2 py-0.5 rounded-none border border-white/25 bg-white/[0.06] hover:bg-white/[0.12] text-neutral-200 text-[11px] font-mono uppercase cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    Auto
                  </button>
                  <button
                    type="button"
                    disabled={busy || !simStatus?.auto_playing}
                    onClick={() => handleSetAuto(false)}
                    className="px-2 py-0.5 rounded-none border border-amber-400/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-[11px] font-mono uppercase cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    Pause
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleReset}
                    className="px-2 py-0.5 rounded-none border border-white/20 bg-white/[0.03] hover:bg-white/[0.08] text-neutral-300 text-[11px] font-mono uppercase cursor-pointer disabled:opacity-40"
                  >
                    Reset
                  </button>
                </div>
              </div>

              {/* Row 2: Memory Test Mode + Pack Source & Line Format Provenance */}
              <div className="flex items-center justify-between gap-3 flex-wrap pt-1.5 border-t border-white/5 text-[11px]">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-500 mr-0.5">
                    Fake Memory:
                  </span>
                  {MEMORY_MODES.map((m) => {
                    const active = m.id === selectedMemoryMode;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleMemoryModeChange(m.id)}
                        title={m.detail}
                        className={`px-2 py-0.5 rounded-none border font-mono transition-colors cursor-pointer ${
                          active
                            ? 'border-white/50 bg-white/[0.12] text-white font-semibold'
                            : 'border-white/15 bg-white/[0.02] text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200'
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                  <span className="text-neutral-400 font-sans ml-1">
                    {draftState?.winning_source_reason || activeMemoryModeMeta.detail}
                  </span>
                </div>

                <div className="flex items-center gap-2 font-mono flex-wrap">
                  <span className="text-neutral-400">
                    Pack Source:{' '}
                    <span className="text-neutral-200">
                      {simStatus?.pack_source || 'None'}
                    </span>
                  </span>
                  <span className="border border-teal-500/40 bg-teal-500/10 px-1.5 py-0.5 text-[10px] text-teal-300 tabular-nums">
                    fixture-verified: {simStatus?.fixture_verified_count ?? 0}
                  </span>
                  <span className="border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300 tabular-nums">
                    provisional: {simStatus?.provisional_count ?? 0}
                  </span>
                </div>
              </div>
            </section>
          )}

          {/* 3. Current Draft Section */}
          <section className="bg-neutral-950/85 border border-white/10 rounded-none px-4 py-3 space-y-3">
            <div className="flex items-center justify-between gap-3 pb-2 border-b border-white/10 flex-wrap">
              <div className="flex items-center gap-4 flex-wrap">
                <h2 className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-300">
                  Current Draft
                </h2>
                <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-neutral-400">
                  <span>
                    Set: <strong className="text-neutral-200">{draftState?.set_code || '—'}</strong>
                  </span>
                  <span className="text-white/15">|</span>
                  <span>
                    Format:{' '}
                    <strong className="text-neutral-200">
                      {draftState && draftState.phase !== 'idle' ? draftState.format : '—'}
                    </strong>
                  </span>
                  <span className="text-white/15">|</span>
                  <span>
                    Pack / Pick:{' '}
                    <strong className="text-neutral-200">
                      {draftState && draftState.phase === 'drafting'
                        ? `P${draftState.pack_number}P${draftState.pick_number}${
                            picksPerStep > 1 ? ` (Pick ${picksPerStep})` : ''
                          }`
                        : draftState?.phase === 'completed'
                        ? 'Completed'
                        : '—'}
                    </strong>
                  </span>
                </div>
              </div>

              {canClickPack && pack.length > 0 && (
                <span className="text-[11px] font-mono text-teal-300">
                  {picksPerStep > 1
                    ? `Click ${Math.min(picksPerStep, pack.length)} cards to pick (${pendingPicks.length}/${Math.min(picksPerStep, pack.length)} selected)`
                    : 'Click a card to pick it'}
                </span>
              )}
            </div>

            {/* Responsive split: stacked cleanly up to 2xl (1536px) to prevent any column overlap; balanced 48/52 split on wide/ultrawide */}
            <div className="grid grid-cols-1 2xl:grid-cols-[minmax(600px,48%)_minmax(0,1fr)] gap-5 items-start">
              {/* Current Pack (aligned columns, card type icon on far left, rarity tint) */}
              <div className="min-w-0 overflow-x-auto">
                <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                  <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-300">
                    Current Pack
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-neutral-400">
                    {pack.length} {pack.length === 1 ? 'card' : 'cards'}
                  </span>
                </div>

                {/* Aligned column header */}
                <div className="flex items-center gap-2.5 px-2 py-1.5 border-b border-white/10 text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-400">
                  <div className="w-6 shrink-0 text-center" title="Card Type" aria-label="Card Type" />
                  <div className="w-7 shrink-0 text-center" title="Rarity">
                    Rar
                  </div>
                  <div className="flex-1 min-w-[140px] text-left">Card</div>
                  <div className="w-[74px] shrink-0 text-right">Cost</div>
                  <div className="w-[104px] 2xl:w-[136px] shrink-0 text-left hidden sm:block">
                    Card Type
                  </div>
                  <div className="w-[78px] shrink-0 text-center">Grade / WR</div>
                  <div className="w-[46px] shrink-0 text-center hidden md:block">ALSA</div>
                  <div className="w-[46px] shrink-0 text-center hidden md:block">IWD</div>
                  <div className="w-[62px] shrink-0 text-center">Owned</div>
                </div>

                {pack.length === 0 ? (
                  <div className="py-8 px-4 text-center border-b border-white/5">
                    {draftState?.phase === 'drafting' ? (
                      <p className="text-xs font-sans text-amber-300">
                        Waiting for pack notification (Premier P1P1 has no Draft.Notify in Player.log). Click{' '}
                        <span className="font-mono">Next Pick</span> or switch Fake Memory to{' '}
                        <span className="font-mono">Match</span> to test recovery.
                      </p>
                    ) : draftState?.phase === 'completed' ? (
                      <p className="text-xs font-sans text-teal-300">
                        Draft complete — {pool.length} cards in your picked pool.
                      </p>
                    ) : (
                      <p className="text-xs font-sans text-neutral-400">
                        No active draft pack.{' '}
                        {isTestEnv
                          ? 'Choose a scenario above and click Start to run the fake Player.log simulator.'
                          : 'Enter a draft in MTG Arena to begin tracking.'}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-white/5">
                    {pack.map((card, idx) => {
                      const isSelected = pendingPicks.includes(card.grp_id);
                      const compactType = shortCardType(card.card_type);
                      const rColor = card.known ? rarityColor(card.rarity) : '#FB7185';
                      const rShort = card.known ? rarityShort(card.rarity) : '?';
                      const rFull = !card.known
                        ? 'Unknown'
                        : card.rarity >= 5
                        ? 'Mythic'
                        : card.rarity === 4
                        ? 'Rare'
                        : card.rarity === 3
                        ? 'Uncommon'
                        : 'Common';
                      const rowBg = isSelected
                        ? 'rgba(20, 184, 166, 0.16)'
                        : !card.known
                        ? 'rgba(244, 63, 94, 0.10)'
                        : card.rarity >= 5
                        ? 'rgba(249, 115, 22, 0.08)'
                        : card.rarity === 4
                        ? 'rgba(251, 191, 36, 0.06)'
                        : undefined;
                      const leftAccent = isSelected
                        ? '#2DD4BF'
                        : card.known && card.rarity >= 3
                        ? rColor
                        : 'rgba(148, 163, 184, 0.25)';
                      return (
                        <div
                          key={`${card.grp_id}-${idx}`}
                          onClick={() => handleCardClick(card.grp_id)}
                          onMouseEnter={(e) => showCardPreview(card, e)}
                          onMouseMove={(e) => moveCardPreview(card, e)}
                          onMouseLeave={() => setHoveredCard(null)}
                          style={{
                            backgroundColor: rowBg,
                            borderLeft: `3px solid ${leftAccent}`,
                          }}
                          className={`flex items-center gap-2.5 px-2 py-1 text-xs transition-colors ${
                            canClickPack ? 'cursor-pointer hover:bg-white/[0.07]' : ''
                          }`}
                        >
                          {/* Card type icon on far left, tinted by rarity */}
                          <div
                            className="w-6 shrink-0 flex items-center justify-center"
                            title={`${rFull}${compactType ? ` · ${compactType}` : ''}`}
                          >
                            {card.known ? (
                              <span
                                className={`ms ${cardTypeIconClass(card.card_type)} text-[13px] leading-none`}
                                style={{ color: rColor }}
                              />
                            ) : (
                              <span className="font-mono text-[11px] text-rose-400">?</span>
                            )}
                          </div>

                          {/* Explicit square Rarity badge (M / R / U / C) */}
                          <div className="w-7 shrink-0 flex items-center justify-center">
                            <span
                              title={rFull}
                              className="inline-flex items-center justify-center w-5 h-4 rounded-none border font-mono text-[10px] font-bold leading-none"
                              style={{
                                backgroundColor: `${rColor}22`,
                                borderColor: `${rColor}66`,
                                color: rColor,
                              }}
                            >
                              {rShort}
                            </span>
                          </div>

                          {/* Card name */}
                          <div className="flex-1 min-w-[140px] flex items-center gap-1.5 overflow-hidden">
                            <span
                              className={`truncate font-medium ${
                                card.known ? 'text-neutral-100 font-sans' : 'text-rose-300 font-mono'
                              }`}
                            >
                              {card.name}
                            </span>
                            {!card.known && (
                              <span className="shrink-0 border border-rose-400/40 bg-rose-500/15 px-1 py-0 text-[9px] font-mono uppercase text-rose-300">
                                Unknown grpId
                              </span>
                            )}
                          </div>

                          {/* Aligned Mana Cost column */}
                          <div className="w-[74px] shrink-0 flex items-center justify-end">
                            {card.known && card.mana_cost ? (
                              <RenderManaCost costStr={card.mana_cost} size={13} />
                            ) : (
                              <span className="text-neutral-600 font-mono text-[11px]">—</span>
                            )}
                          </div>

                          {/* Aligned Card Type column */}
                          <div
                            className="w-[104px] 2xl:w-[136px] shrink-0 text-[11px] text-neutral-400 truncate hidden sm:block"
                            title={card.card_type || undefined}
                          >
                            {compactType || '—'}
                          </div>

                          <div className="w-[78px] shrink-0 text-center font-mono text-[11px] text-neutral-500 tabular-nums">
                            —
                          </div>
                          <div className="w-[46px] shrink-0 text-center font-mono text-[11px] text-neutral-500 tabular-nums hidden md:block">
                            —
                          </div>
                          <div className="w-[46px] shrink-0 text-center font-mono text-[11px] text-neutral-500 tabular-nums hidden md:block">
                            —
                          </div>
                          <div className="w-[62px] shrink-0 text-center">
                            {card.known ? (
                              renderOwnedDiamonds(card.owned_count)
                            ) : (
                              <span className="text-neutral-600 font-mono">—</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Picked Pool — grouped by colour in balanced auto-fit columns, sorted by mana value */}
              <div className="min-w-0 flex flex-col border-t 2xl:border-t-0 2xl:border-l border-white/10 pt-3 2xl:pt-0 2xl:pl-5">
                <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                  <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-300">
                    Picked Pool
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-neutral-400">
                    {pool.length} {pool.length === 1 ? 'card' : 'cards'}
                  </span>
                </div>

                {/* Mini composition counts (targets arrive in Stage C) */}
                <div className="py-2 border-b border-white/10 flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-4 text-[11px] font-mono tabular-nums text-neutral-300 flex-wrap">
                    <span className="text-[10px] font-sans uppercase tracking-wider text-neutral-400">
                      Deck Composition
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="ms ms-creature text-xs text-neutral-300" />
                      Creatures: {creatureCount} / —
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="ms ms-instant text-xs text-neutral-300" />
                      Spells: {spellCount} / —
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="ms ms-land text-xs text-neutral-300" />
                      Lands: {landCount} / —
                    </span>
                  </div>
                  <NotBuiltBadge stage="Stage C" />
                </div>

                {groupedPool.length === 0 ? (
                  <div className="py-8 text-center">
                    <p className="text-xs font-sans text-neutral-400">No cards picked yet.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-x-5 gap-y-3.5 pt-2.5 items-start">
                    {groupedPool.map((group) => (
                      <div key={group.key} className="space-y-0.5 min-w-0">
                        <div className="flex items-center justify-between pb-1 border-b border-white/10">
                          <span className="flex items-center gap-1.5 text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-200">
                            {renderGroupIcon(group.key)}
                            <span>{group.label}</span>
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-neutral-400">
                            {group.total}
                          </span>
                        </div>
                        <div className="divide-y divide-white/[0.04]">
                          {group.items.map(({ card, qty }) => (
                            <div
                              key={card.grp_id}
                              onMouseEnter={(e) => showCardPreview(card, e)}
                              onMouseMove={(e) => moveCardPreview(card, e)}
                              onMouseLeave={() => setHoveredCard(null)}
                              className="flex items-center justify-between gap-2 py-1 px-1 text-xs hover:bg-white/[0.04] transition-colors"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                {card.known && (
                                  <span
                                    className={`ms ${cardTypeIconClass(card.card_type)} text-[11px] shrink-0 opacity-75`}
                                    style={{ color: rarityColor(card.rarity) }}
                                  />
                                )}
                                {qty > 1 && (
                                  <span className="font-mono text-[10px] text-teal-300 shrink-0 tabular-nums">
                                    {qty}×
                                  </span>
                                )}
                                <span
                                  className={`truncate ${
                                    card.known
                                      ? 'text-neutral-200 font-sans'
                                      : 'text-rose-300 font-mono'
                                  }`}
                                >
                                  {card.name}
                                </span>
                              </div>
                              <span className="shrink-0 inline-flex items-center">
                                {card.known && card.mana_cost ? (
                                  <RenderManaCost costStr={card.mana_cost} size={12} />
                                ) : (
                                  <span className="font-mono text-[10px] text-neutral-600">—</span>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* 4. Past Drafts & Pick-by-Pick Replay */}
          <section className="bg-neutral-950/85 border border-white/10 rounded-none px-4 py-3 space-y-2">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
              <h2 className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-300">
                Past Drafts &amp; Pick-by-Pick Replay
              </h2>
              <NotBuiltBadge stage="Stage E" />
            </div>

            <div className="grid grid-cols-12 px-2 py-1 border-b border-white/5 text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-400">
              <div className="col-span-3 text-left">Date</div>
              <div className="col-span-2 text-center">Set</div>
              <div className="col-span-2 text-center">Format</div>
              <div className="col-span-2 text-center">Source</div>
              <div className="col-span-1 text-center">Picks</div>
              <div className="col-span-2 text-center">Replay</div>
            </div>

            <div className="py-5 px-4 text-center">
              <p className="text-xs font-sans text-neutral-400">
                Completed drafts and pick-by-pick replay (your pick vs. top-rated 17Lands card) are{' '}
                <span className="font-mono text-amber-300">Not built yet</span> (Stage E).
              </p>
            </div>
          </section>

          {/* 5. Collapsible Event Trace — STRICTLY Test Environment Only, at bottom of page */}
          {isTestEnv && (
            <section className="bg-neutral-950/90 border border-purple-500/35 rounded-none">
              <button
                type="button"
                onClick={() => setTraceExpanded((v) => !v)}
                className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  {traceExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5 text-purple-300" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-purple-300" />
                  )}
                  <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-purple-200">
                    Event Trace
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-neutral-400">
                    ({trace.length} events · {errorCount} errors · {ignoredCount} ignored)
                  </span>
                </div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-neutral-400">
                  {traceExpanded ? 'Collapse' : 'Expand'}
                </span>
              </button>

              {traceExpanded && (
                <div className="px-4 pb-3 border-t border-white/10 space-y-1">
                  <div className="grid grid-cols-12 px-2 py-1.5 border-b border-white/10 text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-500">
                    <div className="col-span-1">Time</div>
                    <div className="col-span-4">Raw Line Written</div>
                    <div className="col-span-3">Parser Output</div>
                    <div className="col-span-3">Resulting Draft State</div>
                    <div className="col-span-1 text-right">Status</div>
                  </div>
                  {trace.length === 0 ? (
                    <div className="py-4 px-2 text-center text-xs font-sans text-neutral-500">
                      No trace events yet — click Start above to stream fake Player.log lines through the real tailer &amp; parser.
                    </div>
                  ) : (
                    <div className="divide-y divide-white/5 max-h-[320px] overflow-y-auto font-mono text-[11px]">
                      {[...trace].reverse().map((entry) => (
                        <div
                          key={entry.id}
                          className="grid grid-cols-12 gap-2 px-2 py-1.5 items-start"
                        >
                          <div className="col-span-1 text-neutral-500 tabular-nums">
                            {entry.timestamp}
                          </div>
                          <div className="col-span-4 min-w-0 space-y-0.5">
                            <div className="text-neutral-300 truncate" title={entry.raw_line}>
                              {entry.raw_line}
                            </div>
                            <span
                              className={`inline-block px-1 py-0 text-[9px] border ${
                                entry.format_tag === 'fixture-verified'
                                  ? 'border-teal-500/40 bg-teal-500/10 text-teal-300'
                                  : entry.format_tag === 'provisional'
                                  ? 'border-amber-400/35 bg-amber-500/10 text-amber-300'
                                  : 'border-white/15 bg-white/[0.04] text-neutral-400'
                              }`}
                            >
                              {entry.format_tag}
                            </span>
                          </div>
                          <div className="col-span-3 text-neutral-200 break-words">
                            {entry.parser_summary}
                            {entry.error_detail && (
                              <div className="text-rose-400 text-[10px]">{entry.error_detail}</div>
                            )}
                          </div>
                          <div className="col-span-3 text-neutral-400 break-words">
                            {entry.resulting_state}
                          </div>
                          <div className="col-span-1 text-right">
                            <span
                              className={`inline-block px-1.5 py-0.5 text-[9px] uppercase border ${
                                entry.status === 'ok'
                                  ? 'border-teal-500/40 bg-teal-500/10 text-teal-300'
                                  : entry.status === 'ignored'
                                  ? 'border-amber-400/35 bg-amber-500/10 text-amber-300'
                                  : 'border-rose-400/40 bg-rose-500/15 text-rose-300'
                              }`}
                            >
                              {entry.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Floating Card Art Hover Preview (portal so never clipped) */}
      {hoveredCard &&
        createPortal(
          (() => {
            const previewW = 236;
            const previewH = 335;
            const nearRight = hoveredCard.x + 18 + previewW > window.innerWidth - 12;
            const left = nearRight
              ? Math.max(12, hoveredCard.x - previewW - 18)
              : hoveredCard.x + 18;
            const top = Math.min(
              Math.max(12, hoveredCard.y - 36),
              Math.max(12, window.innerHeight - previewH - 12)
            );
            return (
              <div
                style={{ left: `${left}px`, top: `${top}px`, width: `${previewW}px` }}
                className="fixed z-[9999] pointer-events-none bg-neutral-950 border border-white/25 p-1.5 rounded-none"
              >
                <CardImage
                  name={hoveredCard.card.name}
                  setCode={hoveredCard.card.set_code || undefined}
                  version="normal"
                  className="w-full h-auto block"
                />
              </div>
            );
          })(),
          document.body
        )}
    </div>
  );
};
