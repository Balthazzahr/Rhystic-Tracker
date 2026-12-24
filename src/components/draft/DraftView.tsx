import React, { useState } from 'react';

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
  { id: 'mismatch', label: 'Mismatch', detail: 'Disagrees with log — forces log fallback for rest of draft' },
  { id: 'unavailable', label: 'Unavailable', detail: 'Memory reader unavailable — log-only path' },
];

const NotBuiltBadge: React.FC<{ stage?: string }> = ({ stage }) => (
  <span className="inline-block rounded-none border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-amber-300 whitespace-nowrap">
    {stage ? `Not built yet · ${stage}` : 'Not built yet'}
  </span>
);

export const DraftView: React.FC<DraftViewProps> = ({ palette, isTestEnv = false }) => {
  const accentColor = palette?.accent || '#4A7FA3';
  const [selectedScenario, setSelectedScenario] = useState<TestScenarioId>('quick');
  const [selectedMemoryMode, setSelectedMemoryMode] = useState<MemoryTestMode>('unavailable');

  const activeScenario = TEST_SCENARIOS.find((s) => s.id === selectedScenario) || TEST_SCENARIOS[0];
  const activeMemoryMode = MEMORY_MODES.find((m) => m.id === selectedMemoryMode) || MEMORY_MODES[2];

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
        {/* 1. Data Source Status Strip */}
        <section className="bg-neutral-950/85 border border-white/10 rounded-none px-4 py-3">
          <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-white/10">
            <h2 className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-300">
              Data Source Status
            </h2>
            <NotBuiltBadge stage="Stage B" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-neutral-500 mb-1">
                Active Source
              </div>
              <div className="flex items-center gap-2 font-mono text-neutral-200">
                <span>Idle</span>
                <span className="border border-white/15 bg-white/[0.04] px-1.5 py-0.5 text-[10px] uppercase text-neutral-400">
                  Log Fallback
                </span>
                <span className="border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] uppercase text-amber-300">
                  Memory Unverified
                </span>
              </div>
            </div>

            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-neutral-500 mb-1">
                Last Updated
              </div>
              <div className="font-mono tabular-nums text-neutral-300">—</div>
            </div>

            <div>
              <div className="text-[10px] font-sans uppercase tracking-wider text-neutral-500 mb-1">
                Fallback Reason &amp; Policy
              </div>
              <div className="text-neutral-400 font-sans leading-relaxed">
                No active draft. Memory is primary on Linux once verified (never prompts for a password while polling); any unknown grpId, set/pack-size mismatch, or disagreement with Player.log falls back to Log for the rest of that draft.
              </div>
            </div>
          </div>
        </section>

        {/* 2. Current Draft Section */}
        <section className="bg-neutral-950/85 border border-white/10 rounded-none px-4 py-3 space-y-3">
          <div className="flex items-center justify-between gap-3 pb-2 border-b border-white/10 flex-wrap">
            <div className="flex items-center gap-4 flex-wrap">
              <h2 className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-300">
                Current Draft
              </h2>
              <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-neutral-400">
                <span>
                  Set: <strong className="text-neutral-200">—</strong>
                </span>
                <span className="text-white/15">|</span>
                <span>
                  Format: <strong className="text-neutral-200">—</strong>
                </span>
                <span className="text-white/15">|</span>
                <span>
                  Pack / Pick: <strong className="text-neutral-200">—</strong>
                </span>
              </div>
            </div>
            <NotBuiltBadge stage="Stage B" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Current Pack */}
            <div className="lg:col-span-8 flex flex-col">
              <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-300">
                  Current Pack
                </span>
                <span className="text-[11px] font-mono tabular-nums text-neutral-500">
                  0 cards
                </span>
              </div>

              <div className="grid grid-cols-12 px-2 py-1.5 border-b border-white/5 text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-400">
                <div className="col-span-5 text-left">Card</div>
                <div className="col-span-2 text-center">Grade / GIH WR</div>
                <div className="col-span-2 text-center">ALSA</div>
                <div className="col-span-2 text-center">IWD</div>
                <div className="col-span-1 text-center">Owned</div>
              </div>

              <div className="py-8 px-4 text-center border-b border-white/5">
                <p className="text-xs font-sans text-neutral-400">
                  No active draft pack detected. Live pack display and click-to-pick testing are{' '}
                  <span className="font-mono text-amber-300">Not built yet</span> (Stage B); 17Lands CC BY 4.0 ratings arrive in Stage C.
                </p>
              </div>
            </div>

            {/* Picked Pool & Suggested Deck Composition */}
            <div className="lg:col-span-4 flex flex-col border-t lg:border-t-0 lg:border-l border-white/10 pt-3 lg:pt-0 lg:pl-4">
              <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-300">
                  Picked Pool
                </span>
                <span className="text-[11px] font-mono tabular-nums text-neutral-500">
                  0 cards
                </span>
              </div>

              {/* Mini composition target placeholder */}
              <div className="py-2.5 border-b border-white/10 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-sans uppercase tracking-wider text-neutral-400">
                    Suggested Deck Composition
                  </span>
                  <NotBuiltBadge stage="Stage C" />
                </div>
                <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-neutral-400">
                  <span className="flex items-center gap-1">
                    <span className="ms ms-creature text-xs text-neutral-300" />
                    Creatures: 0 / —
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="ms ms-instant text-xs text-neutral-300" />
                    Spells: 0 / —
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="ms ms-land text-xs text-neutral-300" />
                    Lands: —
                  </span>
                </div>
              </div>

              <div className="py-6 text-center">
                <p className="text-xs font-sans text-neutral-400">
                  Picked cards and mana curve will appear here (<span className="font-mono text-amber-300">Not built yet</span>).
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Test Panel — STRICTLY Test Environment Only */}
        {isTestEnv && (
          <section className="bg-neutral-950/90 border border-purple-500/35 rounded-none px-4 py-3 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10 flex-wrap">
              <div className="flex items-center gap-2.5">
                <h2 className="text-[11px] font-sans font-semibold uppercase tracking-wider text-purple-200">
                  Draft Test Panel
                </h2>
                <span className="rounded-none border border-purple-400/40 bg-purple-500/15 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-purple-200">
                  Test Environment Only
                </span>
                <NotBuiltBadge stage="Stage B" />
              </div>
              <span className="text-[11px] font-mono text-neutral-400">
                Fake Player.log → Real Tailer &amp; Parser · Never touches real Player.log or rhystic.db
              </span>
            </div>

            {/* Scenario selector + Playback controls */}
            <div className="space-y-2">
              <div className="text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-400">
                1. Scenario &amp; Simulator Controls
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {TEST_SCENARIOS.map((sc) => {
                  const active = sc.id === selectedScenario;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => setSelectedScenario(sc.id)}
                      className={`px-2.5 py-1 rounded-none border text-xs font-mono transition-colors cursor-pointer ${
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
              <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
                <span className="text-xs font-sans text-neutral-400">
                  Selected: <span className="font-mono text-neutral-200">{activeScenario.label}</span> — {activeScenario.summary}
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(['Start', 'Next Pick', 'Auto', 'Pause', 'Reset'] as const).map((label) => (
                    <button
                      key={label}
                      type="button"
                      disabled
                      title={`${label} — Not built yet (Stage B)`}
                      className="px-2.5 py-1 rounded-none border border-white/15 bg-white/[0.03] text-neutral-500 text-xs font-mono uppercase cursor-not-allowed"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Provenance + Memory Test Mode */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-white/10">
              <div className="space-y-1.5">
                <div className="text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-400">
                  2. Pack Source &amp; Line Format Provenance
                </div>
                <div className="text-xs font-mono text-neutral-300">
                  Pack Source: <span className="text-neutral-500">Not built yet (17Lands draft_data or bundled fixture)</span>
                </div>
                <div className="flex items-center gap-2 text-[11px] font-mono pt-0.5 flex-wrap">
                  <span className="border border-teal-500/40 bg-teal-500/10 px-1.5 py-0.5 text-teal-300">
                    fixture-verified: 0
                  </span>
                  <span className="border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.5 text-amber-300">
                    provisional: 0
                  </span>
                  <span className="text-neutral-500 font-sans">
                    (populated per scenario in Stage B)
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-400">
                  3. Memory Test Mode (Fake Memory Provider)
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {MEMORY_MODES.map((m) => {
                    const active = m.id === selectedMemoryMode;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedMemoryMode(m.id)}
                        className={`px-2.5 py-1 rounded-none border text-xs font-mono transition-colors cursor-pointer ${
                          active
                            ? 'border-white/50 bg-white/[0.12] text-white font-semibold'
                            : 'border-white/15 bg-white/[0.02] text-neutral-400 hover:bg-white/[0.06] hover:text-neutral-200'
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
                <div className="text-xs font-sans text-neutral-400">
                  {activeMemoryMode.detail} · Winning source &amp; reason:{' '}
                  <span className="font-mono text-amber-300">Not built yet</span>
                </div>
              </div>
            </div>

            {/* Event Trace */}
            <div className="pt-2 border-t border-white/10 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-400">
                  4. Event Trace (Raw Line Written → Parser Read → Resulting Draft State)
                </span>
                <span className="text-[10px] font-mono tabular-nums text-neutral-500">
                  0 events · 0 errors · 0 ignored
                </span>
              </div>
              <div className="grid grid-cols-12 px-2 py-1 border-b border-white/10 text-[10px] font-sans font-semibold uppercase tracking-wider text-neutral-500">
                <div className="col-span-1">Time</div>
                <div className="col-span-4">Raw Line Written</div>
                <div className="col-span-3">Parser Output</div>
                <div className="col-span-3">Resulting Draft State</div>
                <div className="col-span-1 text-right">Status</div>
              </div>
              <div className="py-4 px-2 text-center text-xs font-sans text-neutral-500">
                No trace events yet — live simulator trace is <span className="font-mono text-amber-300">Not built yet</span> (Stage B).
              </div>
            </div>
          </section>
        )}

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
      </div>
    </div>
  );
};
