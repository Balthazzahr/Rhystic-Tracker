import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke, convertFileSrc } from '@tauri-apps/api/core';
import { RefreshCw, Sparkles, Palette, User, PawPrint, Layers, MessageSquare, Tag, ChevronLeft, ChevronRight, Check, X } from 'lucide-react';
import { GlassSearchInput } from './common';
import { CardImage } from './CardImage';
import { getCachedAvatarUrl, resolveAvatarCharacterName } from '../utils/avatarImageCache';

interface CosmeticItem {
  kind: string;
  item_id: string;
  art_id: number | null;
  variant: string | null;
  name: string | null;
  category: string | null;
  loc_key: string | null;
  explicit_grp_ids: number[];
  acquisition_flags: number;
  source: string;
  first_seen_at: string;
  last_seen_at: string;
  card_name: string | null;
  display_name?: string | null;
  subtitle?: string | null;
  owned?: boolean;
  is_sticker?: boolean;
  released_at?: string | null;
  style_set_code?: string | null;
  style_collector_number?: string | null;
}

interface CosmeticUnlock {
  id: number;
  kind: string;
  item_id: string;
  name: string | null;
  unlocked_at: string;
  source: string;
}

interface Equipped {
  avatar: string | null;
  card_back: string | null;
  pet: string | null;
  title: string | null;
  emotes: string[];
}

interface CosmeticsResponse {
  items: CosmeticItem[];
  unlocks: CosmeticUnlock[];
  equipped: Equipped;
}

export interface CosmeticFocusTarget {
  kind: string;
  item_id: string;
  name?: string | null;
  art_id?: number | null;
  variant?: string | null;
  token?: number;
}

interface CosmeticsPanelProps {
  palette: any;
  focus?: CosmeticFocusTarget | null;
}

const KIND_ORDER = ['overview', 'sleeve', 'avatar', 'pet', 'title', 'sticker', 'emote', 'style'];

const KIND_INFO: Record<string, { label: string; short: string; icon: React.ReactNode }> = {
  overview: { label: 'Overview', short: 'EQUIPPED', icon: <Sparkles className="w-5 h-5" /> },
  style: { label: 'Card Styles', short: 'STYLE', icon: <Palette className="w-5 h-5" /> },
  avatar: { label: 'Avatars', short: 'AVATAR', icon: <User className="w-5 h-5" /> },
  pet: { label: 'Pets', short: 'PET', icon: <PawPrint className="w-5 h-5" /> },
  sleeve: { label: 'Sleeves', short: 'SLEEVE', icon: <Layers className="w-5 h-5" /> },
  title: { label: 'Titles', short: 'TITLE', icon: <Tag className="w-5 h-5" /> },
  sticker: { label: 'Stickers', short: 'STICKER', icon: <Sparkles className="w-5 h-5" /> },
  emote: { label: 'Emotes', short: 'EMOTE', icon: <MessageSquare className="w-5 h-5" /> },
};

const FLAG_BITS: Array<[number, string]> = [
  [1, 'Login'],
  [2, 'Event'],
  [4, 'Code'],
  [8, 'Mastery'],
  [16, 'Season'],
  [32, 'Renewal'],
  [64, 'Achievement'],
];

function flagLabels(flags: number): string[] {
  return FLAG_BITS.filter(([bit]) => (flags & bit) !== 0).map(([, label]) => label);
}

function isOwned(item: CosmeticItem): boolean {
  return item.owned !== false;
}

function isStickerItem(item: CosmeticItem): boolean {
  if (item.kind !== 'emote') return false;
  if (item.is_sticker != null) return item.is_sticker;
  const id = item.item_id.toLowerCase();
  const cat = (item.category || '').toLowerCase();
  const sub = (item.subtitle || '').toLowerCase();
  return (
    id.startsWith('sticker_') ||
    id.startsWith('achievements_') ||
    id.includes(':sticker:') ||
    cat.includes('sticker') ||
    sub.includes('sticker')
  );
}

function effectiveKind(item: CosmeticItem): string {
  if (item.kind === 'emote') return isStickerItem(item) ? 'sticker' : 'emote';
  return item.kind;
}

function matchesKind(item: CosmeticItem, kindFilter: string): boolean {
  return effectiveKind(item) === kindFilter;
}

function isParallaxVariant(variant?: string | null): boolean {
  const v = (variant || '').toUpperCase();
  return v === 'DA' || v === 'OM1_DA' || v === 'DA_AA' || v.includes('_DA');
}

function fallbackDisplayName(item: CosmeticItem): string {
  if (item.kind === 'avatar') {
    const resolved = resolveAvatarCharacterName(item.item_id);
    if (resolved) return resolved;
  }
  if (item.kind === 'style' && item.card_name) return item.card_name;
  const base = item.item_id
    .replace(/^catalog:(pet|title|emote|sticker):/, '')
    .replace(/^Avatar_(Basic_|Portrait_|Standard_)?/, '')
    .replace(/^Card[Bb]ack_/, '')
    .replace(/^Phrase_Basic_/, '')
    .replace(/^Phrase_/, '')
    .replace(/^Sticker_/, '')
    .replace(/^Title_/, '')
    .replace(/[_.]/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
  return base || item.item_id;
}

function displayNameOf(item: CosmeticItem): string {
  const name = item.display_name;
  if (name && !name.trim().startsWith('$')) return name;
  return fallbackDisplayName(item);
}

function formatReleaseDate(iso?: string | null): string | null {
  if (!iso) return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed.length === 10 ? `${trimmed}T00:00:00Z` : trimmed);
  if (Number.isNaN(d.getTime())) return trimmed;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

const AvatarArt: React.FC<{ avatarId: string; name: string }> = ({ avatarId, name }) => {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    getCachedAvatarUrl(avatarId).then((url) => {
      if (!cancelled && url) setSrc(url);
    });
    return () => {
      cancelled = true;
    };
  }, [avatarId]);
  if (!src) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-neutral-900 text-neutral-500">
        <User className="w-12 h-12 opacity-40" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={name}
      loading="lazy"
      draggable={false}
      className="w-full h-full object-contain p-2"
      style={{ objectPosition: 'center center' }}
    />
  );
};

const OwnedBadge: React.FC<{ owned: boolean }> = ({ owned }) => (
  <span
    className={`flex items-center gap-1 text-[8px] font-mono font-bold uppercase tracking-wider ${
      owned ? 'text-emerald-400/90' : 'text-neutral-500'
    }`}
  >
    {owned && <Check className="w-2.5 h-2.5" />} {owned ? 'Owned' : 'Not Owned'}
  </span>
);

const EquippedBadge: React.FC = () => (
  <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 bg-amber-500/90 border border-amber-300/60 text-[8px] font-mono font-black uppercase tracking-wider text-neutral-950 z-10">
    Equipped
  </span>
);

const KindBadge: React.FC<{ shortLabel: string; extra?: string }> = ({ shortLabel, extra }) => (
  <span className="absolute top-1.5 left-1.5 z-10 flex items-center gap-1">
    <span className="px-1.5 py-0.5 bg-neutral-950/90 border border-white/15 text-[8px] font-mono font-bold uppercase tracking-wider text-neutral-300">
      {shortLabel}
    </span>
    {extra && (
      <span className={`px-1.5 py-0.5 border text-[8px] font-mono font-bold uppercase tracking-wider ${
        extra === 'PARALLAX'
          ? 'bg-amber-500/15 border-amber-400/40 text-amber-300'
          : 'bg-neutral-950/90 border-white/15 text-neutral-400'
      }`}>
        {extra}
      </span>
    )}
  </span>
);

const StyleArt: React.FC<{
  item: CosmeticItem;
  name: string;
  styleUrl?: string;
  parallax: boolean;
}> = ({ item, name, styleUrl, parallax }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [styleUrl]);
  const imgClass = `w-full h-full object-cover transition-transform duration-700 ease-out ${
    parallax ? 'group-hover:scale-[1.12] group-hover:translate-x-1.5' : 'group-hover:scale-[1.04]'
  }`;
  if (styleUrl && !failed) {
    return (
      <img
        src={styleUrl}
        alt={name}
        loading="lazy"
        draggable={false}
        className={imgClass}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <CardImage
      name={item.card_name || name}
      version="art_crop"
      printing={{ setCode: item.style_set_code, collectorNumber: item.style_collector_number }}
      alt={name}
      className={imgClass}
    />
  );
};

const StyleTile: React.FC<{
  item: CosmeticItem;
  equipped: boolean;
  styleUrl?: string;
  onPreview?: () => void;
}> = ({ item, equipped, styleUrl, onPreview }) => {
  const name = displayNameOf(item);
  const parallax = isParallaxVariant(item.variant);
  const variant = (item.variant || '').toUpperCase();
  const flags = flagLabels(item.acquisition_flags);
  return (
    <div
      onClick={onPreview}
      className={`group border ${equipped ? 'border-amber-400/70' : 'border-white/10 hover:border-white/30'} bg-neutral-950 flex flex-col min-w-0 overflow-hidden rounded-none cursor-pointer transition-colors`}
      title={`${name} · ${item.item_id}`}
    >
      <div className="relative w-full aspect-[16/10] bg-neutral-900 overflow-hidden shrink-0">
        <StyleArt item={item} name={name} styleUrl={styleUrl} parallax={parallax} />
        {parallax && (
          <div className="absolute inset-0 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-tr from-transparent via-white/10 to-transparent" />
        )}
        <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-neutral-950 to-transparent pointer-events-none" />
        <KindBadge shortLabel="STYLE" extra={parallax ? 'PARALLAX' : variant || 'ALT'} />
        {equipped && <EquippedBadge />}
      </div>
      <div className="p-2.5 flex-1 flex flex-col min-w-0">
        <span className="text-[12px] font-sans font-semibold text-white leading-tight line-clamp-2" title={name}>
          {name}
        </span>
        <div className="text-[9px] font-mono text-neutral-500 truncate mt-0.5">
          {parallax ? 'Parallax / Dynamic Art' : 'Alternate Art Style'}
          {variant ? ` · ${variant}` : ''}
        </div>
        <div className="mt-auto pt-2 flex items-center justify-between gap-1.5">
          <OwnedBadge owned={isOwned(item)} />
          {flags.length > 0 && <span className="text-[8px] font-mono text-neutral-600 truncate">{flags.join(' · ')}</span>}
        </div>
      </div>
    </div>
  );
};

const AvatarTile: React.FC<{ item: CosmeticItem; equipped: boolean; onPreview?: () => void }> = ({ item, equipped, onPreview }) => {
  const name = displayNameOf(item);
  const owned = isOwned(item);
  const flags = flagLabels(item.acquisition_flags);
  return (
    <div
      onClick={onPreview}
      className={`border ${equipped ? 'border-amber-400/70' : 'border-white/10 hover:border-white/30'} bg-neutral-950 flex flex-col min-w-0 overflow-hidden rounded-none cursor-pointer transition-colors ${
        owned ? '' : 'opacity-40'
      }`}
      title={`${name} · ${item.item_id}`}
    >
      <div className="relative w-full aspect-[4/3] bg-gradient-to-b from-neutral-900 via-neutral-950 to-neutral-900 overflow-hidden shrink-0 flex items-center justify-center">
        <AvatarArt avatarId={item.item_id} name={name} />
        <KindBadge shortLabel="AVATAR" />
        {equipped && <EquippedBadge />}
      </div>
      <div className="p-2.5 flex-1 flex flex-col min-w-0">
        <span className={`text-[12px] font-sans font-semibold leading-tight line-clamp-2 ${owned ? 'text-white' : 'text-neutral-400'}`} title={name}>
          {name}
        </span>
        <div className="text-[9px] font-mono text-neutral-500 truncate mt-0.5">Avatar</div>
        <div className="mt-auto pt-2 flex items-center justify-between gap-1.5">
          <OwnedBadge owned={owned} />
          {flags.length > 0 && <span className="text-[8px] font-mono text-neutral-600 truncate">{flags.join(' · ')}</span>}
        </div>
      </div>
    </div>
  );
};

const normCosmeticKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

const resolveCosmeticThumbUrl = (
  assetIndex: { base_dir: string; index: { sleeves: Record<string, string>; pets: Record<string, string>; emotes: Record<string, string> } } | null,
  item: CosmeticItem
): string | null => {
  if (!assetIndex || !assetIndex.base_dir) return null;
  const bucket =
    item.kind === 'sleeve'
      ? assetIndex.index.sleeves
      : item.kind === 'pet'
        ? assetIndex.index.pets
        : item.kind === 'emote'
          ? assetIndex.index.emotes
          : null;
  if (!bucket) return null;
  const rawCandidates = [
    item.item_id,
    item.item_id.replace(/^catalog:(pet|title|emote|sticker|sleeve):/i, ''),
    item.name || '',
    displayNameOf(item),
    item.item_id.split('.')[0] || '',
  ].filter(Boolean);

  // For numeric CardBack_<SET>_<art_id> sleeves, also check the extracted <art_id>
  if (item.kind === 'sleeve') {
    const mArt = item.item_id.match(/_(\d{5,7})$/);
    if (mArt) {
      rawCandidates.push(mArt[1], `art_${mArt[1]}`);
    }
    if (item.art_id != null) {
      rawCandidates.push(String(item.art_id), `art_${item.art_id}`);
    }
  }

  // For stickers/emotes, also strip Sticker_ / Achievements_ and optional set prefix
  if (item.kind === 'emote') {
    const stripped = item.item_id
      .replace(/^catalog:(emote|sticker):/i, '')
      .replace(/^(Sticker|Achievements|Emote|Phrase)_/i, '');
    if (stripped && stripped !== item.item_id) rawCandidates.push(stripped);
    const noSet = stripped.replace(/^[A-Za-z0-9]{2,4}_/, '');
    if (noSet && noSet !== stripped) rawCandidates.push(noSet);
  }

  for (const raw of rawCandidates) {
    const low = raw.toLowerCase();
    const norm = normCosmeticKey(raw);
    const rel = bucket[low] || bucket[norm];
    if (rel) {
      return convertFileSrc(`${assetIndex.base_dir.replace(/\/+$/, '')}/${rel}`);
    }
  }

  // Substring fallback for Stickers (e.g. Sticker_MID_Teferi -> midteferiyesno, Sticker_MSH_DoomBots_Multiply -> doombots)
  if (item.kind === 'emote' && isStickerItem(item)) {
    const cleanNorms = rawCandidates
      .map((r) => normCosmeticKey(r.replace(/^(Sticker|Achievements|Emote)_/i, '')))
      .filter((n) => n.length >= 5);
    for (const needle of cleanNorms) {
      for (const [k, rel] of Object.entries(bucket)) {
        if (k.length >= 5 && (k.includes(needle) || needle.includes(k))) {
          return convertFileSrc(`${assetIndex.base_dir.replace(/\/+$/, '')}/${rel}`);
        }
      }
    }
  }

  // Token fallback for Sleeves (e.g. CardBack_M20_Chandra -> cardback_m20_basic_chandra, skipping _n/_s/_util normal maps)
  if (item.kind === 'sleeve') {
    const setMatch = item.item_id.match(/^CardBack_([A-Za-z0-9]{2,5})_/i);
    const setToken = setMatch ? setMatch[1].toLowerCase() : '';
    const stopWords = new Set(['cardback', 'sleeve', 'basic', 'exquisite', 'the', 'and', 'of', 'to', 'in', 'a', 'for']);
    const nameTokens = `${item.item_id} ${displayNameOf(item)}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 4 && !stopWords.has(t) && !/^\d+$/.test(t));
    if (setToken && nameTokens.length > 0) {
      for (const [k, rel] of Object.entries(bucket)) {
        if (/_(n|s|e|util|mask|decal|fx|glow)\.png$/i.test(rel)) continue;
        if (k.includes(setToken) && nameTokens.every((t) => k.includes(t))) {
          return convertFileSrc(`${assetIndex.base_dir.replace(/\/+$/, '')}/${rel}`);
        }
      }
    }
  }

  // Best-effort set-code prefix fallback for Pets (e.g. BLB_Mastery.Level1 -> icon_pet_blb_*)
  if (item.kind === 'pet') {
    const setPrefix = (item.item_id.split('_')[0] || '').toLowerCase();
    if (setPrefix.length >= 2 && setPrefix.length <= 4) {
      for (const [k, rel] of Object.entries(bucket)) {
        if (k.startsWith(`${setPrefix}_`) || k.startsWith(`icon_pet_${setPrefix}_`)) {
          return convertFileSrc(`${assetIndex.base_dir.replace(/\/+$/, '')}/${rel}`);
        }
      }
    }
  }
  return null;
};

const MediaCard: React.FC<{ item: CosmeticItem; equipped: boolean; accent: string; thumbUrl?: string | null; onPreview?: () => void }> = ({ item, equipped, accent, thumbUrl, onPreview }) => {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [thumbUrl]);
  const info = KIND_INFO[item.kind] || { label: item.kind, short: item.kind, icon: <Sparkles className="w-5 h-5" /> };
  const name = displayNameOf(item);
  const owned = isOwned(item);
  const date = formatReleaseDate(item.released_at);
  const Icon = item.kind === 'pet' ? PawPrint : Layers;
  const isSleeve = item.kind === 'sleeve';
  const showImg = Boolean(thumbUrl && !imgFailed);
  return (
    <div
      onClick={onPreview}
      className={`border ${equipped ? 'border-amber-400/60' : 'border-white/10 hover:border-white/30'} bg-neutral-950 p-3 flex flex-col gap-2.5 min-w-0 rounded-none cursor-pointer transition-colors ${
        owned ? '' : 'opacity-40'
      }`}
      title={item.item_id}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div
          className={`${isSleeve ? 'w-16 aspect-[5/7]' : 'w-16 h-16'} ${showImg ? '' : 'border border-white/10 bg-neutral-900'} flex items-center justify-center shrink-0 overflow-hidden`}
          style={{ color: owned ? accent : '#9CA3AF' }}
        >
          {showImg ? (
            <img
              src={thumbUrl!}
              alt={name}
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
              className={`w-full h-full ${isSleeve ? 'object-fill' : 'object-contain p-0.5'}`}
            />
          ) : (
            <Icon className="w-7 h-7" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className={`text-[13px] font-sans font-semibold leading-tight line-clamp-2 ${owned ? 'text-white' : 'text-neutral-400'}`} title={name}>
            {name}
          </div>
          <div className="text-[9px] font-mono text-neutral-500 truncate mt-1">
            {item.subtitle || item.variant || info.label}
          </div>
          <div className="text-[9px] font-mono text-neutral-400 mt-1 truncate">
            {date ? `Released ${date}` : 'Release date unavailable'}
          </div>
        </div>
      </div>
      <div className="mt-auto pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2">
        <OwnedBadge owned={owned} />
        {equipped && (
          <span className="px-1.5 py-0.5 bg-amber-500/90 border border-amber-300/60 text-[8px] font-mono font-black uppercase tracking-wider text-neutral-950">
            Equipped
          </span>
        )}
      </div>
    </div>
  );
};

const TITLE_PLAQUE_PATH =
  'M 14 97 H 610 Q 622 97 622 86 V 58 L 618 52 C 621 43 621 24 600 9 Q 570 24 538 23 Q 531 10 518 6 Q 482 23 455 23 L 375 9 L 369 14 Q 312 -8 255 14 L 249 9 L 169 23 Q 142 23 106 6 Q 93 10 86 23 Q 54 24 24 9 C 3 24 3 43 6 52 L 2 58 V 86 Q 2 97 14 97 Z';

const ShowcaseAvatarHero: React.FC<{ avatarId: string | null; name: string }> = ({ avatarId, name }) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!avatarId) {
      setUrl(null);
      return;
    }
    getCachedAvatarUrl(avatarId).then((u) => {
      if (alive) setUrl(u);
    });
    return () => {
      alive = false;
    };
  }, [avatarId]);
  if (!url) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 text-neutral-500">
        <div className="w-36 h-36 border border-white/10 bg-neutral-900/80 flex items-center justify-center">
          <User className="w-16 h-16 opacity-40" />
        </div>
        <span className="text-xs font-mono uppercase tracking-wider text-neutral-500">
          {avatarId ? 'Avatar Preview Unavailable' : 'No Avatar Equipped'}
        </span>
      </div>
    );
  }
  return (
    <img
      src={url}
      alt={name}
      className="max-h-full max-w-full w-auto h-full object-contain object-center select-none"
    />
  );
};

const ShowcaseThumb: React.FC<{
  url: string | null;
  alt: string;
  variant: 'pet' | 'sleeve';
}> = ({ url, alt, variant }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [url]);
  if (!url || failed) {
    return (
      <div
        className={`border border-dashed border-white/15 bg-neutral-900/70 flex flex-col items-center justify-center gap-2 text-neutral-500 ${
          variant === 'sleeve' ? 'w-32 h-44' : 'w-36 h-36'
        }`}
      >
        {variant === 'pet' ? <PawPrint className="w-10 h-10 opacity-40" /> : <Layers className="w-10 h-10 opacity-40" />}
        <span className="text-[9px] font-mono uppercase tracking-wider text-neutral-500 px-2 text-center">
          Preview Unavailable
        </span>
      </div>
    );
  }
  return variant === 'sleeve' ? (
    <img
      src={url}
      alt={alt}
      onError={() => setFailed(true)}
      className="h-full max-h-[340px] aspect-[5/7] object-fill"
    />
  ) : (
    <img
      src={url}
      alt={alt}
      onError={() => setFailed(true)}
      className="h-full max-h-[340px] max-w-[340px] w-auto object-contain"
    />
  );
};

const TitleTile: React.FC<{ item: CosmeticItem; equipped: boolean }> = ({ item, equipped }) => {
  const name = displayNameOf(item);
  const owned = isOwned(item);
  const gradId = `title-plaque-grad-${item.item_id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const stroke = owned ? '#EAE5D8' : '#7A766E';
  const plaquePath = TITLE_PLAQUE_PATH;
  return (
    <div
      className={`group border ${equipped ? 'border-amber-400/70' : 'border-white/10'} bg-neutral-950 p-2.5 flex flex-col gap-2 min-w-0 relative rounded-none ${
        owned ? '' : 'opacity-40'
      }`}
      title={item.item_id}
    >
      <div className="relative flex items-center justify-center min-h-[68px] px-7 pt-4 pb-2.5 overflow-hidden">
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 624 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            {/* Dark-to-light vertical gradient (bottom to top) for subtle texture & lighting */}
            <linearGradient id={gradId} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor={owned ? '#09090B' : '#09090B'} />
              <stop offset="52%" stopColor={owned ? '#18181D' : '#121215'} />
              <stop offset="86%" stopColor={owned ? '#2A2930' : '#1B1B1F'} />
              <stop offset="100%" stopColor={owned ? '#3A3840' : '#242429'} />
            </linearGradient>
          </defs>
          <path
            d={plaquePath}
            fill={`url(#${gradId})`}
            stroke={stroke}
            strokeWidth="2.2"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <span
          className={`relative z-10 font-display font-bold uppercase tracking-[0.16em] text-center leading-tight text-[15px] sm:text-base ${
            owned ? 'text-[#F5F1E6]' : 'text-neutral-400'
          }`}
        >
          {name}
        </span>
        {equipped && <EquippedBadge />}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[9px] font-mono text-neutral-500 truncate">{item.subtitle || 'Player Title'}</span>
        <OwnedBadge owned={owned} />
      </div>
    </div>
  );
};

const EmoteTile: React.FC<{ item: CosmeticItem; equipped: boolean }> = ({ item, equipped }) => {
  const name = displayNameOf(item);
  const owned = isOwned(item);
  return (
    <div
      className={`border ${equipped ? 'border-amber-400/70' : 'border-white/10'} bg-neutral-950 p-2.5 flex flex-col min-w-0 relative rounded-none ${
        owned ? '' : 'opacity-40'
      }`}
      title={`${name} · ${item.item_id}`}
    >
      <div className="relative flex-1 min-h-[96px] flex items-center justify-center px-2 py-3">
        <div className="relative max-w-full px-3.5 py-2.5 rounded-none border border-white/20 bg-neutral-900">
          <span className="absolute -bottom-1.5 left-4 w-3 h-3 rotate-45 border-b border-r border-white/20 bg-neutral-900" />
          {equipped && (
            <span className="absolute -top-2 right-1.5 px-1 py-0.5 bg-amber-500/90 border border-amber-300/60 text-[7px] font-mono font-black uppercase tracking-wider text-neutral-950">
              Equipped
            </span>
          )}
          <div className={`font-sans leading-snug text-sm sm:text-[15px] font-semibold text-white line-clamp-4 ${owned ? '' : 'opacity-70'}`}>
            {name}
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="text-[8px] font-mono text-neutral-600 truncate">{item.subtitle || 'Phrase Emote'}</span>
        <OwnedBadge owned={owned} />
      </div>
    </div>
  );
};

const StickerTile: React.FC<{ item: CosmeticItem; equipped: boolean; thumbUrl?: string | null; onPreview?: () => void }> = ({ item, equipped, thumbUrl, onPreview }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const name = displayNameOf(item);
  const owned = isOwned(item);
  const showImg = Boolean(thumbUrl && !imgFailed);
  return (
    <div
      onClick={onPreview}
      className={`border ${equipped ? 'border-amber-400/70' : 'border-white/10 hover:border-white/30'} bg-neutral-950 p-2.5 flex flex-col min-w-0 relative rounded-none cursor-pointer transition-colors ${
        owned ? '' : 'opacity-40'
      }`}
      title={`${name} · ${item.item_id}`}
    >
      <div className="relative flex-1 min-h-[120px] flex flex-col items-center justify-center gap-2.5 px-3 py-3">
        {showImg ? (
          <img
            src={thumbUrl!}
            alt={name}
            loading="lazy"
            decoding="async"
            onError={() => setImgFailed(true)}
            className="w-24 h-24 object-contain shrink-0"
          />
        ) : (
          <div className="w-20 h-20 flex items-center justify-center text-neutral-600">
            <Sparkles className="w-8 h-8 opacity-40" />
          </div>
        )}
        <div className={`font-sans font-semibold text-center leading-tight text-[13px] line-clamp-2 ${owned ? 'text-white' : 'text-neutral-400'}`}>
          {name}
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="text-[8px] font-mono text-neutral-500 truncate">{item.subtitle || 'Sticker Emote'}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          {equipped && (
            <span className="px-1 py-0.5 bg-amber-500/90 border border-amber-300/60 text-[7px] font-mono font-black uppercase tracking-wider text-neutral-950">
              Equipped
            </span>
          )}
          <OwnedBadge owned={owned} />
        </div>
      </div>
    </div>
  );
};

const CosmeticPreviewModal: React.FC<{
  item: CosmeticItem;
  equipped: boolean;
  thumbUrl?: string | null;
  styleUrl?: string;
  onClose: () => void;
}> = ({ item, equipped, thumbUrl, styleUrl, onClose }) => {
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
    if (item.kind === 'avatar') {
      let cancelled = false;
      getCachedAvatarUrl(item.item_id).then((url) => {
        if (!cancelled) setAvatarUrl(url);
      });
      return () => {
        cancelled = true;
      };
    }
    setAvatarUrl(null);
  }, [item]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const name = displayNameOf(item);
  const owned = isOwned(item);
  const date = formatReleaseDate(item.released_at);
  const ek = effectiveKind(item);
  const kindLabel = KIND_INFO[ek]?.label || item.kind;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/75 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="bg-neutral-950 border border-white/20 shadow-2xl rounded-none max-w-[85vw] max-h-[88vh] flex flex-col overflow-hidden min-w-[340px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-4 bg-neutral-900/60">
          <div className="min-w-0">
            <div className="text-sm font-display font-bold uppercase tracking-wider text-white truncate">
              {name}
            </div>
            <div className="text-[10px] font-mono text-neutral-400 uppercase tracking-wider mt-0.5 flex items-center gap-2">
              <span>{kindLabel}</span>
              {date && <span>· Released {date}</span>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center border border-white/15 bg-white/[0.04] hover:bg-white/[0.12] text-neutral-300 hover:text-white cursor-pointer rounded-none shrink-0"
            title="Close preview (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 flex items-center justify-center bg-neutral-950/90 min-h-[280px] overflow-hidden">
          {item.kind === 'sleeve' ? (
            thumbUrl && !imgFailed ? (
              <img
                src={thumbUrl}
                alt={name}
                onError={() => setImgFailed(true)}
                className="h-[420px] max-h-[62vh] aspect-[5/7] object-fill"
              />
            ) : (
              <div className="w-48 aspect-[5/7] border border-dashed border-white/15 flex flex-col items-center justify-center gap-2 text-neutral-500">
                <Layers className="w-10 h-10 opacity-40" />
                <span className="text-[10px] font-mono uppercase">Preview Unavailable</span>
              </div>
            )
          ) : item.kind === 'avatar' ? (
            avatarUrl ? (
              <img
                src={avatarUrl}
                alt={name}
                className="max-h-[62vh] max-w-[70vw] min-h-[260px] w-auto h-auto object-contain"
              />
            ) : (
              <div className="w-56 h-56 border border-dashed border-white/15 flex flex-col items-center justify-center gap-2 text-neutral-500">
                <User className="w-12 h-12 opacity-40" />
                <span className="text-[10px] font-mono uppercase">Avatar Unavailable</span>
              </div>
            )
          ) : item.kind === 'style' ? (
            styleUrl && !imgFailed ? (
              <img
                src={styleUrl}
                alt={name}
                onError={() => setImgFailed(true)}
                className="max-h-[58vh] max-w-[72vw] min-w-[340px] w-auto h-auto object-contain"
              />
            ) : (
              <div className="w-[520px] max-w-[72vw] aspect-[16/11] overflow-hidden flex items-center justify-center">
                <CardImage
                  name={item.card_name || name}
                  version="art_crop"
                  printing={{ setCode: item.style_set_code, collectorNumber: item.style_collector_number }}
                  alt={name}
                  className="w-full h-full object-contain"
                />
              </div>
            )
          ) : thumbUrl && !imgFailed ? (
            <img
              src={thumbUrl}
              alt={name}
              onError={() => setImgFailed(true)}
              className="w-[280px] h-[280px] sm:w-[320px] sm:h-[320px] max-h-[58vh] max-w-[70vw] object-contain"
            />
          ) : (
            <div className="w-52 h-52 border border-dashed border-white/15 flex flex-col items-center justify-center gap-2 text-neutral-500">
              {item.kind === 'pet' ? <PawPrint className="w-10 h-10 opacity-40" /> : <Sparkles className="w-10 h-10 opacity-40" />}
              <span className="text-[10px] font-mono uppercase">Preview Unavailable</span>
            </div>
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-white/10 bg-neutral-900/40 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <OwnedBadge owned={owned} />
            {equipped && (
              <span className="px-1.5 py-0.5 bg-amber-500/90 border border-amber-300/60 text-[8px] font-mono font-black uppercase tracking-wider text-neutral-950">
                Equipped
              </span>
            )}
          </div>
          <span className="text-[9px] font-mono text-neutral-500 truncate max-w-[260px]">{item.item_id}</span>
        </div>
      </div>
    </div>
  );
};

export const CosmeticsPanel: React.FC<CosmeticsPanelProps> = ({ palette, focus }) => {
  const [data, setData] = useState<CosmeticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<string>('overview');
  const [ownershipFilter, setOwnershipFilter] = useState<'owned' | 'unowned' | 'all'>('owned');
  const [styleFilter, setStyleFilter] = useState<'all' | 'parallax' | 'alternate'>('all');
  const [page, setPage] = useState(1);
  const [focusFilter, setFocusFilter] = useState<{
    kind: string;
    item_id: string;
    art_id?: number | null;
    variant?: string | null;
  } | null>(null);
  const appliedFocusRef = useRef<string | number | null>(null);
  const [styleArtUrls, setStyleArtUrls] = useState<Record<string, string>>({});
  const [previewTarget, setPreviewTarget] = useState<{
    item: CosmeticItem;
    thumbUrl?: string | null;
    styleUrl?: string;
  } | null>(null);
  const [assetIndex, setAssetIndex] = useState<{
    base_dir: string;
    index: { sleeves: Record<string, string>; pets: Record<string, string>; emotes: Record<string, string> };
  } | null>(null);
  const requestedStyleIds = useRef<Set<number>>(new Set());
  const mountedRef = useRef(true);
  const hasLoadedRef = useRef(false);
  const lastRefreshRef = useRef(0);
  const PAGE_SIZE = 40;

  const load = useCallback(async (silent = false) => {
    if (!silent && !hasLoadedRef.current) setLoading(true);
    setError(null);
    try {
      const res = await invoke<CosmeticsResponse>('get_cosmetics_inventory');
      setData(res);
      hasLoadedRef.current = true;
    } catch (e: any) {
      if (!hasLoadedRef.current) setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    load();
    lastRefreshRef.current = Date.now();
    const onChanged = () => {
      const now = Date.now();
      if (now - lastRefreshRef.current < 700) return;
      lastRefreshRef.current = now;
      load(true);
    };
    const loadAssetIndex = () => {
      invoke<{
        base_dir: string;
        index: { sleeves: Record<string, string>; pets: Record<string, string>; emotes: Record<string, string> };
      }>('get_cosmetic_asset_index')
        .then((res) => {
          if (mountedRef.current && res) setAssetIndex(res);
        })
        .catch(() => {});
    };
    window.addEventListener('focus', onChanged);
    window.addEventListener('rhystic-cosmetics-updated', onChanged);
    window.addEventListener('rhystic-cosmetic-assets-updated', loadAssetIndex);
    loadAssetIndex();
    return () => {
      mountedRef.current = false;
      window.removeEventListener('focus', onChanged);
      window.removeEventListener('rhystic-cosmetics-updated', onChanged);
      window.removeEventListener('rhystic-cosmetic-assets-updated', loadAssetIndex);
    };
  }, [load]);

  const items = data?.items ?? [];
  const unlocks = data?.unlocks ?? [];
  const equipped = data?.equipped;

  // Apply a reward-focus target (from Packs & Rewards) once the inventory loads.
  useEffect(() => {
    if (!focus) return;
    const token =
      focus.token ?? `${focus.kind}:${focus.item_id}:${focus.art_id ?? ''}:${focus.variant ?? ''}`;
    if (appliedFocusRef.current === token) return;
    if (loading && items.length === 0) return;
    const found = items.find(
      (it) =>
        it.kind === focus.kind &&
        (it.item_id === focus.item_id ||
          (focus.art_id != null &&
            it.art_id === focus.art_id &&
            (!focus.variant || it.variant === focus.variant)))
    );
    const targetKind = found
      ? effectiveKind(found)
      : focus.kind === 'emote'
        ? 'emote'
        : focus.kind;
    setKindFilter(KIND_INFO[targetKind] ? targetKind : 'overview');
    setOwnershipFilter('owned');
    setStyleFilter('all');
    setSearch('');
    setPage(1);
    setFocusFilter(
      found
        ? { kind: found.kind, item_id: found.item_id, art_id: found.art_id, variant: found.variant }
        : {
            kind: focus.kind,
            item_id: focus.item_id,
            art_id: focus.art_id ?? null,
            variant: focus.variant ?? null,
          }
    );
    setPreviewTarget(null);
    appliedFocusRef.current = token;
  }, [focus, items, loading]);

  const displayLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const it of items) map.set(`${it.kind}:${it.item_id}`, displayNameOf(it));
    return map;
  }, [items]);

  const kindCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const it of items) {
      if (it.kind !== 'style') {
        if (ownershipFilter === 'owned' && !isOwned(it)) continue;
        if (ownershipFilter === 'unowned' && isOwned(it)) continue;
      } else if (!isOwned(it)) {
        continue;
      }
      const ek = effectiveKind(it);
      c[ek] = (c[ek] || 0) + 1;
    }
    return c;
  }, [items, ownershipFilter]);

  const styleCounts = useMemo(() => {
    let parallax = 0;
    let alternate = 0;
    for (const it of items) {
      if (it.kind !== 'style' || !isOwned(it)) continue;
      if (isParallaxVariant(it.variant)) parallax += 1;
      else alternate += 1;
    }
    return { all: parallax + alternate, parallax, alternate };
  }, [items]);

  const ownershipCounts = useMemo(() => {
    let owned = 0;
    let unowned = 0;
    for (const it of items) {
      if (!matchesKind(it, kindFilter) || kindFilter === 'style') continue;
      if (isOwned(it)) owned += 1;
      else unowned += 1;
    }
    return { owned, unowned, all: owned + unowned };
  }, [items, kindFilter]);

  const equippedKeys = useMemo(() => {
    const keys = new Set<string>();
    if (!equipped) return keys;
    if (equipped.avatar) keys.add(`avatar:${equipped.avatar}`);
    if (equipped.card_back) keys.add(`sleeve:${equipped.card_back}`);
    if (equipped.pet) keys.add(`pet:${equipped.pet}`);
    if (equipped.title) keys.add(`title:${equipped.title}`);
    for (const e of equipped.emotes || []) keys.add(`emote:${e}`);
    return keys;
  }, [equipped]);

  const equippedEntries = useMemo(() => {
    if (!equipped) return [] as Array<[string, string]>;
    const nameFor = (kind: string, id: string | null | undefined) => {
      if (!id) return '';
      return displayLookup.get(`${kind}:${id}`) || fallbackDisplayName({ item_id: id, kind } as CosmeticItem);
    };
    return (
      [
        ['Avatar', nameFor('avatar', equipped.avatar)],
        ['Sleeve', nameFor('sleeve', equipped.card_back)],
        ['Pet', nameFor('pet', equipped.pet)],
        ['Title', nameFor('title', equipped.title)],
        ['Emotes', equipped.emotes?.length ? `${equipped.emotes.length} equipped` : ''],
      ] as Array<[string, string]>
    ).filter(([, v]) => Boolean(v));
  }, [equipped, displayLookup]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((it) => {
      if (focusFilter) {
        const sameKind = it.kind === focusFilter.kind;
        const sameItem =
          it.item_id === focusFilter.item_id ||
          (focusFilter.art_id != null &&
            it.art_id === focusFilter.art_id &&
            (!focusFilter.variant || it.variant === focusFilter.variant));
        return sameKind && sameItem;
      }
      if (!matchesKind(it, kindFilter)) return false;
      if (kindFilter === 'style') {
        if (!isOwned(it)) return false;
        if (styleFilter === 'parallax' && !isParallaxVariant(it.variant)) return false;
        if (styleFilter === 'alternate' && isParallaxVariant(it.variant)) return false;
      } else {
        if (ownershipFilter === 'owned' && !isOwned(it)) return false;
        if (ownershipFilter === 'unowned' && isOwned(it)) return false;
      }
      if (!q) return true;
      const hay = `${displayNameOf(it)} ${it.name || ''} ${it.card_name || ''} ${it.subtitle || ''} ${it.item_id} ${it.category || ''} ${it.loc_key || ''}`.toLowerCase();
      return hay.includes(q);
    });
    return [...list].sort((a, b) => {
      if (kindFilter === 'emote') {
        const sa = isStickerItem(a) ? 0 : 1;
        const sb = isStickerItem(b) ? 0 : 1;
        if (sa !== sb) return sa - sb;
      }
      if (a.owned !== b.owned) return a.owned ? -1 : 1;
      return displayNameOf(a).localeCompare(displayNameOf(b)) || a.item_id.localeCompare(b.item_id);
    });
  }, [items, search, kindFilter, ownershipFilter, styleFilter, focusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage]
  );
  const pageStickers = useMemo(() => pageItems.filter((it) => isStickerItem(it)), [pageItems]);
  const pagePhrases = useMemo(() => pageItems.filter((it) => !isStickerItem(it)), [pageItems]);

  useEffect(() => {
    setPage(1);
  }, [search, kindFilter, ownershipFilter, styleFilter]);

  // Extract actual Arena style art crops for styles visible on the current page.
  useEffect(() => {
    if (kindFilter !== 'style') return;
    const ids = Array.from(
      new Set(
        pageItems
          .filter((it) => it.kind === 'style' && isOwned(it) && it.art_id != null)
          .map((it) => it.art_id as number)
          .filter((id) => !requestedStyleIds.current.has(id))
      )
    );
    if (ids.length === 0) return;
    ids.forEach((id) => requestedStyleIds.current.add(id));
    (async () => {
      try {
        const map = await invoke<Record<string, string>>('extract_cosmetic_style_art', { artIds: ids });
        if (!mountedRef.current) return;
        if (!map) {
          ids.forEach((id) => requestedStyleIds.current.delete(id));
          return;
        }
        const next: Record<string, string> = {};
        for (const [id, filePath] of Object.entries(map)) {
          if (filePath) next[id] = convertFileSrc(filePath);
        }
        // Allow a later retry for ids the extractor couldn't produce.
        ids.forEach((id) => {
          if (!next[String(id)]) requestedStyleIds.current.delete(id);
        });
        if (Object.keys(next).length > 0) {
          setStyleArtUrls((prev) => ({ ...prev, ...next }));
        }
      } catch (e) {
        ids.forEach((id) => requestedStyleIds.current.delete(id));
        console.debug('Style art extraction unavailable, using card art fallback:', e);
      }
    })();
  }, [pageItems, kindFilter]);

  const accent = palette?.accent || '#A855F7';
  const focusedItem = focusFilter
    ? items.find((it) => it.kind === focusFilter.kind && it.item_id === focusFilter.item_id) || null
    : null;
  const focusedLabel = focusedItem
    ? displayNameOf(focusedItem)
    : focus?.name || focusFilter?.item_id || '';

  return (
    <div className="flex-1 min-h-0 flex flex-col space-y-3 overflow-hidden">
      {/* Toolbar */}
      <div className="shrink-0 flex flex-col gap-2 bg-neutral-950 border border-white/10 px-3 py-2">
        <div className="flex items-center gap-2 flex-wrap">
          {kindFilter !== 'overview' && (
            <GlassSearchInput
              placeholder={`Search ${KIND_INFO[kindFilter]?.label?.toLowerCase() || 'cosmetics'}...`}
              value={search}
              onChange={(value) => {
                setFocusFilter(null);
                setSearch(value);
              }}
            />
          )}
          <div className="flex items-center gap-0.5 flex-wrap">
            {KIND_ORDER.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setFocusFilter(null);
                  setKindFilter(k);
                }}
                className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider transition-colors cursor-pointer rounded-none border ${
                  kindFilter === k
                    ? 'border-amber-400/50 bg-amber-500/10 text-amber-200 font-bold'
                    : 'border-transparent text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                {KIND_INFO[k]?.label || k}{k === 'overview' ? '' : ` (${kindCounts[k] || 0})`}
              </button>
            ))}
          </div>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => load(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono uppercase tracking-wider bg-transparent hover:bg-white/[0.08] text-neutral-300 hover:text-white transition-colors cursor-pointer"
            title="Refresh owned cosmetics"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
        {kindFilter !== 'overview' && (
        <div className="flex items-center gap-2 flex-wrap">
          {kindFilter === 'style' ? (
            <>
              <span className="text-[9px] font-sans uppercase tracking-wider text-neutral-500">Style Type</span>
              {([
                ['all', `All Styles (${styleCounts.all})`],
                ['parallax', `Parallax (${styleCounts.parallax})`],
                ['alternate', `Alternate Art (${styleCounts.alternate})`],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setFocusFilter(null);
                    setStyleFilter(id);
                  }}
                  className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider border cursor-pointer rounded-none ${
                    styleFilter === id
                      ? 'border-amber-400/50 bg-amber-500/10 text-amber-200 font-bold'
                      : 'border-white/10 text-neutral-400 hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  {label}
                </button>
              ))}
              <span className="text-[9px] font-sans text-neutral-600 ml-1">Parallax styles animate on hover; alternate art shows their distinct artwork.</span>
            </>
          ) : (
            <>
              <span className="text-[9px] font-sans uppercase tracking-wider text-neutral-500">Ownership</span>
              {([
                ['owned', `Owned (${ownershipCounts.owned})`],
                ['unowned', `Not Owned (${ownershipCounts.unowned})`],
                ['all', `All (${ownershipCounts.all})`],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setFocusFilter(null);
                    setOwnershipFilter(id);
                  }}
                  className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider border cursor-pointer rounded-none ${
                    ownershipFilter === id
                      ? 'border-amber-400/50 bg-amber-500/10 text-amber-200 font-bold'
                      : 'border-white/10 text-neutral-400 hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </>
          )}
        </div>
        )}
      </div>

      {focusFilter && (
        <div className="shrink-0 border border-fuchsia-400/40 bg-fuchsia-500/10 px-3 py-2 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-fuchsia-300 shrink-0" />
            <span className="text-[10px] font-mono uppercase tracking-wider text-fuchsia-200 truncate">
              Reward focus: {focusedLabel}{KIND_INFO[kindFilter]?.label ? ` · ${KIND_INFO[kindFilter].label}` : ''}
            </span>
            <span className="text-[10px] font-sans text-neutral-400 hidden sm:inline">Click the tile to preview.</span>
          </div>
          <button
            type="button"
            onClick={() => setFocusFilter(null)}
            className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider border border-fuchsia-400/40 hover:bg-fuchsia-500/20 text-fuchsia-100 cursor-pointer rounded-none transition-colors"
          >
            Show all {KIND_INFO[kindFilter]?.label || 'items'}
          </button>
        </div>
      )}

      {loading ? (
        <div className="py-24 text-center text-xs font-mono uppercase tracking-wider text-neutral-500">
          Loading cosmetics...
        </div>
      ) : error ? (
        <div className="py-16 text-center text-xs font-mono text-rose-400">{error}</div>
      ) : items.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-16 text-center space-y-3">
          <div className="w-14 h-14 bg-neutral-950 border border-white/10 flex items-center justify-center text-neutral-500">
            <Sparkles className="w-6 h-6 opacity-50" />
          </div>
          <h3 className="text-lg font-display font-bold tracking-wide uppercase text-white">No Cosmetics Captured Yet</h3>
          <p className="text-xs font-sans text-neutral-400 max-w-lg leading-relaxed">
            Owned card styles, avatars, pets, sleeves, emotes and titles sync from MTGA's InventoryInfo.Cosmetics
            (StartHook log) and, on Linux, the live CosmeticsProvider memory reader. Open Arena and run Live Library Sync.
          </p>
        </div>
      ) : kindFilter === 'overview' ? (
        (() => {
          const findItem = (kind: string, id: string | null | undefined) =>
            id ? items.find((it) => it.kind === kind && it.item_id === id) || null : null;
          const eqPet = findItem('pet', equipped?.pet);
          const eqSleeve = findItem('sleeve', equipped?.card_back);
          const eqAvatar = findItem('avatar', equipped?.avatar);
          const eqTitle = findItem('title', equipped?.title);
          const eqAllEmotes = (equipped?.emotes || [])
            .map((eid) => findItem('emote', eid) || ({ kind: 'emote', item_id: eid, name: eid, owned: true } as CosmeticItem));
          const eqStickers = eqAllEmotes
            .filter((it) => isStickerItem(it))
            .sort((a, b) => (resolveCosmeticThumbUrl(assetIndex, b) ? 1 : 0) - (resolveCosmeticThumbUrl(assetIndex, a) ? 1 : 0));
          const eqPhrases = eqAllEmotes.filter((it) => !isStickerItem(it));
          const showcaseStickers = eqStickers.slice(0, 15);
          const showcasePhrases = eqPhrases.slice(0, 15);
          const petUrl = eqPet ? resolveCosmeticThumbUrl(assetIndex, eqPet) : null;
          const sleeveUrl = eqSleeve ? resolveCosmeticThumbUrl(assetIndex, eqSleeve) : null;
          const petName = eqPet ? displayNameOf(eqPet) : equipped?.pet ? nameFor('pet', equipped.pet) : 'None Equipped';
          const sleeveName = eqSleeve ? displayNameOf(eqSleeve) : equipped?.card_back ? nameFor('sleeve', equipped.card_back) : 'Default Card Back';
          const avatarName = eqAvatar ? displayNameOf(eqAvatar) : equipped?.avatar ? nameFor('avatar', equipped.avatar) : 'Default Avatar';
          const titleName = eqTitle ? displayNameOf(eqTitle) : equipped?.title ? nameFor('title', equipped.title) : null;

          return (
            <div className="flex-1 min-h-0 border border-white/10 bg-neutral-950/85 grid grid-cols-1 lg:grid-cols-[1fr_1.45fr_1fr] overflow-hidden">
              {/* Left Column: Companions (Top) + Card Sleeves (Bottom) */}
              <div className="flex flex-col min-h-0">
                <button
                  type="button"
                  onClick={() => setKindFilter('pet')}
                  className="group flex-1 min-h-[220px] hover:bg-white/[0.03] p-5 flex flex-col items-center justify-between cursor-pointer transition-colors text-center"
                >
                  <div className="flex-1 min-h-0 w-full flex items-center justify-center p-2">
                    <ShowcaseThumb url={petUrl} alt={petName} variant="pet" />
                  </div>
                  <div className="shrink-0 pt-2">
                    <div className="text-base font-display font-bold uppercase tracking-wider text-white group-hover:text-amber-200 transition-colors">
                      Companions
                    </div>
                    <div className="text-[11px] font-mono text-neutral-400 mt-0.5 truncate max-w-[260px]">
                      {petName}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setKindFilter('sleeve')}
                  className="group flex-1 min-h-[220px] hover:bg-white/[0.03] p-5 flex flex-col items-center justify-between cursor-pointer transition-colors text-center"
                >
                  <div className="flex-1 min-h-0 w-full flex items-center justify-center p-2">
                    <ShowcaseThumb url={sleeveUrl} alt={sleeveName} variant="sleeve" />
                  </div>
                  <div className="shrink-0 pt-2">
                    <div className="text-base font-display font-bold uppercase tracking-wider text-white group-hover:text-amber-200 transition-colors">
                      Card Sleeves
                    </div>
                    <div className="text-[11px] font-mono text-neutral-400 mt-0.5 truncate max-w-[260px]">
                      {sleeveName}
                    </div>
                  </div>
                </button>
              </div>

              {/* Center Column: Hero Avatar (~70%) + Top-Justified Title (~30%) right underneath */}
              <div className="flex flex-col min-h-0">
                <button
                  type="button"
                  onClick={() => setKindFilter('avatar')}
                  className="group flex-[2.2] min-h-0 hover:bg-white/[0.03] px-6 pt-5 pb-2 flex flex-col items-center justify-between cursor-pointer transition-colors text-center relative overflow-hidden"
                >
                  <div className="flex-1 min-h-0 w-full flex items-center justify-center p-1">
                    <ShowcaseAvatarHero avatarId={equipped?.avatar || null} name={avatarName} />
                  </div>
                  <div className="shrink-0 pt-1">
                    <div className="text-lg font-display font-bold uppercase tracking-[0.14em] text-white group-hover:text-amber-200 transition-colors">
                      Avatars
                    </div>
                    <div className="text-xs font-mono text-amber-200/90 mt-0.5 truncate max-w-[360px]">
                      {avatarName}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setKindFilter('title')}
                  className="group flex-[1] min-h-0 hover:bg-white/[0.03] px-6 pt-2 pb-4 flex flex-col items-center justify-start gap-1.5 cursor-pointer transition-colors text-center"
                >
                  <div className="relative w-full max-w-[300px] min-h-[62px] px-7 pt-3.5 pb-2 flex items-center justify-center">
                    <svg
                      className="absolute inset-0 w-full h-full pointer-events-none"
                      viewBox="0 0 624 100"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <defs>
                        <linearGradient id="showcase-title-plaque-grad" x1="0" y1="1" x2="0" y2="0">
                          <stop offset="0%" stopColor="#09090B" />
                          <stop offset="52%" stopColor="#18181D" />
                          <stop offset="86%" stopColor="#2A2930" />
                          <stop offset="100%" stopColor="#3A3840" />
                        </linearGradient>
                      </defs>
                      <path
                        d={TITLE_PLAQUE_PATH}
                        fill="url(#showcase-title-plaque-grad)"
                        stroke={titleName ? '#EAE5D8' : '#52525B'}
                        strokeWidth="2.4"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>
                    <span className={`relative z-10 font-display font-bold uppercase tracking-[0.16em] text-base text-center leading-tight ${titleName ? 'text-[#F5F1E6]' : 'text-neutral-500'}`}>
                      {titleName || 'No Title Equipped'}
                    </span>
                  </div>
                  <div className="text-[11px] font-display font-bold uppercase tracking-wider text-neutral-400 group-hover:text-amber-200 transition-colors">
                    Titles
                  </div>
                </button>
              </div>

              {/* Right Column: Stickers (Top) + Emotes (Bottom) */}
              <div className="flex flex-col min-h-0">
                <button
                  type="button"
                  onClick={() => setKindFilter('sticker')}
                  className="group flex-1 min-h-[220px] hover:bg-white/[0.03] p-5 flex flex-col items-center justify-between cursor-pointer transition-colors text-center"
                >
                  <div className="flex-1 min-h-0 w-full flex items-center justify-center">
                    {showcaseStickers.length === 0 ? (
                      <div className="flex flex-col items-center gap-2 text-neutral-500">
                        <Sparkles className="w-8 h-8 opacity-40" />
                        <span className="text-[10px] font-mono uppercase tracking-wider">No Stickers Equipped</span>
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-x-3 gap-y-2.5 w-full max-w-[340px] py-1">
                        {showcaseStickers.map((st) => {
                          const stUrl = resolveCosmeticThumbUrl(assetIndex, st);
                          const stName = displayNameOf(st);
                          return (
                            <div
                              key={st.item_id}
                              title={stName}
                              className="h-[74px] p-1 flex items-center justify-center"
                            >
                              {stUrl ? (
                                <img src={stUrl} alt={stName} className="max-w-full max-h-full object-contain" />
                              ) : (
                                <span className="text-[10px] font-sans font-semibold text-neutral-300 leading-tight line-clamp-2 text-center px-1">
                                  {stName}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div className="shrink-0 pt-2">
                    <div className="text-base font-display font-bold uppercase tracking-wider text-white group-hover:text-amber-200 transition-colors">
                      Stickers
                    </div>
                    <div className="text-[11px] font-mono text-neutral-400 mt-0.5">
                      {eqStickers.length} equipped{eqStickers.length > 15 ? ' · showing 15' : ''}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setKindFilter('emote')}
                  className="group flex-1 min-h-[220px] hover:bg-white/[0.03] p-5 flex flex-col items-center justify-between cursor-pointer transition-colors text-center"
                >
                  <div className="flex-1 min-h-0 w-full flex items-center justify-center">
                    {showcasePhrases.length === 0 ? (
                      <div className="flex flex-col items-center gap-2 text-neutral-500">
                        <MessageSquare className="w-8 h-8 opacity-40" />
                        <span className="text-[10px] font-mono uppercase tracking-wider">No Emotes Equipped</span>
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-x-2.5 gap-y-3.5 w-full max-w-[380px]">
                        {showcasePhrases.map((em) => {
                          const emName = displayNameOf(em);
                          return (
                            <div
                              key={em.item_id}
                              title={emName}
                              className="relative border border-white/65 bg-neutral-900/95 px-2 py-1.5 text-[10px] font-sans font-medium text-neutral-100 leading-tight flex items-center justify-center text-center min-h-[36px]"
                            >
                              <span className="line-clamp-2">{emName}</span>
                              {/* Small squarish speech-bubble pointer triangle */}
                              <span
                                className="absolute -bottom-[6px] left-1/2 -translate-x-1/2 w-2.5 h-2.5 bg-neutral-900 border-r border-b border-white/65 rotate-45"
                                aria-hidden="true"
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div className="shrink-0 pt-3">
                    <div className="text-base font-display font-bold uppercase tracking-wider text-white group-hover:text-amber-200 transition-colors">
                      Emotes
                    </div>
                    <div className="text-[11px] font-mono text-neutral-400 mt-0.5">
                      {eqPhrases.length} equipped{eqPhrases.length > 15 ? ' · showing 15' : ''}
                    </div>
                  </div>
                </button>
              </div>
            </div>
          );
        })()
      ) : (
        <>
          {/* Equipped strip */}
          {equippedEntries.length > 0 && (
            <div className="shrink-0 border border-white/10 bg-neutral-950 px-3 py-2 flex items-center gap-x-4 gap-y-1 flex-wrap">
              <span className="text-[10px] font-sans font-semibold uppercase tracking-wider text-amber-400">Equipped</span>
              {equippedEntries.map(([label, val]) => (
                <span key={label} className="text-[11px] font-sans text-neutral-300">
                  <span className="text-neutral-500 font-mono uppercase text-[9px] mr-1">{label}:</span> {val}
                </span>
              ))}
            </div>
          )}

          {unlocks.length > 0 && (
            <div className="shrink-0 border border-white/10 bg-neutral-950 p-3">
              <div className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-300 mb-1.5">
                Recent Unlocks
              </div>
              <div className="flex items-center gap-2 overflow-x-auto custom-scrollbar pb-0.5">
                {unlocks.slice(0, 10).map((u) => (
                  <div key={u.id} className="border border-white/10 bg-neutral-900 px-2 py-1 shrink-0 max-w-[220px]">
                    <div className="text-[10px] font-sans font-semibold text-white truncate" title={u.name || u.item_id}>
                      {displayLookup.get(`${u.kind}:${u.item_id}`) || u.name || u.item_id}
                    </div>
                    <div className="text-[9px] font-mono text-neutral-500 uppercase tracking-wider">
                      {KIND_INFO[u.kind]?.short || u.kind} · {new Date(u.unlocked_at).toLocaleDateString()} · {u.source}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1">
            {pageItems.length === 0 ? (
              <div className="py-16 text-center text-xs font-sans text-neutral-400">
                No cosmetics match the current filters.
              </div>
            ) : kindFilter === 'pet' || kindFilter === 'sleeve' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {pageItems.map((it) => {
                  const thumb = resolveCosmeticThumbUrl(assetIndex, it);
                  return (
                    <MediaCard
                      key={`${it.kind}:${it.item_id}`}
                      item={it}
                      equipped={equippedKeys.has(`${it.kind}:${it.item_id}`)}
                      accent={accent}
                      thumbUrl={thumb}
                      onPreview={() => setPreviewTarget({ item: it, thumbUrl: thumb })}
                    />
                  );
                })}
              </div>
            ) : kindFilter === 'title' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-2">
                {pageItems.map((it) => (
                  <TitleTile
                    key={`${it.kind}:${it.item_id}`}
                    item={it}
                    equipped={equippedKeys.has(`${it.kind}:${it.item_id}`)}
                  />
                ))}
              </div>
            ) : kindFilter === 'sticker' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2">
                {pageItems.map((it) => {
                  const thumb = resolveCosmeticThumbUrl(assetIndex, it);
                  return (
                    <StickerTile
                      key={`${it.kind}:${it.item_id}`}
                      item={it}
                      equipped={equippedKeys.has(`${it.kind}:${it.item_id}`)}
                      thumbUrl={thumb}
                      onPreview={() => setPreviewTarget({ item: it, thumbUrl: thumb })}
                    />
                  );
                })}
              </div>
            ) : kindFilter === 'emote' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                {pageItems.map((it) => (
                  <EmoteTile
                    key={`${it.kind}:${it.item_id}`}
                    item={it}
                    equipped={equippedKeys.has(`${it.kind}:${it.item_id}`)}
                  />
                ))}
              </div>
            ) : kindFilter === 'avatar' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2">
                {pageItems.map((it) => (
                  <AvatarTile
                    key={`${it.kind}:${it.item_id}`}
                    item={it}
                    equipped={equippedKeys.has(`${it.kind}:${it.item_id}`)}
                    onPreview={() => setPreviewTarget({ item: it })}
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2">
                {pageItems.map((it) => {
                  const sUrl = it.art_id != null ? styleArtUrls[String(it.art_id)] : undefined;
                  return (
                    <StyleTile
                      key={`${it.kind}:${it.item_id}`}
                      item={it}
                      equipped={equippedKeys.has(`${it.kind}:${it.item_id}`)}
                      styleUrl={sUrl}
                      onPreview={() => setPreviewTarget({ item: it, styleUrl: sUrl })}
                    />
                  );
                })}
              </div>
            )}
          </div>

          <div className="shrink-0 flex items-center justify-between gap-3 pt-1 border-t border-white/10">
            <span className="text-[10px] font-mono text-neutral-500">
              {filtered.length.toLocaleString()} items · page {safePage} / {totalPages}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="flex items-center gap-1 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider border border-white/10 text-neutral-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed rounded-none"
              >
                <ChevronLeft className="w-3 h-3" /> Prev
              </button>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="flex items-center gap-1 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider border border-white/10 text-neutral-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed rounded-none"
              >
                Next <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        </>
      )}
      {previewTarget && (
        <CosmeticPreviewModal
          item={previewTarget.item}
          equipped={equippedKeys.has(`${previewTarget.item.kind}:${previewTarget.item.item_id}`)}
          thumbUrl={previewTarget.thumbUrl}
          styleUrl={
            previewTarget.item.kind === 'style' && previewTarget.item.art_id != null
              ? styleArtUrls[String(previewTarget.item.art_id)] || previewTarget.styleUrl
              : previewTarget.styleUrl
          }
          onClose={() => setPreviewTarget(null)}
        />
      )}
    </div>
  );
};

export default CosmeticsPanel;
