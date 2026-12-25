import React, { useState, useEffect, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { ManaPip } from '../ManaPip';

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

const renderManaCost = (manaCost: string | null) => {
  if (!manaCost) return <span className="text-neutral-600 font-mono text-[11px]">—</span>;
  const tokens = manaCost.match(/\{([^}]+)\}/g);
  if (!tokens) return <span className="text-neutral-400 font-mono text-[11px]">{manaCost}</span>;
  return (
    <span className="inline-flex items-center gap-0.5">
      {tokens.map((tok, i) => {
        const sym = tok.slice(1, -1);
        return <ManaPip key={`${sym}-${i}`} symbol={sym} size={13} />;
      })}
    </span>
  );
};

const renderOwnedDiamonds = (count: number) => {
  const clamped = Math.max(0, Math.min(4, count));
  return (
    <span className="font-mono text-[11px] tracking-tight" title={`${clamped} of 4 owned`}>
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

  // Clear pending Pick Two selections whenever the pack/pick changes.
  useEffect(() => {
    setPendingPicks([]);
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
  const pack = draftState?.current_pack || [];
  const picksPerStep = draftState?.picks_per_step || 1;

  const creatureCount = pool.filter((c) =>
    (c.card_type || '').toLowerCase().includes('creature')
  ).length;
  const landCount = pool.filter((c) =>
    (c.card_type || '').toLowerCase().includes('land')
  ).length;
  const spellCount = Math.max(0, pool.length - creatureCount - landCount);

  const trace = simStatus?.trace || [];
  const errorCount = trace.filter((t) => t.status === 'error').length;
  const ignoredCount = trace.filter((t) => t.status === 'ignored').length;

  const activeMemoryModeMeta =
    MEMORY_MODES.find((m) => m.id === selectedMemoryMode) || MEMORY_MODES[2];
  const canClickPack = Boolean(isTestEnv && simStatus?.running && !simStatus.auto_playing && !busy);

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

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Ratings dataset status */}
          <div className="flex items-center gap-2 px-2.5 py-1.5 bg-neutral-950/85 border border-white/10 rounded-none">
            <span className="text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-400">
              Ratings Dataset
            </span>
            <span className="text-xs font-mono tabular-nums text-neutral-300">
              None loaded · Updated: —
            </span>
            <NotBuiltBadge stage="Stage C" />
          </div>

          {/* Refresh Ratings button */}
          <button
            type="button"
            disabled
            title="Refresh 17Lands CC BY 4.0 ratings dataset — Not built yet (Stage C)"
            className="flex items-center gap-2 px-3 py-1.5 rounded-none border border-white/15 bg-white/[0.03] text-neutral-500 text-xs font-sans font-semibold uppercase tracking-wider cursor-not-allowed"
          >
            <span>Refresh Ratings</span>
            <span className="font-mono text-[9px] text-amber-300/80">[Not built yet]</span>
          </button>

          {/* Open Live Overlay button */}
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

      {/* Scrollable Workspace Body */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-1">
        {/* 1. Data Source Status Strip (shows only the active source; "Idle" when idle) */}
        <section className="bg-neutral-950/85 border border-white/10 rounded-none px-4 py-2.5">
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
          <section className="bg-neutral-950/90 border border-purple-500/35 rounded-none px-4 py-2.5 space-y-2">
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

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Current Pack */}
            <div className="lg:col-span-8 flex flex-col">
              <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-300">
                  Current Pack
                </span>
                <span className="text-[11px] font-mono tabular-nums text-neutral-400">
                  {pack.length} {pack.length === 1 ? 'card' : 'cards'}
                </span>
              </div>

              <div className="grid grid-cols-12 px-2 py-1.5 border-b border-white/5 text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-400">
                <div className="col-span-5 text-left">Card</div>
                <div className="col-span-2 text-center">Grade / GIH WR</div>
                <div className="col-span-2 text-center">ALSA</div>
                <div className="col-span-2 text-center">IWD</div>
                <div className="col-span-1 text-center">Owned</div>
              </div>

              {pack.length === 0 ? (
                <div className="py-8 px-4 text-center border-b border-white/5">
                  {draftState?.phase === 'drafting' ? (
                    <p className="text-xs font-sans text-amber-300">
                      Waiting for pack notification (for example, Premier P1P1 without Draft.Notify). Click{' '}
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
                <div className="divide-y divide-white/5 max-h-[360px] overflow-y-auto">
                  {pack.map((card, idx) => {
                    const isSelected = pendingPicks.includes(card.grp_id);
                    return (
                      <div
                        key={`${card.grp_id}-${idx}`}
                        onClick={() => handleCardClick(card.grp_id)}
                        className={`grid grid-cols-12 items-center px-2 py-1.5 text-xs transition-colors ${
                          canClickPack ? 'cursor-pointer hover:bg-white/[0.06]' : ''
                        } ${
                          isSelected
                            ? 'bg-teal-500/15 border-l-2 border-teal-400'
                            : !card.known
                            ? 'bg-rose-500/10'
                            : ''
                        }`}
                      >
                        <div className="col-span-5 flex items-center justify-between gap-2 pr-2 min-w-0">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`truncate font-sans font-medium ${
                                  card.known ? 'text-neutral-100' : 'text-rose-300 font-mono'
                                }`}
                              >
                                {card.name}
                              </span>
                              {!card.known && (
                                <span className="border border-rose-400/40 bg-rose-500/15 px-1 py-0 text-[9px] font-mono uppercase text-rose-300">
                                  Unknown grpId
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-neutral-500 truncate">
                              {card.card_type || `grpId ${card.grp_id}`}
                            </div>
                          </div>
                          <div className="shrink-0">{renderManaCost(card.mana_cost)}</div>
                        </div>
                        <div className="col-span-2 text-center font-mono text-[11px] text-neutral-500">
                          —
                        </div>
                        <div className="col-span-2 text-center font-mono text-[11px] text-neutral-500">
                          —
                        </div>
                        <div className="col-span-2 text-center font-mono text-[11px] text-neutral-500">
                          —
                        </div>
                        <div className="col-span-1 text-center">
                          {card.known ? renderOwnedDiamonds(card.owned_count) : <span className="text-neutral-600">—</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Picked Pool & Suggested Deck Composition */}
            <div className="lg:col-span-4 flex flex-col border-t lg:border-t-0 lg:border-l border-white/10 pt-3 lg:pt-0 lg:pl-4">
              <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-300">
                  Picked Pool
                </span>
                <span className="text-[11px] font-mono tabular-nums text-neutral-400">
                  {pool.length} {pool.length === 1 ? 'card' : 'cards'}
                </span>
              </div>

              {/* Mini composition counts (targets arrive in Stage C) */}
              <div className="py-2.5 border-b border-white/10 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-sans uppercase tracking-wider text-neutral-400">
                    Suggested Deck Composition
                  </span>
                  <NotBuiltBadge stage="Stage C" />
                </div>
                <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-neutral-300">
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
              </div>

              {pool.length === 0 ? (
                <div className="py-6 text-center">
                  <p className="text-xs font-sans text-neutral-400">
                    No cards picked yet.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-white/5 max-h-[290px] overflow-y-auto mt-1">
                  {pool.map((card, idx) => (
                    <div
                      key={`${card.grp_id}-${idx}`}
                      className="flex items-center justify-between gap-2 py-1 text-xs"
                    >
                      <span
                        className={`truncate ${
                          card.known ? 'text-neutral-200 font-sans' : 'text-rose-300 font-mono'
                        }`}
                      >
                        {idx + 1}. {card.name}
                      </span>
                      <span className="shrink-0">{renderManaCost(card.mana_cost)}</span>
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

          <div className="py-6 px-4 text-center">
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
  );
};
