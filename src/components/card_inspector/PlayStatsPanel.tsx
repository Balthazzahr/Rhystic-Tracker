import React, { useMemo } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  formatCardDate,
  semanticDeltaColor,
  semanticWinRateColor,
} from './helpers';

type Rgb = [number, number, number];
const HEAT_STOPS: Array<{ at: number; rgb: Rgb }> = [
  { at: 0, rgb: [224, 224, 226] },   // soft white
  { at: 4, rgb: [232, 220, 178] },   // pale yellow
  { at: 9, rgb: [222, 190, 102] },   // muted yellow
  { at: 14, rgb: [214, 146, 82] },   // muted orange
  { at: 19, rgb: [197, 102, 78] },   // orange-red
  { at: 25, rgb: [178, 74, 62] },    // muted red
];
const HEAT_PURPLE: Rgb = [142, 111, 166];
const heatRgbAt = (count: number): Rgb => {
  const c = Math.max(0, Math.min(25, count));
  for (let i = 0; i < HEAT_STOPS.length - 1; i++) {
    const a = HEAT_STOPS[i];
    const b = HEAT_STOPS[i + 1];
    if (c <= b.at) {
      const t = b.at === a.at ? 0 : (c - a.at) / (b.at - a.at);
      return [
        Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t),
        Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t),
        Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t),
      ];
    }
  }
  return HEAT_STOPS[HEAT_STOPS.length - 1].rgb;
};
const rgbCss = (rgb: Rgb) => `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
const turnBarGradient = (count: number): string | undefined => {
  if (count <= 0) return undefined;
  if (count > 25) {
    return `linear-gradient(to top, ${rgbCss(HEAT_STOPS[0].rgb)} 0%, ${rgbCss([222, 190, 102])} 35%, ${rgbCss([214, 146, 82])} 60%, ${rgbCss([178, 74, 62])} 80%, ${rgbCss(HEAT_PURPLE)} 100%)`;
  }
  return `linear-gradient(to top, ${rgbCss(heatRgbAt(0))} 0%, ${rgbCss(heatRgbAt(count * 0.55))} 55%, ${rgbCss(heatRgbAt(count))} 100%)`;
};

interface PlayStatsPanelProps {
  overlayStats: any;
  inspectorStats?: any;
  cardCmc: number;
  expanded?: boolean;
  onToggleExpanded?: () => void;
}

export const PlayStatsPanel: React.FC<PlayStatsPanelProps> = ({
  overlayStats,
  inspectorStats,
  cardCmc,
  expanded = true,
  onToggleExpanded,
}) => {
  const matchesPlayed: number = overlayStats?.matches_played ?? 0;
  const winRate: number = overlayStats?.win_rate ?? 0;
  const winsWhenPlayed: number = overlayStats?.wins_when_played ?? 0;
  const lossesWhenPlayed: number = overlayStats?.losses_when_played ?? 0;
  const impactful: number = overlayStats?.times_impactful ?? 0;
  const impactfulPct = matchesPlayed > 0 ? Math.round((impactful / matchesPlayed) * 100) : 0;
  const isSmallSample = matchesPlayed > 0 && matchesPlayed < 5;

  const stats = inspectorStats || {};
  const deckOverall = overlayStats?.deck_overall_win_rate || {
    wins: 0,
    losses: 0,
    total: 0,
    win_rate: 0,
  };
  const deckOverallHasData = Number(deckOverall.total) > 0;
  const notCast = stats.not_cast || { games: 0, wins: 0, losses: 0, win_rate: 0 };
  const notCastHasData = Number(notCast.games) > 0;
  const notCastGames = Number(notCast.games) || 0;
  const totalTrackedGames = matchesPlayed + notCastGames;
  const notCastPct = totalTrackedGames > 0 ? Math.round((notCastGames / totalTrackedGames) * 100) : 0;
  const lastResults: any[] = Array.isArray(stats.last_results) ? stats.last_results : [];
  const lastPlayed: string | null = stats.last_played || null;
  const pvd = stats.play_vs_draw || {};
  const goingFirst = pvd.going_first || { games: 0, wins: 0, losses: 0, win_rate: 0 };
  const goingSecond = pvd.going_second || { games: 0, wins: 0, losses: 0, win_rate: 0 };
  const facedAgainst = stats.faced_against || { games: 0, wins: 0, losses: 0, win_rate: 0 };
  const deltaVsDeck =
    matchesPlayed > 0 && deckOverallHasData
      ? winRate - Number(deckOverall.win_rate)
      : null;
  const deltaColor = semanticDeltaColor(deltaVsDeck);
  const castWinColor = semanticWinRateColor(winRate, matchesPlayed);
  const notCastColor = notCastHasData
    ? semanticWinRateColor(notCast.win_rate, Number(notCast.games))
    : 'var(--rt-subtext)';
  const deckWinColor = deckOverallHasData
    ? semanticWinRateColor(deckOverall.win_rate, Number(deckOverall.total))
    : 'var(--rt-subtext)';
  const deltaLabel =
    deltaVsDeck === null
      ? '—'
      : deltaVsDeck === 0
      ? '0%'
      : `${deltaVsDeck > 0 ? '+' : ''}${deltaVsDeck}%`;
  const impactTooltip =
    deltaVsDeck === null
      ? 'Not enough tracked data to calculate card impact.'
      : deltaVsDeck === 0
      ? `When you cast this card in the decks it appears in, your win rate is exactly the same as those decks' overall win rate (${winRate}% vs ${deckOverall.win_rate}%).`
      : deltaVsDeck > 0
      ? `When you cast this card in the decks it appears in, you have a +${deltaVsDeck}% increased chance of winning compared with those decks' overall win rate (${winRate}% vs ${deckOverall.win_rate}%).`
      : `When you cast this card in the decks it appears in, you have a ${deltaVsDeck}% increased chance of losing compared with those decks' overall win rate (${winRate}% vs ${deckOverall.win_rate}%).`;

  const mulligan = overlayStats?.mulligan_stats || {};
  const openerMatches: number = mulligan.opener_matches ?? 0;
  const openerWins: number = mulligan.opener_wins ?? 0;
  const openerWinRate: number = mulligan.opener_win_rate ?? 0;
  const timesMulliganed: number = mulligan.times_mulliganed ?? 0;
  const timesKept: number = mulligan.times_kept ?? 0;
  const keepRate: number = mulligan.keep_rate ?? 0;
  const totalOpeners = timesKept + timesMulliganed;
  const mulliganRate = totalOpeners > 0 ? Math.round((timesMulliganed / totalOpeners) * 100) : 0;
  const keepRateColor =
    keepRate >= 80 ? 'var(--rt-green)' : keepRate >= 50 ? '#FBBF24' : 'var(--rt-red)';
  const openerWrColor =
    openerMatches <= 0
      ? 'var(--rt-subtext)'
      : openerWinRate >= 55
      ? 'var(--rt-green)'
      : openerWinRate >= 45
      ? '#FBBF24'
      : 'var(--rt-red)';
  const mulliganRateColor =
    mulliganRate === 0
      ? 'var(--rt-green)'
      : mulliganRate <= 25
      ? '#FBBF24'
      : 'var(--rt-red)';

  const turnBuckets = useMemo(() => {
    const buckets = [0, 0, 0, 0, 0, 0];
    const dist = overlayStats?.turn_distribution;
    if (Array.isArray(dist)) {
      for (const row of dist) {
        const turn = Number(row?.turn) || 0;
        const count = Number(row?.count) || 0;
        if (turn <= 0) continue;
        const idx = Math.min(5, Math.max(0, turn - 1));
        buckets[idx] += count;
      }
    }
    return buckets;
  }, [overlayStats?.turn_distribution]);
  const maxTurnCount = Math.max(1, ...turnBuckets);
  const hasTurnData = turnBuckets.some((c) => c > 0);
  const onCurveTurn =
    cardCmc > 0 ? Math.min(6, Math.max(1, Math.round(cardCmc))) : null;
  const avgCastTurn = overlayStats?.avg_cast_turn ?? 0;

  const totalDamage: number = overlayStats?.total_damage ?? 0;
  const maxHit: number = overlayStats?.max_hit ?? 0;
  const damagePlayer: number = overlayStats?.damage_to_player ?? 0;
  const damagePerm: number = overlayStats?.damage_to_permanents ?? 0;
  const damageCombat: number = overlayStats?.damage_combat ?? 0;
  const damageSpell: number = overlayStats?.damage_spell ?? 0;
  const maxDamageRow = Math.max(damagePlayer, damagePerm, damageCombat, 1);

  const summaryWr = matchesPlayed > 0 ? `${winRate}%` : '—';
  const isCollapsed = Boolean(onToggleExpanded) && !expanded;
  const noTrackedGames = Boolean(overlayStats) && matchesPlayed === 0;
  const totalTrackedGamesForCast = matchesPlayed + (Number(notCast.games) || 0);
  const castRatePct =
    totalTrackedGamesForCast > 0
      ? Math.min(100, Math.max(0, (matchesPlayed / totalTrackedGamesForCast) * 100))
      : 0;
  const winRatePct = Math.min(100, Math.max(0, Number(winRate) || 0));
  const damageTargetTotal = (Number(damagePlayer) || 0) + (Number(damagePerm) || 0);
  const damagePlayerPct =
    damageTargetTotal > 0 ? (Number(damagePlayer) / damageTargetTotal) * 100 : 0;
  const damagePermPct =
    damageTargetTotal > 0 ? 100 - damagePlayerPct : 0;

  // Opponent win rate when they play this card: invert our faced-against record.
  const facedGames = Number(facedAgainst.games) || 0;
  const opponentWins = Number(facedAgainst.losses) || 0;
  const opponentLosses = Number(facedAgainst.wins) || 0;
  const opponentWinRate =
    facedGames > 0 ? Math.round((opponentWins / facedGames) * 100) : 0;
  const opponentWl = {
    games: facedGames,
    wins: opponentWins,
    losses: opponentLosses,
    win_rate: opponentWinRate,
  };

  const headerStats = [
    {
      label: 'Games Cast',
      value: String(matchesPlayed),
      color: matchesPlayed > 0 ? 'var(--rt-accent)' : 'var(--rt-subtext)',
      title: 'Games with a recorded cast/play event for this card',
    },
    {
      label: 'Win Rate',
      value: matchesPlayed > 0 ? `${winRate}%` : '—',
      color: matchesPlayed > 0 ? castWinColor : 'var(--rt-subtext)',
      title: 'Win rate in tracked games where this card was cast',
    },
    {
      label: 'Damage Dealt',
      value: String(totalDamage),
      color: semanticDeltaColor(totalDamage),
      title: 'Total damage dealt by this card in tracked games',
    },
  ];

  const headerInner = (
    <>
      <div className="flex items-center gap-1.5 min-w-0">
        {onToggleExpanded && (
          <ChevronDown
            className={`w-4 h-4 shrink-0 transition-transform ${
              expanded ? '' : '-rotate-90'
            }`}
            style={{ color: 'var(--rt-subtext)' }}
          />
        )}
        <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[var(--rt-text)] whitespace-nowrap">
          Combat and Play Stats
        </h3>
        {isSmallSample && (
          <span
            className="inline-block w-2 h-2 rounded-full shrink-0 cursor-help"
            style={{ backgroundColor: '#FBBF24' }}
            title="Small sample size, under 5 games."
            aria-label="Small sample size, under 5 games."
          />
        )}
      </div>
      {isCollapsed ? (
        <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] opacity-70 ml-auto whitespace-nowrap">
          {!overlayStats ? 'Loading…' : noTrackedGames ? 'No games recorded' : 'Click to expand'}
        </span>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5 text-[10px] font-mono text-[var(--rt-subtext)] ml-auto max-w-full">
          {headerStats.map((item, idx) => (
            <React.Fragment key={item.label}>
              {idx > 0 && <span>·</span>}
              <span title={item.title} className="whitespace-nowrap">
                <span className="font-bold tabular-nums" style={{ color: item.color }}>
                  {item.value}
                </span>{' '}
                {item.label}
              </span>
            </React.Fragment>
          ))}
        </div>
      )}
    </>
  );

  return (
    <section
      className={`border border-[var(--rt-border)] bg-[var(--rt-surface)] transition-colors ${
        isCollapsed ? 'hover:border-[var(--rt-accent)]' : ''
      }`}
    >
      {onToggleExpanded ? (
        <button
          type="button"
          onClick={onToggleExpanded}
          aria-expanded={expanded}
          className="rt-collapse-header w-full flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2.5 text-left cursor-pointer rounded-none"
        >
          {headerInner}
        </button>
      ) : (
        <div className="w-full flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2.5">
          {headerInner}
        </div>
      )}

      {isCollapsed && overlayStats && matchesPlayed > 0 && (
        <button
          type="button"
          onClick={onToggleExpanded}
          className="w-full text-left border-t border-[var(--rt-border)] p-2.5 cursor-pointer rounded-none bg-transparent"
          aria-label="Expand Combat and Play Stats"
        >
          <div className="grid grid-cols-3 gap-2">
            <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-2 py-2.5 flex flex-col items-center text-center min-w-0 min-h-[86px]">
              <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-none">
                Games Cast
              </p>
              <p className="text-[21px] font-mono font-bold tabular-nums leading-none text-[var(--rt-text)] mt-1.5">
                {matchesPlayed}
              </p>
              <p className="text-[11px] font-mono text-[var(--rt-subtext)] tabular-nums leading-tight mt-1">
                of {totalTrackedGamesForCast} games
              </p>
              <div className="w-full mt-auto pt-2.5">
                <div
                  className="h-[3px] w-full bg-white/[0.08] overflow-hidden"
                  title={`${matchesPlayed} of ${totalTrackedGamesForCast} tracked games cast (${Math.round(castRatePct)}%)`}
                >
                  <div
                    className="h-full"
                    style={{ width: `${castRatePct}%`, backgroundColor: 'var(--rt-accent)' }}
                  />
                </div>
              </div>
            </div>
            <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-2 py-2.5 flex flex-col items-center text-center min-w-0 min-h-[86px]">
              <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-none">
                Win Rate
              </p>
              <p
                className="text-[21px] font-mono font-bold tabular-nums leading-none mt-1.5"
                style={{ color: castWinColor }}
              >
                {matchesPlayed > 0 ? `${winRate}%` : '—'}
              </p>
              <p className="text-[11px] font-mono text-[var(--rt-subtext)] tabular-nums leading-tight mt-1">
                {winsWhenPlayed}W - {lossesWhenPlayed}L
              </p>
              <div className="w-full mt-auto pt-2.5">
                <div
                  className="h-[3px] w-full bg-white/[0.08] overflow-hidden"
                  title={`Win rate when cast ${winRate}%`}
                >
                  <div
                    className="h-full"
                    style={{ width: `${winRatePct}%`, backgroundColor: castWinColor }}
                  />
                </div>
              </div>
            </div>
            <div
              className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-2 py-2.5 flex flex-col items-center text-center min-w-0 min-h-[86px]"
              title={`Damage to face/players ${damagePlayer} · Damage to permanents ${damagePerm} · Combat ${damageCombat} · Spell ${damageSpell}`}
            >
              <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-none">
                Damage Dealt
              </p>
              <p
                className="text-[21px] font-mono font-bold tabular-nums leading-none mt-1.5"
                style={{ color: '#FBBF24' }}
              >
                {totalDamage}
              </p>
              <p className="text-[11px] font-mono text-[var(--rt-subtext)] tabular-nums leading-tight mt-1">
                Biggest hit {maxHit}
              </p>
              <div className="w-full mt-auto pt-2.5">
                <div className="h-[3px] w-full bg-white/[0.08] overflow-hidden flex">
                  {damageTargetTotal > 0 && (
                    <>
                      <div
                        className="h-full"
                        style={{ width: `${damagePlayerPct}%`, backgroundColor: '#2DD4BF' }}
                        title={`Players/Face: ${damagePlayer}`}
                      />
                      <div
                        className="h-full"
                        style={{ width: `${damagePermPct}%`, backgroundColor: '#F59E0B' }}
                        title={`Permanents: ${damagePerm}`}
                      />
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </button>
      )}

      {expanded && (
        <div className="border-t border-[var(--rt-border)] p-3 space-y-3">
          {!overlayStats ? (
            <div className="py-10 text-center text-xs font-mono text-[var(--rt-subtext)] animate-pulse">
              Loading play stats…
            </div>
          ) : matchesPlayed === 0 ? (
            <div className="border border-dashed border-[var(--rt-border)] py-12 px-4 text-center">
              <p className="text-base font-sans font-bold text-[var(--rt-text)]">
                You haven't played this card yet
              </p>
              <p className="text-xs font-sans text-[var(--rt-subtext)] mt-1 max-w-md mx-auto">
                Win rate, cast timing, mulligans and damage appear after your first game with it.
              </p>
            </div>
          ) : (
            <>
              {/* Top KPI row: 4 tiles */}
              <div className="grid grid-cols-4 gap-1.5">
                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-4 py-2 min-h-[72px] flex flex-col">
                  <p
                    className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-tight text-center"
                    title="Games with a recorded cast/play event for this card"
                  >
                    Games Cast
                  </p>
                  <div className="flex-1 flex items-center justify-between gap-2 pt-1">
                    <p className="text-3xl font-mono font-bold tabular-nums leading-none text-[var(--rt-text)]">
                      {matchesPlayed}
                    </p>
                    <div className="flex flex-col items-end gap-1 text-right shrink-0">
                      <span className="text-xs font-mono font-bold tabular-nums leading-none text-[var(--rt-text)]">
                        {notCastPct}%
                      </span>
                      <span className="text-[8px] font-mono uppercase tracking-wider leading-tight text-[var(--rt-subtext)]">
                        Games<br />Not Cast
                      </span>
                    </div>
                  </div>
                </div>
                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-4 py-2 min-h-[72px] flex flex-col">
                  <p className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-tight text-center">
                    WR When Cast
                  </p>
                  <div className="flex-1 flex items-center justify-between gap-2 pt-1">
                    <p
                      className="text-[26px] font-mono font-bold tabular-nums leading-none"
                      style={{ color: castWinColor }}
                    >
                      {winRate}%
                    </p>
                    <div className="flex flex-col items-end gap-1 text-xs leading-none font-mono font-bold tabular-nums shrink-0">
                      <span style={{ color: 'var(--rt-green)' }}>{winsWhenPlayed}W</span>
                      <span style={{ color: 'var(--rt-red)' }}>{lossesWhenPlayed}L</span>
                    </div>
                  </div>
                </div>
                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-4 py-2 min-h-[72px] flex flex-col">
                  <p
                    className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-tight text-center"
                    title="Tracked matches only — legacy matches without turn-event play-by-play are excluded"
                  >
                    WR Not Cast
                  </p>
                  <div className="flex-1 flex items-center justify-between gap-2 pt-1">
                    <p
                      className="text-[26px] font-mono font-bold tabular-nums leading-none"
                      style={{ color: notCastColor }}
                    >
                      {notCastHasData ? `${notCast.win_rate}%` : '—'}
                    </p>
                    <div className="flex flex-col items-end gap-1 text-xs leading-none font-mono font-bold tabular-nums shrink-0">
                      {notCastHasData ? (
                        <>
                          <span style={{ color: 'var(--rt-green)' }}>{notCast.wins}W</span>
                          <span style={{ color: 'var(--rt-red)' }}>{notCast.losses}L</span>
                        </>
                      ) : (
                        <span className="text-[var(--rt-subtext)] font-normal">0 games</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-4 py-2 min-h-[72px] flex flex-col">
                  <p className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-tight text-center">
                    Impactful Games
                  </p>
                  <div className="flex-1 flex items-center justify-between gap-2 pt-1">
                    <p className="text-[26px] font-mono font-bold tabular-nums leading-none text-[var(--rt-text)]">
                      {impactful}
                    </p>
                    <div className="flex flex-col items-end gap-1 text-[10px] leading-none font-mono tabular-nums text-[var(--rt-subtext)] shrink-0">
                      <span>of {matchesPlayed}</span>
                      <span>{impactfulPct}%</span>
                    </div>
                  </div>
                </div>
              </div>

              <p className="text-[9px] font-mono text-[var(--rt-subtext)] leading-snug">
                Play-by-play stats use tracked matches only; older games without turn events are excluded.
              </p>

              {/* Second row: Deck Win Rate | Difference | Deck WR When Cast */}
              <div
                className="grid gap-2"
                style={{ gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)' }}
              >
                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-4 py-2.5 min-w-0">
                  <p
                    className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]"
                    title="Combined overall win rate of all decks containing this card, weighted by games played"
                  >
                    Win Rate of Decks This Card Appears In
                  </p>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <p
                      className="text-2xl font-mono font-bold tabular-nums leading-none"
                      style={{ color: deckWinColor }}
                    >
                      {deckOverallHasData ? `${deckOverall.win_rate}%` : '—'}
                    </p>
                    <div className="flex flex-col items-end gap-1 text-xs leading-none font-mono font-bold tabular-nums shrink-0">
                      <span style={{ color: 'var(--rt-green)' }}>
                        {deckOverallHasData ? deckOverall.wins : 0}W
                      </span>
                      <span style={{ color: 'var(--rt-red)' }}>
                        {deckOverallHasData ? deckOverall.losses : 0}L
                      </span>
                    </div>
                  </div>
                </div>
                <div
                  className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] p-2.5 min-w-[72px] flex flex-col items-center justify-center cursor-help"
                  title={impactTooltip}
                >
                  <p className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]">
                    Card Impact
                  </p>
                  <p
                    className="text-xl font-mono font-bold tabular-nums leading-none mt-1.5"
                    style={{ color: deltaColor }}
                  >
                    {deltaLabel}
                  </p>
                </div>
                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-4 py-2.5 min-w-0">
                  <p
                    className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]"
                    title="Win rate in tracked games where this card was cast"
                  >
                    Deck Win Rate When Cast
                  </p>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <p
                      className="text-2xl font-mono font-bold tabular-nums leading-none"
                      style={{ color: castWinColor }}
                    >
                      {winRate}%
                    </p>
                    <div className="flex flex-col items-end gap-1 text-xs leading-none font-mono font-bold tabular-nums shrink-0">
                      <span style={{ color: 'var(--rt-green)' }}>{winsWhenPlayed}W</span>
                      <span style={{ color: 'var(--rt-red)' }}>{lossesWhenPlayed}L</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Third row: Last 10 Played | Mulligan Profile */}
              <div className="grid grid-cols-2 gap-2">
                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-2.5 py-2 min-w-0 flex flex-col">
                  <div className="flex items-center justify-between gap-2 shrink-0 mb-1.5">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-none">
                      Last 10 Played
                    </p>
                    <span
                      className="text-[9px] font-mono text-[var(--rt-subtext)] tabular-nums truncate"
                      title={lastPlayed || undefined}
                    >
                      {lastPlayed ? formatCardDate(lastPlayed) : 'Never played'}
                    </span>
                  </div>
                  {lastResults.length > 0 ? (
                    <div className="grid grid-cols-10 grid-rows-1 gap-1 flex-1 min-h-[28px]">
                      {Array.from({ length: 10 }).map((_, slotIdx) => {
                        const padCount = Math.max(0, 10 - lastResults.length);
                        if (slotIdx < padCount) {
                          return (
                            <div
                              key={`empty-${slotIdx}`}
                              className="min-w-0 h-full flex items-end"
                              title="No game played"
                            >
                              <div className="w-full h-[1.5px] bg-white/70" />
                            </div>
                          );
                        }
                        const r = lastResults[slotIdx - padCount];
                        if (!r) {
                          return (
                            <div
                              key={`spare-${slotIdx}`}
                              className="min-w-0 h-full flex items-end"
                            >
                              <div className="w-full h-[1.5px] bg-white/70" />
                            </div>
                          );
                        }
                        const isWin = r.result === 'win';
                        const title = `${isWin ? 'Win' : 'Loss'} · ${formatCardDate(r.timestamp)}${
                          r.hero_deck_name ? ` · ${r.hero_deck_name}` : ''
                        }${
                          r.going_first === true
                            ? ' · on the play'
                            : r.going_first === false
                            ? ' · on the draw'
                            : ''
                        }`;
                        return (
                          <div
                            key={r.match_id}
                            className="min-w-0 h-full flex items-center justify-center text-[10px] font-mono font-bold"
                            style={{
                              backgroundColor: isWin ? '#22C55E' : '#EF4444',
                              color: isWin ? '#052E16' : '#FFFFFF',
                            }}
                            title={title}
                          >
                            {isWin ? 'W' : 'L'}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[11px] font-mono text-[var(--rt-subtext)]">
                      No finished games recorded
                    </p>
                  )}
                </div>

                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-2.5 py-2 min-w-0 flex flex-col">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] text-center shrink-0 mb-1 leading-none">
                    Mulligan Profile
                  </p>
                  <div className="flex-1 grid grid-cols-3 gap-2 items-center">
                    <div className="flex flex-col items-center text-center">
                      <p className="text-[9px] font-mono uppercase text-[var(--rt-subtext)] leading-none">
                        Keep Rate
                      </p>
                      <p
                        className="text-[15px] font-mono font-bold mt-1 tabular-nums leading-none"
                        style={{ color: keepRateColor }}
                      >
                        {keepRate}%
                      </p>
                      <p className="text-[9px] font-mono text-[var(--rt-subtext)] tabular-nums mt-1 leading-none">
                        {timesKept} Kept / {timesMulliganed} Mulliganed
                      </p>
                    </div>
                    <div className="flex flex-col items-center text-center">
                      <p className="text-[9px] font-mono uppercase text-[var(--rt-subtext)] leading-none">
                        Opener WR
                      </p>
                      <p
                        className="text-[15px] font-mono font-bold mt-1 tabular-nums leading-none"
                        style={{ color: openerWrColor }}
                      >
                        {openerMatches > 0 ? `${openerWinRate}%` : '—'}
                      </p>
                      <p className="text-[9px] font-mono text-[var(--rt-subtext)] tabular-nums mt-1 leading-none">
                        {openerWins}W-{Math.max(0, openerMatches - openerWins)}L
                      </p>
                    </div>
                    <div className="flex flex-col items-center text-center">
                      <p className="text-[9px] font-mono uppercase text-[var(--rt-subtext)] leading-none">
                        Mulliganed
                      </p>
                      <p
                        className="text-[15px] font-mono font-bold mt-1 tabular-nums leading-none"
                        style={{ color: mulliganRateColor }}
                        title={`${timesMulliganed} mulligan${timesMulliganed === 1 ? '' : 's'}`}
                      >
                        {mulliganRate}%
                      </p>
                      <p className="text-[9px] font-mono text-[var(--rt-subtext)] tabular-nums mt-1 leading-none">
                        {timesMulliganed} Mulligan{timesMulliganed === 1 ? '' : 's'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Fourth row: Turn Played On | Damage Target Split */}
              <div className="grid grid-cols-2 gap-2">
                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] p-2.5 min-w-0 flex flex-col">
                  <div className="flex items-center justify-between gap-2 shrink-0">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]">
                      Turn Played On
                    </p>
                    <span className="text-[9px] font-mono text-[var(--rt-subtext)] tabular-nums">
                      {hasTurnData ? `avg T${avgCastTurn.toFixed(1)}` : 'no casts'}
                    </span>
                  </div>
                  {hasTurnData ? (
                    <div className="grid grid-cols-6 gap-1 flex-1 min-h-[104px] mt-2">
                      {turnBuckets.map((count, idx) => {
                        const turn = idx + 1;
                        const isOnCurve = onCurveTurn === turn;
                        const heightPct =
                          count > 0
                            ? Math.max(4, (count / maxTurnCount) * 100)
                            : 0;
                        return (
                          <div key={turn} className="flex flex-col items-center min-w-0 h-full">
                            <div className="relative w-full flex-1 min-h-0">
                              <div className="absolute inset-x-0 top-[13px] bottom-0">
                                {count > 0 ? (
                                  <>
                                    <div
                                      className="absolute bottom-0 left-0 right-0"
                                      style={{
                                        height: `${heightPct}%`,
                                        backgroundImage: turnBarGradient(count),
                                      }}
                                    />
                                    <span
                                      className="absolute left-0 right-0 text-center text-[9px] font-mono tabular-nums text-[var(--rt-text)] leading-none"
                                      style={{ bottom: `calc(${heightPct}% + 2px)` }}
                                    >
                                      {count}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <div className="absolute bottom-0 left-0 right-0 h-px bg-white/70" />
                                    <span className="absolute left-0 right-0 bottom-[8px] text-center text-[9px] font-mono tabular-nums text-[var(--rt-text)] leading-none">
                                      {count}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                            <span
                              className={`mt-1 shrink-0 text-[9px] font-mono leading-none whitespace-nowrap ${
                                isOnCurve
                                  ? 'font-bold text-[var(--rt-text)]'
                                  : 'text-[var(--rt-subtext)]'
                              }`}
                            >
                              {turn === 6 ? 'Turn 6+' : `Turn ${turn}`}
                              {isOnCurve ? ' ◆' : ''}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="py-3 text-center text-[10px] font-mono text-[var(--rt-subtext)]">
                      No cast timing recorded
                    </div>
                  )}
                </div>

                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] p-2.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]">
                      Damage Target Split
                    </p>
                    <span className="text-[9px] font-mono text-[var(--rt-subtext)] tabular-nums">
                      {totalDamage > 0 ? `total ${totalDamage} · max ${maxHit}` : `max ${maxHit}`}
                    </span>
                  </div>
                  {totalDamage > 0 ? (
                    <div className="space-y-1.5 mt-2">
                      {[
                        { label: 'Players', value: damagePlayer, color: '#2DD4BF' },
                        { label: 'Permanents', value: damagePerm, color: '#60A5FA' },
                        { label: 'Combat', value: damageCombat, color: '#FBBF24' },
                      ].map((row) => (
                        <div key={row.label}>
                          <div className="flex items-center justify-between text-[9px] font-mono">
                            <span className="text-[var(--rt-text)]">{row.label}</span>
                            <span className="text-[var(--rt-subtext)] tabular-nums">
                              {row.value}
                            </span>
                          </div>
                          <div className="h-1.5 w-full mt-0.5 bg-white/[0.04]">
                            <div
                              className="h-full"
                              style={{
                                width: `${Math.max(0, Math.min(100, (row.value / maxDamageRow) * 100))}%`,
                                backgroundColor: row.color,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                      <div className="flex items-center justify-between text-[9px] font-mono text-[var(--rt-subtext)] pt-0.5 border-t border-[var(--rt-border)]">
                        <span>Spell {damageSpell}</span>
                        <span>Players {damagePlayer} · Permanents {damagePerm}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="py-3 text-center text-[10px] font-mono text-[var(--rt-subtext)]">
                      No damage recorded
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom row: On the Play | On the Draw | Opponent Win Rate */}
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { label: 'On the Play', wl: goingFirst },
                  { label: 'On the Draw', wl: goingSecond },
                  {
                    label: 'Opponent Win Rate',
                    tooltip: 'When playing this card',
                    wl: opponentWl,
                  },
                ].map((item) => {
                  const games = Number(item.wl.games) || 0;
                  const wins = Number(item.wl.wins) || 0;
                  const losses = Number(item.wl.losses) || 0;
                  const wr = Number(item.wl.win_rate) || 0;
                  return (
                    <div
                      key={item.label}
                      className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-4 py-2 min-h-[72px] flex flex-col"
                      title={(item as any).tooltip}
                    >
                      <p
                        className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-tight text-center"
                        title={(item as any).tooltip}
                      >
                        {item.label}
                      </p>
                      <div className="flex-1 flex items-center justify-between gap-2 pt-1">
                        <p
                          className="text-[26px] font-mono font-bold tabular-nums leading-none"
                          style={{
                            color: games > 0 ? semanticWinRateColor(wr, games) : 'var(--rt-subtext)',
                          }}
                        >
                          {games > 0 ? `${wr}%` : '—'}
                        </p>
                        <div className="flex flex-col items-end gap-1 text-xs leading-none font-mono font-bold tabular-nums shrink-0">
                          {games > 0 ? (
                            <>
                              <span style={{ color: 'var(--rt-green)' }}>{wins}W</span>
                              <span style={{ color: 'var(--rt-red)' }}>{losses}L</span>
                            </>
                          ) : (
                            <span className="text-[var(--rt-subtext)] font-normal">0 games</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
};
