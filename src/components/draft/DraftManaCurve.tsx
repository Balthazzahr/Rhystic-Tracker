import React from 'react';

interface DraftManaCurveProps {
  /** 6-bucket non-land spell counts for mana values [1, 2, 3, 4, 5, 6+]. */
  curve: number[];
  /** Optional 6-bucket winning-deck target curve (renders dashed amber target line). */
  targetCurve?: number[] | null;
  /** Optional label for the target filter (e.g. "ALL", "UB") shown in tooltips. */
  targetLabel?: string;
  /** Bar height variant: 'normal' (DraftView), 'medium' (Replay), 'compact' (Overlay). */
  size?: 'normal' | 'medium' | 'compact';
}

const LABELS = ['1', '2', '3', '4', '5', '6+'] as const;

const EmbossedManaCoin: React.FC<{
  label: string;
  coinSize: number;
  filled: boolean;
}> = ({ label, coinSize, filled }) => {
  const isTwoChar = label.length > 1;
  return (
    <svg
      width={coinSize}
      height={coinSize}
      viewBox="0 0 28 28"
      aria-hidden="true"
      className="block select-none pointer-events-none"
    >
      {/* Top-left recessed bevel shadow / bottom-right light catch for an embossed look */}
      <circle
        cx="14"
        cy="14.7"
        r="11.5"
        fill="none"
        stroke={filled ? 'rgba(204, 251, 241, 0.55)' : 'rgba(255, 255, 255, 0.14)'}
        strokeWidth="1.2"
      />
      <circle
        cx="14"
        cy="13.4"
        r="11.5"
        fill="none"
        stroke={filled ? 'rgba(2, 20, 22, 0.72)' : 'rgba(0, 0, 0, 0.75)'}
        strokeWidth="1.2"
      />
      {/* Main coin face */}
      <circle
        cx="14"
        cy="14"
        r="11.2"
        fill={filled ? 'rgba(4, 32, 35, 0.58)' : 'rgba(255, 255, 255, 0.045)'}
        stroke={filled ? 'rgba(153, 246, 228, 0.55)' : 'rgba(255, 255, 255, 0.16)'}
        strokeWidth="1"
      />
      {/* Subtle engraved text shadow */}
      <text
        x="14"
        y={isTwoChar ? '18.1' : '18.7'}
        textAnchor="middle"
        fontSize={isTwoChar ? '10.5' : '13.5'}
        fontWeight="800"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fill={filled ? 'rgba(2, 18, 20, 0.85)' : 'rgba(0, 0, 0, 0.85)'}
      >
        {label}
      </text>
      {/* Contrasting foreground numeral */}
      <text
        x="14"
        y={isTwoChar ? '17.3' : '17.9'}
        textAnchor="middle"
        fontSize={isTwoChar ? '10.5' : '13.5'}
        fontWeight="800"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fill={filled ? '#CCFBF1' : 'rgba(212, 212, 216, 0.42)'}
      >
        {label}
      </text>
    </svg>
  );
};

export const DraftManaCurve: React.FC<DraftManaCurveProps> = ({
  curve,
  targetCurve,
  targetLabel,
  size = 'normal',
}) => {
  const maxVal = Math.max(...curve, ...(targetCurve || [0]), 6);
  const barHeightClass =
    size === 'compact' ? 'h-10' : size === 'medium' ? 'h-12' : 'h-14';
  const coinSize = size === 'compact' ? 22 : size === 'medium' ? 25 : 28;
  const gapClass = size === 'compact' ? 'gap-1.5' : 'gap-2';

  return (
    <div className={`grid grid-cols-6 ${gapClass} items-end`}>
      {LABELS.map((label, i) => {
        const cur = curve[i] ?? 0;
        const tgt = targetCurve?.[i];
        const fillPct = cur > 0 ? Math.min(100, Math.max(12, Math.round((cur / maxVal) * 100))) : 0;
        const tgtPct =
          tgt !== undefined ? Math.min(100, Math.round((tgt / maxVal) * 100)) : null;

        const tooltip =
          tgt !== undefined
            ? `${label} Mana: ${cur} card(s) in pool (winning ${targetLabel || 'target'}: ${tgt.toFixed(1)})`
            : `${label} Mana: ${cur} card(s) in pool`;

        return (
          <div
            key={label}
            title={tooltip}
            className={`relative w-full ${barHeightClass} bg-white/[0.03] border border-white/10 rounded-none overflow-hidden cursor-help`}
          >
            {/* Base (empty) layer: dark matte background with subtle dark embossed mana symbol */}
            <div className="absolute inset-0 flex items-center justify-center">
              <EmbossedManaCoin label={label} coinSize={coinSize} filled={false} />
            </div>

            {/* Filled layer: clipped to exact fillPct so the embossed coin transitions right at the waterline */}
            {fillPct > 0 && (
              <div
                className="absolute inset-0 flex items-center justify-center transition-all duration-200"
                style={{
                  clipPath: `inset(${100 - fillPct}% 0 0 0)`,
                  background:
                    'linear-gradient(to top, rgba(13, 148, 136, 0.65), rgba(45, 212, 191, 0.48))',
                }}
              >
                <EmbossedManaCoin label={label} coinSize={coinSize} filled={true} />
              </div>
            )}

            {/* Crisp waterline top edge of the filled bar */}
            {fillPct > 0 && fillPct < 100 && (
              <div
                className="absolute left-0 right-0 border-t border-teal-300/80 pointer-events-none"
                style={{ bottom: `${fillPct}%` }}
              />
            )}

            {/* Dashed amber winning-deck target line */}
            {tgtPct !== null && (
              <div
                className="absolute left-0 right-0 border-t border-dashed border-amber-300/85 pointer-events-none z-10"
                style={{ bottom: `${tgtPct}%` }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
};
