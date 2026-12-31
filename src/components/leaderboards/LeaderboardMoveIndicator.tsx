import React from 'react';
import { LeaderboardMove } from './types';

interface LeaderboardMoveIndicatorProps {
  move?: LeaderboardMove | null;
}

/**
 * Compact movement marker shown immediately left of a card's artwork.
 * Green = moved up / new entrant, red = moved down.
 */
export const LeaderboardMoveIndicator: React.FC<LeaderboardMoveIndicatorProps> = ({ move }) => {
  if (!move || move.dropped) return null;

  const rankDelta = typeof move.rank_delta === 'number' ? move.rank_delta : 0;

  if (move.is_new) {
    return (
      <span
        className="inline-flex flex-col items-center justify-center leading-none text-emerald-400"
        title="New entrant"
      >
        <span className="text-[10px] font-mono font-bold leading-none">▲</span>
        <span className="text-[6px] font-mono font-black uppercase tracking-[0.08em] leading-none mt-0.5">
          NEW
        </span>
      </span>
    );
  }

  if (rankDelta === 0) return null;

  const movedUp = rankDelta > 0;
  const places = Math.abs(rankDelta);
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[9px] font-mono font-bold leading-none whitespace-nowrap ${
        movedUp ? 'text-emerald-400' : 'text-rose-400'
      }`}
      title={movedUp ? `Moved up ${places} place${places === 1 ? '' : 's'}` : `Moved down ${places} place${places === 1 ? '' : 's'}`}
    >
      <span>{movedUp ? '▲' : '▼'}</span>
      <span>{places}</span>
    </span>
  );
};

export default LeaderboardMoveIndicator;
