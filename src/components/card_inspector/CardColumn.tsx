import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { CustomDropdown } from '../CustomDropdown';
import { CardImage } from '../CardImage';
import { AchievementBadge } from '../AchievementBadge';
import {
  cleanAchievementTitle,
  extractTierFromTitle,
  AchievementTier,
} from '../../utils/achievementBadges';
import { setCardStylePref, getCardStylePref, clearCardStylePref } from '../../utils/cardStylePrefs';
import {
  cleanCollectorNumber,
  normalizeScryfallSetCode,
  printingKey,
} from './helpers';

interface CardArtworkProps {
  deckCardOverlay: any;
  selPrinting: any;
  primaryCardName: string;
  displayCardName: string;
}

export const CardArtwork: React.FC<CardArtworkProps> = ({
  deckCardOverlay,
  selPrinting,
  primaryCardName,
  displayCardName,
}) => {
  const isTokenCard =
    deckCardOverlay?.card?.card_type?.toLowerCase().includes('token') ||
    selPrinting?.card_type?.toLowerCase().includes('token') ||
    selPrinting?.rarity === 0;
  const printingSetCode = selPrinting?.set_code
    ? isTokenCard && !normalizeScryfallSetCode(selPrinting.set_code).startsWith('t')
      ? `t${normalizeScryfallSetCode(selPrinting.set_code)}`
      : normalizeScryfallSetCode(selPrinting.set_code)
    : undefined;
  return (
    <CardImage
      key={`${primaryCardName}:${printingSetCode || ''}:${selPrinting?.collector_number || ''}`}
      name={primaryCardName}
      version="normal"
      printing={
        selPrinting
          ? { setCode: printingSetCode, collectorNumber: selPrinting.collector_number }
          : undefined
      }
      placeholder={{
        colors: selPrinting?.colors ?? deckCardOverlay?.card?.colors,
        color_identity: selPrinting?.color_identity ?? deckCardOverlay?.card?.color_identity,
        card_type: selPrinting?.card_type ?? deckCardOverlay?.card?.card_type,
        rarity: selPrinting?.rarity ?? deckCardOverlay?.card?.rarity,
      }}
      className="w-full aspect-[2.5/3.5] block border border-[var(--rt-border)]"
      alt={displayCardName}
    />
  );
};

interface CardStyleSetControlProps {
  isOpen: boolean;
  deckCardOverlay: any;
  palette: any;
  overlayPrintings: any[];
  overlayPrintingsLoading: boolean;
  overlaySelected: string | null;
  setOverlaySelected: (val: string | null) => void;
  cardName: string;
  primaryCardName: string;
  selPrinting: any;
  onStyleChanged?: () => void;
}

export const CardStyleSetControl: React.FC<CardStyleSetControlProps> = ({
  isOpen,
  palette,
  overlayPrintings,
  overlayPrintingsLoading,
  overlaySelected,
  setOverlaySelected,
  cardName,
  primaryCardName,
  selPrinting,
  onStyleChanged,
}) => {
  const [, setOverlayImgTriedNamed] = useState(false);
  const [, setOverlayImgFailed] = useState(false);
  const [styleRev, setStyleRev] = useState(0);

  useEffect(() => {
    setOverlayImgFailed(false);
    setOverlayImgTriedNamed(false);
  }, [cardName, isOpen, overlaySelected]);

  useEffect(() => {
    const handleStyleChange = () => setStyleRev((r) => r + 1);
    window.addEventListener('rhystic-card-style-changed', handleStyleChange);
    return () => window.removeEventListener('rhystic-card-style-changed', handleStyleChange);
  }, []);

  const legacyName = cardName;
  const currentPref =
    getCardStylePref(primaryCardName) ||
    (legacyName && legacyName !== primaryCardName ? getCardStylePref(legacyName) : null);
  const isCurrentDefault = Boolean(
    currentPref &&
      selPrinting &&
      normalizeScryfallSetCode(currentPref.setCode) === normalizeScryfallSetCode(selPrinting.set_code) &&
      cleanCollectorNumber(currentPref.collectorNumber) === cleanCollectorNumber(selPrinting.collector_number)
  );
  void styleRev;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]">
          Card Style / Set
        </p>
        {isCurrentDefault ? (
          <button
            type="button"
            onClick={() => {
              clearCardStylePref(primaryCardName);
              if (legacyName && legacyName !== primaryCardName) clearCardStylePref(legacyName);
              onStyleChanged?.();
            }}
            className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 border border-[var(--rt-border)] bg-[var(--rt-surface)] hover:border-[var(--rt-accent)] text-[var(--rt-text)] transition-colors cursor-pointer rounded-none flex items-center gap-1"
            title="Reset default art to standard MTGA print"
          >
            <span className="ms ms-ability-adventure text-[10px]" />
            <span>Reset Art</span>
          </button>
        ) : selPrinting?.set_code && selPrinting.collector_number ? (
          <button
            type="button"
            onClick={() => {
              setCardStylePref(primaryCardName, {
                setCode: selPrinting.set_code,
                collectorNumber: selPrinting.collector_number,
                grpId: selPrinting.grp_id || null,
              });
              onStyleChanged?.();
            }}
            className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 border border-[var(--rt-border)] bg-[var(--rt-surface)] hover:border-[var(--rt-accent)] text-[var(--rt-text)] transition-colors cursor-pointer rounded-none flex items-center gap-1"
            title="Set this printing as your persistent default art across all screens"
          >
            <span>Set as Default</span>
          </button>
        ) : null}
      </div>
      <CustomDropdown
        options={
          overlayPrintings.length === 0
            ? [
                {
                  value: '',
                  label: overlayPrintingsLoading ? 'Loading printings…' : 'No printings found',
                },
              ]
            : overlayPrintings.map((p) => {
                const base = p.set_name ? `${p.set_name} (${p.set_code})` : p.set_code;
                const hasAltTitle = Boolean(p.name && p.primary_name && p.name !== p.primary_name);
                return {
                  value: printingKey(p),
                  label: hasAltTitle ? `${base} — ${p.name}` : base,
                };
              })
        }
        value={overlaySelected ?? ''}
        onChange={(val) => {
          setOverlaySelected(val || null);
          setOverlayImgFailed(false);
          setOverlayImgTriedNamed(false);
        }}
        palette={palette}
      />
    </div>
  );
};

interface OwnedCopiesControlProps {
  isOpen: boolean;
  deckCardOverlay: any;
  selPrinting: any;
  overlayPrintings: any[];
  overlayStats: any;
  inspectorStats?: any;
  setOverlayStats: React.Dispatch<React.SetStateAction<any>>;
  setDeckCardOverlay: React.Dispatch<React.SetStateAction<any>>;
  onStyleChanged?: () => void;
  palette: any;
  compact?: boolean;
}

export const OwnedCopiesControl: React.FC<OwnedCopiesControlProps> = ({
  isOpen,
  deckCardOverlay,
  selPrinting,
  overlayPrintings,
  overlayStats,
  inspectorStats,
  setOverlayStats,
  setDeckCardOverlay,
  onStyleChanged,
  palette,
  compact = false,
}) => {
  const accentColor = 'var(--rt-accent)';
  const [ownershipLocked, setOwnershipLocked] = useState(false);
  const [ownershipError, setOwnershipError] = useState<string | null>(null);
  const [tooltipAnchor, setTooltipAnchor] = useState<{ x: number; y: number } | null>(null);
  const diamondsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const refreshAuthority = async () => {
      try {
        const authority = await invoke<string>('get_collection_sync_authority');
        if (!cancelled) setOwnershipLocked(authority === 'memory');
      } catch {
        if (!cancelled) setOwnershipLocked(false);
      }
    };
    refreshAuthority();
    const handleCollectionChange = () => refreshAuthority();
    window.addEventListener('rhystic-collection-updated', handleCollectionChange);
    return () => {
      cancelled = true;
      window.removeEventListener('rhystic-collection-updated', handleCollectionChange);
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) setOwnershipError(null);
  }, [isOpen, deckCardOverlay?.card?.grp_id]);

  const curOwned = overlayStats?.owned_count ?? deckCardOverlay?.card?.owned_count ?? 0;
  const ownedClamped = Math.max(0, Math.min(4, Number(curOwned) || 0));
  const copiesMissing = Math.max(0, 4 - ownedClamped);
  const wc = inspectorStats?.wildcard_help;
  const isBasicLand = Boolean(wc?.is_basic_land);
  const held = wc?.wildcards_held;
  const hasHeld = held !== null && held !== undefined;
  const enoughWildcards = hasHeld && Number(held) >= copiesMissing;
  const wildcardStatus = (() => {
    if (ownedClamped >= 4) {
      return { color: 'var(--rt-green)', text: '✓ Full playset owned' };
    }
    if (isBasicLand) {
      return { color: 'var(--rt-subtext)', text: 'Basic land — wildcards not required' };
    }
    if (!wc || !wc.rarity) {
      return { color: 'var(--rt-subtext)', text: 'Wildcard balance unavailable' };
    }
    if (hasHeld) {
      return enoughWildcards
        ? {
            color: 'var(--rt-green)',
            text: `✓ Enough ${wc.rarity} wildcards to craft a full playset`,
          }
        : {
            color: 'var(--rt-red)',
            text: `✗ Not enough ${wc.rarity} wildcards to craft a full playset`,
          };
    }
    return { color: 'var(--rt-subtext)', text: `${wc.rarity} wildcard balance unavailable` };
  })();

  const showWildcardTooltip = () => {
    const el = diamondsRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const width = 264;
    const left = Math.max(12, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 12));
    const top = Math.min(window.innerHeight - 132, r.bottom + 8);
    setTooltipAnchor({ x: left, y: top });
  };

  return (
    <>
    <div
      className={`border border-[var(--rt-border)] bg-[var(--rt-surface)] space-y-1.5 ${
        compact ? 'px-2 py-1.5' : 'px-2.5 py-2'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]">
          Owned Copies
        </span>
        <div
          ref={diamondsRef}
          className="flex items-center gap-1.5"
          onMouseEnter={showWildcardTooltip}
          onMouseLeave={() => setTooltipAnchor(null)}
        >
            {[1, 2, 3, 4].map((slot) => {
              const isFilled = slot <= curOwned;
              const diamond = (
                <span
                  className="inline-block w-3 h-3 rotate-45 border"
                  style={{
                    backgroundColor: isFilled ? accentColor : 'transparent',
                    borderColor: isFilled ? accentColor : 'var(--rt-subtext)',
                  }}
                />
              );
              if (ownershipLocked) {
                return (
                  <span key={slot} className="p-0.5 inline-flex" aria-label="Synchronized from live client">
                    {diamond}
                  </span>
                );
              }
              return (
                <button
                  key={slot}
                  type="button"
                  onClick={async () => {
                    setOwnershipError(null);
                    const newCount = slot === 1 && curOwned === 1 ? 0 : slot;
                    const targetGrp =
                      selPrinting?.grp_id || deckCardOverlay?.card?.grp_id || overlayPrintings[0]?.grp_id;
                    if (!targetGrp) return;
                    setOverlayStats((prev: any) =>
                      prev ? { ...prev, owned_count: newCount } : { owned_count: newCount }
                    );
                    setDeckCardOverlay((prev: any) =>
                      prev ? { ...prev, card: { ...prev.card, owned_count: newCount } } : prev
                    );
                    try {
                      await invoke('update_collection_card_count', {
                        grpId: targetGrp,
                        count: newCount,
                      });
                      onStyleChanged?.();
                      window.dispatchEvent(
                        new CustomEvent('rhystic-collection-updated', {
                          detail: { grpId: targetGrp, name: deckCardOverlay?.card?.name, count: newCount },
                        })
                      );
                    } catch (err) {
                      setOverlayStats((prev: any) =>
                        prev ? { ...prev, owned_count: curOwned } : { owned_count: curOwned }
                      );
                      setDeckCardOverlay((prev: any) =>
                        prev ? { ...prev, card: { ...prev.card, owned_count: curOwned } } : prev
                      );
                      const msg = typeof err === 'string' ? err : (err as any)?.message || String(err);
                      setOwnershipError(msg);
                      if (msg.toLowerCase().includes('locked')) setOwnershipLocked(true);
                      console.error('Failed to update card ownership:', err);
                    }
                  }}
                  className="p-0.5 cursor-pointer rounded-none transition-colors hover:brightness-110"
                  aria-label={ownershipLocked ? 'Synchronized from live client' : `Set ${slot} copy owned`}
                >
                  {diamond}
                </button>
              );
            })}
          </div>
        </div>
      {ownershipError && !ownershipLocked && (
        <p className="text-[10px] font-mono pt-0.5 leading-snug break-words" style={{ color: 'var(--rt-red)' }}>
          {ownershipError}
        </p>
      )}
    </div>
    {tooltipAnchor &&
      createPortal(
        <div
          className="pointer-events-none fixed z-[9999] w-[264px] max-w-[calc(100vw-24px)] border border-[var(--rt-border)] bg-[var(--rt-mantle)] shadow-2xl p-2.5 space-y-1.5"
          style={{ left: tooltipAnchor.x, top: tooltipAnchor.y, color: 'var(--rt-text)' }}
          role="tooltip"
        >
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider">
            <span className="text-[var(--rt-subtext)]">Owned Copies</span>
            <span className="text-[var(--rt-text)] tabular-nums">{ownedClamped} / 4</span>
          </div>
          {copiesMissing > 0 && !isBasicLand && wc?.rarity && (
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
              <span className="text-[var(--rt-subtext)]">Wildcards held</span>
              <span className="text-[var(--rt-text)] tabular-nums">
                {hasHeld ? `${held} ${wc.rarity}` : '—'}
              </span>
            </div>
          )}
          {copiesMissing > 0 && !isBasicLand && wc?.rarity && (
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
              <span className="text-[var(--rt-subtext)]">Playset needs</span>
              <span className="text-[var(--rt-text)] tabular-nums">
                {copiesMissing} {wc.rarity}
              </span>
            </div>
          )}
          <p className="text-[10px] font-mono leading-snug" style={{ color: wildcardStatus.color }}>
            {wildcardStatus.text}
          </p>
          {ownershipLocked && (
            <p className="text-[9px] font-mono text-[var(--rt-subtext)]">
              Synchronized from live client
            </p>
          )}
        </div>,
        document.body
      )}
    </>
  );
};

interface CardAchievementsProps {
  overlayStats: any;
  onOpenTrophyCase: () => void;
  compact?: boolean;
}

export const CardAchievements: React.FC<CardAchievementsProps> = ({
  overlayStats,
  onOpenTrophyCase,
  compact = false,
}) => {
  const aggregatedAchievements = useMemo(() => {
    if (!overlayStats?.lifetime_titles) return [];
    const map = new Map<
      string,
      { title: string; highestTier: AchievementTier; totalCount: number; achievedAt?: string }
    >();
    const tierRank: Record<AchievementTier, number> = {
      legendary: 6,
      platinum: 5,
      gold: 4,
      silver: 3,
      bronze: 2,
      iron: 1,
    };

    for (const [rawTitle, val] of Object.entries(overlayStats.lifetime_titles)) {
      const cleanTitle = cleanAchievementTitle(rawTitle);
      const explicitTier = extractTierFromTitle(rawTitle);
      const objTier =
        typeof val === 'object' && (val as any)?.tier
          ? ((val as any).tier.toLowerCase() as AchievementTier)
          : undefined;
      const tier: AchievementTier = explicitTier || objTier || 'bronze';
      const count =
        typeof val === 'number'
          ? val
          : typeof val === 'object' && (val as any)?.count
          ? (val as any).count
          : 1;
      const achievedAt = typeof val === 'object' ? (val as any)?.achieved_at : undefined;

      const existing = map.get(cleanTitle);
      if (!existing) {
        map.set(cleanTitle, { title: cleanTitle, highestTier: tier, totalCount: count, achievedAt });
      } else {
        existing.totalCount += count;
        if ((tierRank[tier] || 1) > (tierRank[existing.highestTier] || 1)) {
          existing.highestTier = tier;
          if (achievedAt) existing.achievedAt = achievedAt;
        } else if (!existing.achievedAt && achievedAt) {
          existing.achievedAt = achievedAt;
        }
      }
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        (tierRank[b.highestTier] || 0) - (tierRank[a.highestTier] || 0) ||
        b.totalCount - a.totalCount ||
        a.title.localeCompare(b.title)
    );
  }, [overlayStats?.lifetime_titles]);

  if (aggregatedAchievements.length === 0) return null;
  // Card Inspector shows a single row of the five strongest achievements;
  // the rest remain available through View All / Trophy Case.
  const visibleAchievements = aggregatedAchievements.slice(0, 4);

  return (
    <div
      className={
        compact
          ? 'space-y-1.5'
          : 'border-t border-[var(--rt-border)] pt-3 space-y-2'
      }
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]">
          Card Achievements
        </p>
        <button
          type="button"
          onClick={onOpenTrophyCase}
          className="text-[10px] font-mono uppercase tracking-wider cursor-pointer text-[var(--rt-subtext)] hover:text-[var(--rt-text)] flex items-center gap-1"
        >
          <span>View All →</span>
        </button>
      </div>
      <div
        className={
          compact
            ? 'flex items-center gap-2 flex-wrap'
            : 'grid grid-cols-4 gap-x-1.5 gap-y-2 items-start'
        }
      >
        {visibleAchievements.map((ach) => (
          <div
            key={ach.title}
            className={
              compact
                ? 'cursor-pointer flex items-center gap-1.5'
                : 'cursor-pointer flex items-center justify-center min-w-0 w-full'
            }
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('rhystic-open-achievement', {
                  detail: { name: ach.title },
                })
              );
            }}
            title={`${ach.title} (${ach.highestTier.toUpperCase()}) — ${ach.totalCount}× · Click to inspect`}
          >
            <AchievementBadge
              title={ach.title}
              tier={ach.highestTier}
              count={ach.totalCount}
              size={compact ? 'sm' : 'card'}
              className={compact ? undefined : 'w-full'}
              showTitle={false}
              showCount={false}
            />
            {compact && (
              <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-text)]">
                {ach.title}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

interface CardColumnProps {
  isOpen: boolean;
  deckCardOverlay: any;
  palette: any;
  overlayPrintings: any[];
  overlayPrintingsLoading: boolean;
  overlaySelected: string | null;
  setOverlaySelected: (val: string | null) => void;
  cardName: string;
  primaryCardName: string;
  displayCardName: string;
  selPrinting: any;
  overlayStats: any;
  inspectorStats: any;
  setOverlayStats: React.Dispatch<React.SetStateAction<any>>;
  setDeckCardOverlay: React.Dispatch<React.SetStateAction<any>>;
  onStyleChanged?: () => void;
  onOpenTrophyCase: () => void;
}

export const CardColumn: React.FC<CardColumnProps> = ({
  isOpen,
  deckCardOverlay,
  palette,
  overlayPrintings,
  overlayPrintingsLoading,
  overlaySelected,
  setOverlaySelected,
  cardName,
  primaryCardName,
  displayCardName,
  selPrinting,
  overlayStats,
  inspectorStats,
  setOverlayStats,
  setDeckCardOverlay,
  onStyleChanged,
  onOpenTrophyCase,
}) => {
  const isTokenCard =
    /token/i.test(
      String(selPrinting?.card_type || deckCardOverlay?.card?.card_type || '')
    ) ||
    Number(selPrinting?.rarity ?? deckCardOverlay?.card?.rarity) === 0;

  return (
    <div className="flex flex-col gap-3">
      <CardArtwork
        deckCardOverlay={deckCardOverlay}
        selPrinting={selPrinting}
        primaryCardName={primaryCardName}
        displayCardName={displayCardName}
      />
      <CardStyleSetControl
        isOpen={isOpen}
        deckCardOverlay={deckCardOverlay}
        palette={palette}
        overlayPrintings={overlayPrintings}
        overlayPrintingsLoading={overlayPrintingsLoading}
        overlaySelected={overlaySelected}
        setOverlaySelected={setOverlaySelected}
        cardName={cardName}
        primaryCardName={primaryCardName}
        selPrinting={selPrinting}
        onStyleChanged={onStyleChanged}
      />
      {!isTokenCard && (
        <OwnedCopiesControl
          isOpen={isOpen}
          deckCardOverlay={deckCardOverlay}
          selPrinting={selPrinting}
          overlayPrintings={overlayPrintings}
          overlayStats={overlayStats}
          inspectorStats={inspectorStats}
          setOverlayStats={setOverlayStats}
          setDeckCardOverlay={setDeckCardOverlay}
          onStyleChanged={onStyleChanged}
          palette={palette}
        />
      )}
      <CardAchievements overlayStats={overlayStats} onOpenTrophyCase={onOpenTrophyCase} />
    </div>
  );
};
