import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { SetSymbol } from '../common/SetSymbol';
import { ManaFontPip } from '../ManaFontPip';
import { ManaPip } from '../ManaPip';
import {
  cardRarityColor,
  cardRarityLabel,
  cardTypeGlyph,
  resolveScryfallFace,
} from './helpers';
import { getCardMechanics, getMechanicHighlightTerms } from './mechanicsGlossary';
import { MechanicChips } from './MechanicChips';

interface DetailsColumnProps {
  deckCardOverlay: any;
  primaryCardName: string;
  displayCardName: string;
  displayNameLower: string;
  rarity: number;
  selPrinting: any;
  overlayScryfall: any;
  overlayScryfallLoading: boolean;
  overlayFlavors: Record<string, string>;
  overlaySelected: string | null;
  overlayStats: any;
  inspectorStats: any;
  onSelectDeck: (deckName: string) => void;
}

const FORMAT_LABELS: Record<string, string> = {
  commander: 'Commander',
  standard: 'Standard',
  modern: 'Modern',
  brawl: 'Brawl',
  pioneer: 'Pioneer',
  historic: 'Historic',
  timeless: 'Timeless',
  legacy: 'Legacy',
  vintage: 'Vintage',
  explorer: 'Explorer',
  alchemy: 'Alchemy',
  future: 'Future Standard',
  gladiator: 'Gladiator',
  pauper: 'Pauper',
  paupercommander: 'Pauper Commander',
  penny: 'Penny Dreadful',
  oathbreaker: 'Oathbreaker',
  standardbrawl: 'Standard Brawl',
  historicbrawl: 'Historic Brawl',
  duel: 'Duel',
  oldschool: 'Old School',
  premodern: 'Premodern',
  predh: 'PreDH',
  frontier: 'Frontier',
};

const FORMAT_ORDER = [
  'commander',
  'standard',
  'modern',
  'brawl',
  'pioneer',
  'historic',
  'timeless',
  'legacy',
  'vintage',
  'explorer',
  'alchemy',
  'standardbrawl',
  'historicbrawl',
  'pauper',
  'paupercommander',
  'penny',
  'oathbreaker',
  'gladiator',
  'duel',
  'oldschool',
  'premodern',
  'predh',
  'future',
];

const formatLabel = (fmt: string): string =>
  FORMAT_LABELS[fmt] ||
  fmt.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export const DetailsColumn: React.FC<DetailsColumnProps> = ({
  deckCardOverlay,
  primaryCardName,
  displayCardName,
  displayNameLower,
  rarity,
  selPrinting,
  overlayScryfall,
  overlayScryfallLoading,
  overlayFlavors,
  overlaySelected,
  overlayStats,
  inspectorStats,
  onSelectDeck,
}) => {
  const [showAllDecks, setShowAllDecks] = useState(false);
  const [showAllFormats, setShowAllFormats] = useState(false);
  const [oracleExpanded, setOracleExpanded] = useState(false);
  const [oracleCanExpand, setOracleCanExpand] = useState(false);
  const oracleBodyRef = useRef<HTMLDivElement>(null);

  const scry = overlayScryfall;
  const face = resolveScryfallFace(scry, primaryCardName, displayNameLower);
  const oracleText =
    face && face.oracle_text !== undefined ? face.oracle_text : scry?.oracle_text || '';
  const flavorText = (overlaySelected && overlayFlavors[overlaySelected]) || '';
  const power = face ? face.power : scry?.power;
  const toughness = face ? face.toughness : scry?.toughness;
  const loyalty = face ? face.loyalty : scry?.loyalty;
  const defense = face ? face.defense : scry?.defense;
  const typeLine =
    (face && face.type_line) ||
    scry?.type_line ||
    deckCardOverlay?.card?.card_type ||
    '';
  const keywords: string[] = Array.isArray(scry?.keywords) ? scry.keywords : [];

  const mechanics = useMemo(
    () => getCardMechanics(keywords, oracleText),
    [scry?.keywords, oracleText]
  );
  const mechanicHighlightRegex = useMemo(() => {
    const terms = getMechanicHighlightTerms(mechanics);
    if (terms.length === 0) return null;
    const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const alternatives = terms.map((term) => {
      const escaped = escape(term);
      const lead = /^[A-Za-z0-9_]/.test(term) ? '\\b' : '';
      const trail = /[A-Za-z0-9_]$/.test(term) ? '\\b' : '';
      return `${lead}${escaped}${trail}`;
    });
    return new RegExp(`(${alternatives.join('|')})`, 'gi');
  }, [mechanics]);

  const allFormats = useMemo(() => {
    const legalities = overlayScryfall?.legalities;
    if (!legalities || typeof legalities !== 'object') {
      return [] as Array<{ format: string; status: string }>;
    }
    const keys = Object.keys(legalities);
    const known = FORMAT_ORDER.filter((k) => Object.prototype.hasOwnProperty.call(legalities, k));
    const extra = keys
      .filter((k) => !FORMAT_ORDER.includes(k))
      .sort((a, b) => a.localeCompare(b));
    return [...known, ...extra].map((format) => ({
      format,
      status: String(legalities[format] ?? 'not_legal'),
    }));
  }, [overlayScryfall?.legalities]);
  const visibleFormats = showAllFormats ? allFormats : allFormats.slice(0, 7);

  const isTokenCard =
    /token/i.test(String(typeLine || deckCardOverlay?.card?.card_type || '')) ||
    Number(rarity) === 0;
  const oracleDisplayText =
    oracleText.trim().length > 0 ? oracleText : isTokenCard ? 'Token' : '';

  // Reset the oracle expand state whenever the inspected card changes.
  useLayoutEffect(() => {
    setOracleExpanded(false);
    setOracleCanExpand(false);
  }, [deckCardOverlay?.card?.grp_id, primaryCardName, displayCardName]);

  // Detect whether oracle/flavor content overflows the consistent collapsed box.
  useLayoutEffect(() => {
    const el = oracleBodyRef.current;
    if (!el || oracleExpanded) return;
    const measure = () => {
      setOracleCanExpand(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [
    oracleExpanded,
    oracleDisplayText,
    flavorText,
    mechanics,
    overlayScryfallLoading,
    deckCardOverlay?.card?.grp_id,
    primaryCardName,
    displayCardName,
  ]);

  const hasPT =
    power !== undefined && power !== null && toughness !== undefined && toughness !== null;
  const hasLoyalty = loyalty !== undefined && loyalty !== null;
  const hasDefense = defense !== undefined && defense !== null;
  const hasStatBadge = hasPT || hasLoyalty || hasDefense;

  const decks: string[] = Array.isArray(overlayStats?.decks) ? overlayStats.decks : [];
  const setCode = String(selPrinting?.set_code || deckCardOverlay?.card?.set_code || '').toUpperCase();
  const rawSetName = selPrinting?.set_name || overlayScryfall?.set_name || '';
  const setLabel = setCode
    ? rawSetName && rawSetName.toUpperCase() !== setCode
      ? `${rawSetName} (${setCode})`
      : setCode
    : rawSetName;
  const deckStatsByName = new Map<string, any>();
  if (Array.isArray(inspectorStats?.deck_stats)) {
    for (const ds of inspectorStats.deck_stats) {
      if (ds?.name) deckStatsByName.set(String(ds.name), ds);
    }
  }
  const deckRows: any[] =
    Array.isArray(overlayStats?.deck_rows) && overlayStats.deck_rows.length > 0
      ? overlayStats.deck_rows
      : decks.map((name) => {
          const ds = deckStatsByName.get(name);
          return {
            name,
            colors: [],
            games_played: Number(ds?.games) || 0,
            times_cast: Number(ds?.times_cast ?? ds?.games) || 0,
            cast_games: Number(ds?.games) || 0,
            cast_win_rate: Number(ds?.win_rate) || 0,
          };
        });
  const MAX_VISIBLE_DECKS = 5;
  const visibleDecks = showAllDecks ? deckRows : deckRows.slice(0, MAX_VISIBLE_DECKS);
  const hiddenDeckCount = Math.max(0, deckRows.length - MAX_VISIBLE_DECKS);
  const deckCount =
    typeof overlayStats?.deck_count === 'number' ? overlayStats.deck_count : deckRows.length;
  const totalDeckCount =
    typeof inspectorStats?.total_deck_count === 'number' ? inspectorStats.total_deck_count : null;

  const typeGlyph = cardTypeGlyph(typeLine || deckCardOverlay?.card?.card_type);

  const renderManaSymbols = (text: string, keyPrefix: string) => {
    const parts = text.split(/(\{[^}]+\})/g);
    return parts.map((part, idx) => {
      const m = part.match(/^\{([^}]+)\}$/);
      if (!m) return <React.Fragment key={`${keyPrefix}-${idx}`}>{part}</React.Fragment>;
      const symbol = m[1].trim();
      if (!symbol) return <React.Fragment key={`${keyPrefix}-${idx}`}>{part}</React.Fragment>;
      return (
        <span
          key={`${keyPrefix}-${idx}`}
          className="inline-flex items-center mx-0.5"
          style={{ verticalAlign: 'middle', lineHeight: 1 }}
          title={`Mana {${symbol}}`}
        >
          <ManaFontPip symbol={symbol} size={15} />
        </span>
      );
    });
  };

  const renderOracleText = (text: string) => {
    if (!text) return null;
    if (!mechanicHighlightRegex) return renderManaSymbols(text, 'oracle');
    const parts = text.split(mechanicHighlightRegex);
    return parts.map((part, idx) => {
      if (idx % 2 === 1 && part) {
        return (
          <em key={`mech-${idx}`} className="rt-mechanic-keyword">
            {part}
          </em>
        );
      }
      return (
        <React.Fragment key={`oracle-part-${idx}`}>
          {renderManaSymbols(part, `oracle-${idx}`)}
        </React.Fragment>
      );
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Metadata: type line on row 1; rarity + full set name on row 2 */}
      <div className="space-y-1">
        <div className="flex flex-nowrap items-center gap-x-2 min-w-0 overflow-hidden whitespace-nowrap text-[var(--rt-text)]">
          {typeLine && (
            <span className="inline-flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
              <span
                className={`ms ${typeGlyph} text-xl leading-none shrink-0`}
                style={{ color: 'var(--rt-yellow)' }}
              />
              <span
                className="min-w-0 truncate text-[21px] font-sans font-semibold normal-case leading-tight"
                title={typeLine}
              >
                {typeLine}
              </span>
            </span>
          )}
          {deckCardOverlay?.isCommander && (
            <span className="shrink-0 text-[9px] font-mono font-bold uppercase tracking-wider px-1.5 py-0.5 border border-[var(--rt-border)] bg-[var(--rt-surface)] text-[var(--rt-text)]">
              Commander
            </span>
          )}
        </div>
        <div className="flex flex-nowrap items-center gap-x-2.5 min-w-0 overflow-hidden whitespace-nowrap text-[15px] font-mono text-[var(--rt-text)]">
          <span className="inline-flex items-center gap-1 shrink-0">
            <span style={{ color: cardRarityColor(rarity) }}>◆</span>
            <span style={{ color: cardRarityColor(rarity) }}>{cardRarityLabel(rarity)}</span>
          </span>
          {setLabel && (
            <>
              <span className="shrink-0 text-[var(--rt-subtext)]">•</span>
              <span
                className="inline-flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden text-[var(--rt-text)]"
                title={`${rawSetName || setCode}${selPrinting?.collector_number ? ` · #${selPrinting.collector_number}` : ''}`}
              >
                {setCode && <SetSymbol setCode={setCode} className="text-xl leading-none shrink-0" />}
                <span className="min-w-0 flex-1 truncate text-[15px]">{setLabel}</span>
              </span>
            </>
          )}
        </div>
      </div>

      {/* Oracle + flavor box with mechanic chips and hanging P/T badge.
          Collapsed height is fixed so cards keep consistent inspector heights;
          long rules/flavor text is truncated with Read more. */}
      <div
        className="relative border border-[var(--rt-border)] bg-[var(--rt-surface)] p-3 pb-4 mb-8 flex flex-col"
        style={{ height: oracleExpanded ? 'auto' : '328px' }}
      >
        <div
          ref={oracleBodyRef}
          className={`space-y-2.5 ${oracleExpanded ? '' : 'flex-1 min-h-0 overflow-hidden'}`}
        >
          {overlayScryfallLoading && (
            <div className="text-xs font-mono text-[var(--rt-subtext)] animate-pulse">
              Loading oracle text…
            </div>
          )}
          {mechanics.length > 0 && <MechanicChips mechanics={mechanics} />}
          {oracleDisplayText && (
            <p className="font-plantin text-[15px] whitespace-pre-wrap leading-relaxed text-[var(--rt-text)]">
              {renderOracleText(oracleDisplayText)}
            </p>
          )}
          {flavorText && (
            <div className="pt-2 border-t border-[var(--rt-border)]">
              <p className="font-plantin text-[15px] italic leading-relaxed text-[var(--rt-subtext)]">
                {flavorText}
              </p>
            </div>
          )}
        </div>
        {oracleCanExpand && !oracleExpanded && (
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] flex items-end justify-end pl-3 pr-3 pt-12 bg-gradient-to-t from-[var(--rt-surface)] via-[var(--rt-surface)]/95 to-transparent"
            style={{ paddingBottom: hasStatBadge ? 24 : 8 }}
          >
            <button
              type="button"
              onClick={() => setOracleExpanded(true)}
              className="pointer-events-auto text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 border border-[var(--rt-border)] bg-[var(--rt-surface)] text-[var(--rt-text)] hover:border-[var(--rt-accent)] cursor-pointer rounded-none"
            >
              Show more
            </button>
          </div>
        )}
        {oracleCanExpand && oracleExpanded && (
          <button
            type="button"
            onClick={() => setOracleExpanded(false)}
            className="self-start mt-2 text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 border border-[var(--rt-border)] bg-[var(--rt-surface)] text-[var(--rt-text)] hover:border-[var(--rt-accent)] cursor-pointer rounded-none"
          >
            Show less
          </button>
        )}
        {hasStatBadge && (
          <div
            className="absolute -bottom-3.5 right-3 z-10 inline-flex items-center gap-1.5 border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-2.5 py-1 shadow-lg text-[19px] font-mono font-bold tabular-nums leading-none text-[var(--rt-text)]"
            title={
              hasPT
                ? `Power / Toughness ${power}/${toughness}`
                : hasLoyalty
                ? `Loyalty ${loyalty}`
                : `Defense ${defense}`
            }
          >
            {hasPT ? (
              <>
                <span
                  className="ms ms-power text-[18px] leading-none"
                  style={{ color: 'var(--rt-yellow)' }}
                />
                <span>{power}</span>
                <span className="text-[var(--rt-subtext)]">/</span>
                <span
                  className="ms ms-toughness text-[18px] leading-none"
                  style={{ color: 'var(--rt-accent)' }}
                />
                <span>{toughness}</span>
              </>
            ) : hasLoyalty ? (
              <>
                <span
                  className="ms ms-loyalty-start text-[19px] leading-none"
                  style={{ color: 'var(--rt-accent)' }}
                />
                <span>{loyalty}</span>
              </>
            ) : (
              <>
                <span
                  className="ms ms-defense text-[18px] leading-none"
                  style={{ color: 'var(--rt-yellow)' }}
                />
                <span>{defense}</span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Legal formats (hidden for tokens) */}
      {!isTokenCard && (overlayScryfallLoading || allFormats.length > 0) && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]">
              Legal In
            </p>
            {!overlayScryfallLoading && allFormats.length > 7 && (
              <button
                type="button"
                onClick={() => setShowAllFormats((v) => !v)}
                className="text-[11px] font-mono uppercase tracking-wider cursor-pointer text-[var(--rt-subtext)] hover:text-[var(--rt-text)]"
              >
                {showAllFormats ? 'Show Less' : 'Show All'}
              </button>
            )}
          </div>
          {overlayScryfallLoading ? (
            <div className="min-h-[60px] flex items-start">
              <span className="text-[11px] font-mono text-[var(--rt-subtext)]">Loading…</span>
            </div>
          ) : (
            <div className="min-h-[60px] flex flex-wrap content-start gap-1.5">
              {visibleFormats.map(({ format, status }) => {
                const isLegal = status === 'legal';
                return (
                  <span
                    key={format}
                    className="inline-flex items-center gap-1.5 px-2 py-1 border text-[12px] font-mono text-[var(--rt-text)]"
                    style={{
                      borderColor: isLegal
                        ? 'rgba(74, 160, 100, 0.38)'
                        : 'rgba(220, 90, 70, 0.38)',
                      backgroundColor: isLegal
                        ? 'rgba(74, 160, 100, 0.10)'
                        : 'rgba(220, 90, 70, 0.10)',
                    }}
                    title={`${formatLabel(format)}: ${status.replace(/_/g, ' ')}`}
                  >
                    {isLegal ? (
                      <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--rt-green)' }} />
                    ) : (
                      <X className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--rt-red)' }} />
                    )}
                    {formatLabel(format)}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Decks containing card: compact one-line rows (hidden for tokens) */}
      {!isTokenCard && (
      <div className="space-y-1.5">
        <p
          className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]"
          title={
            totalDeckCount !== null
              ? `${deckCount} of ${totalDeckCount} decks in your library contain this card`
              : undefined
          }
        >
          Decks{deckCount > 0 ? ` (${deckCount})` : ''}
        </p>
        {deckRows.length === 0 ? (
          <div
            className="border border-[var(--rt-border)] bg-[var(--rt-surface)] px-3 py-2 text-[11px] font-mono text-[var(--rt-subtext)]"
            style={{ minHeight: 206 }}
          >
            Not in any deck
          </div>
        ) : (
          <div className="space-y-1.5" style={{ minHeight: 206 }}>
            {visibleDecks.map((deckRow, i) => {
              const deckName = String(deckRow?.name || '');
              const colors: string[] = Array.isArray(deckRow?.colors)
                ? deckRow.colors.map((c: any) => String(c))
                : [];
              const gamesPlayed = Number(deckRow?.games_played) || 0;
              const timesCast = Number(deckRow?.times_cast) || 0;
              const pips = colors.length > 0 ? colors : ['C'];
              return (
                <button
                  key={`${deckName}-${i}`}
                  type="button"
                  onClick={() => onSelectDeck(deckName)}
                  className="w-full h-8 text-left px-2.5 border border-[var(--rt-border)] bg-[var(--rt-surface)] hover:border-[var(--rt-accent)] text-xs font-sans text-[var(--rt-text)] cursor-pointer rounded-none transition-colors flex items-center justify-between gap-2"
                  title={`Open ${deckName} — ${gamesPlayed} Games Played · Cast x${timesCast}`}
                >
                  <span className="min-w-0 flex-1 flex items-center gap-1.5 leading-tight">
                    <span className="flex items-center gap-0.5 shrink-0">
                      {pips.map((symbol, pipIdx) => (
                        <ManaPip key={`${symbol}-${pipIdx}`} symbol={symbol} size={15} />
                      ))}
                    </span>
                    <span className="font-bold text-[var(--rt-text)] truncate min-w-0 flex-1">{deckName}</span>
                    <span className="font-mono font-normal text-[9.5px] text-[var(--rt-subtext)] tabular-nums whitespace-nowrap shrink-0">
                      - {gamesPlayed} Games Played - Cast x{timesCast}
                    </span>
                  </span>
                  <span className="text-[var(--rt-subtext)] font-mono text-[10px] shrink-0">›</span>
                </button>
              );
            })}
            {hiddenDeckCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAllDecks((v) => !v)}
                className="text-[11px] font-mono text-[var(--rt-subtext)] hover:text-[var(--rt-text)] cursor-pointer"
              >
                {showAllDecks ? 'Show less' : `+${hiddenDeckCount} more`}
              </button>
            )}
          </div>
        )}
      </div>
      )}

    </div>
  );
};
