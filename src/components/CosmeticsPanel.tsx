import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke, convertFileSrc } from '@tauri-apps/api/core';
import { RefreshCw, Sparkles, Palette, User, PawPrint, Layers, MessageSquare, Tag, ChevronLeft, ChevronRight, Check } from 'lucide-react';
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

interface CosmeticsPanelProps {
  palette: any;
}

const KIND_ORDER = ['style', 'avatar', 'pet', 'sleeve', 'title', 'emote'];

const KIND_INFO: Record<string, { label: string; short: string; icon: React.ReactNode }> = {
  style: { label: 'Card Styles', short: 'STYLE', icon: <Palette className="w-5 h-5" /> },
  avatar: { label: 'Avatars', short: 'AVATAR', icon: <User className="w-5 h-5" /> },
  pet: { label: 'Pets', short: 'PET', icon: <PawPrint className="w-5 h-5" /> },
  sleeve: { label: 'Sleeves', short: 'SLEEVE', icon: <Layers className="w-5 h-5" /> },
  title: { label: 'Titles', short: 'TITLE', icon: <Tag className="w-5 h-5" /> },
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
  if (kindFilter === 'emote') return item.kind === 'emote';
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
}> = ({ item, equipped, styleUrl }) => {
  const name = displayNameOf(item);
  const parallax = isParallaxVariant(item.variant);
  const variant = (item.variant || '').toUpperCase();
  const flags = flagLabels(item.acquisition_flags);
  return (
    <div
      className={`group border ${equipped ? 'border-amber-400/70' : 'border-white/10'} bg-neutral-950 flex flex-col min-w-0 overflow-hidden rounded-none`}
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

const AvatarTile: React.FC<{ item: CosmeticItem; equipped: boolean }> = ({ item, equipped }) => {
  const name = displayNameOf(item);
  const owned = isOwned(item);
  const flags = flagLabels(item.acquisition_flags);
  return (
    <div
      className={`border ${equipped ? 'border-amber-400/70' : 'border-white/10'} bg-neutral-950 flex flex-col min-w-0 overflow-hidden rounded-none ${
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

const MediaCard: React.FC<{ item: CosmeticItem; equipped: boolean; accent: string }> = ({ item, equipped, accent }) => {
  const info = KIND_INFO[item.kind] || { label: item.kind, short: item.kind, icon: <Sparkles className="w-5 h-5" /> };
  const name = displayNameOf(item);
  const owned = isOwned(item);
  const date = formatReleaseDate(item.released_at);
  const Icon = item.kind === 'pet' ? PawPrint : Layers;
  return (
    <div
      className={`border ${equipped ? 'border-amber-400/60' : 'border-white/10'} bg-neutral-950 p-3 flex flex-col gap-2.5 min-w-0 rounded-none ${
        owned ? '' : 'opacity-40'
      }`}
      title={item.item_id}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div
          className="w-14 h-14 border border-white/10 bg-neutral-900 flex items-center justify-center shrink-0"
          style={{ color: owned ? accent : '#9CA3AF' }}
        >
          <Icon className="w-7 h-7" />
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

const TitleTile: React.FC<{ item: CosmeticItem; equipped: boolean }> = ({ item, equipped }) => {
  const name = displayNameOf(item);
  const owned = isOwned(item);
  const stroke = owned ? '#D4AF37' : '#6B7280';
  return (
    <div
      className={`group border ${equipped ? 'border-amber-400/70' : 'border-white/10'} bg-neutral-950 p-3 flex flex-col gap-2.5 min-w-0 relative rounded-none ${
        owned ? '' : 'opacity-40'
      }`}
      title={item.item_id}
    >
      <div className="relative flex items-center justify-center min-h-[108px] px-8 py-4 overflow-hidden">
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 320 104"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <g fill="none" stroke={stroke} strokeLinecap="round" strokeLinejoin="round">
            {/* Flat bottom base */}
            <path d="M 30 92 H 290" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
            {/* Left side sweeping into top-left scroll curl */}
            <path d="M 30 92 C 18 92 13 83 20 76 C 27 68 22 57 27 50 C 33 39 46 36 55 44" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            {/* Right side sweeping into top-right scroll curl */}
            <path d="M 290 92 C 302 92 307 83 300 76 C 293 68 298 57 293 50 C 287 39 274 36 265 44" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            {/* Curved top arch */}
            <path d="M 55 44 C 84 29 121 23 160 23 C 199 23 236 29 265 44" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            {/* Symmetric curled top flourishes */}
            <path d="M 55 44 C 65 52 81 48 80 37 C 79 27 65 22 53 28 C 43 33 40 45 48 52" strokeWidth="1.25" opacity="0.95" vectorEffect="non-scaling-stroke" />
            <path d="M 265 44 C 255 52 239 48 240 37 C 241 27 255 22 267 28 C 277 33 280 45 272 52" strokeWidth="1.25" opacity="0.95" vectorEffect="non-scaling-stroke" />
            {/* Center crest */}
            <path d="M 144 22 Q 160 12 176 22" strokeWidth="1.25" vectorEffect="non-scaling-stroke" />
            <circle cx="160" cy="17" r="1.7" fill={stroke} stroke="none" />
          </g>
          <g fill="none" stroke={stroke} opacity={owned ? '0.32' : '0.2'}>
            <path d="M 45 82 H 275" strokeWidth="0.8" vectorEffect="non-scaling-stroke" />
            <path d="M 74 51 C 99 40 128 35 160 35 C 192 35 221 40 246 51" strokeWidth="0.8" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>
        <span
          className={`relative z-10 font-display font-bold uppercase tracking-[0.16em] text-center leading-tight text-[15px] sm:text-base ${
            owned ? 'text-amber-100' : 'text-neutral-400'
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

const StickerTile: React.FC<{ item: CosmeticItem; equipped: boolean }> = ({ item, equipped }) => {
  const name = displayNameOf(item);
  const owned = isOwned(item);
  const stickerClip = 'polygon(8px 0, calc(100% - 8px) 0, 100% 8px, 100% calc(100% - 8px), calc(100% - 8px) 100%, 8px 100%, 0 calc(100% - 8px), 0 8px)';
  return (
    <div
      className={`border ${equipped ? 'border-amber-400/70' : 'border-white/10'} bg-neutral-950 p-2.5 flex flex-col min-w-0 relative rounded-none ${
        owned ? '' : 'opacity-40'
      }`}
      title={`${name} · ${item.item_id}`}
    >
      <div className="relative flex-1 min-h-[104px] flex items-center justify-center px-3 py-3">
        <div
          className="relative max-w-full px-5 py-3.5 border-2 border-amber-200/80 bg-gradient-to-br from-amber-500/25 via-neutral-900 to-neutral-950"
          style={{ clipPath: stickerClip }}
        >
          <div className="absolute inset-[3px] border border-amber-200/25 pointer-events-none" style={{ clipPath: stickerClip }} />
          <div className={`font-display font-bold uppercase tracking-wide text-center leading-tight text-[15px] sm:text-base text-amber-50 line-clamp-3 ${owned ? '' : 'opacity-70'}`}>
            {name}
          </div>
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

export const CosmeticsPanel: React.FC<CosmeticsPanelProps> = ({ palette }) => {
  const [data, setData] = useState<CosmeticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<string>('style');
  const [ownershipFilter, setOwnershipFilter] = useState<'owned' | 'unowned' | 'all'>('owned');
  const [styleFilter, setStyleFilter] = useState<'all' | 'parallax' | 'alternate'>('all');
  const [page, setPage] = useState(1);
  const [styleArtUrls, setStyleArtUrls] = useState<Record<string, string>>({});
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
    window.addEventListener('focus', onChanged);
    window.addEventListener('rhystic-cosmetics-updated', onChanged);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('focus', onChanged);
      window.removeEventListener('rhystic-cosmetics-updated', onChanged);
    };
  }, [load]);

  const items = data?.items ?? [];
  const unlocks = data?.unlocks ?? [];
  const equipped = data?.equipped;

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
      c[it.kind] = (c[it.kind] || 0) + 1;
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
  }, [items, search, kindFilter, ownershipFilter, styleFilter]);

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

  return (
    <div className="flex-1 min-h-0 flex flex-col space-y-3 overflow-hidden">
      {/* Toolbar */}
      <div className="shrink-0 flex flex-col gap-2 bg-neutral-950 border border-white/10 px-3 py-2">
        <div className="flex items-center gap-2 flex-wrap">
          <GlassSearchInput placeholder={`Search ${KIND_INFO[kindFilter]?.label?.toLowerCase() || 'cosmetics'}...`} value={search} onChange={setSearch} />
          <div className="flex items-center gap-0.5 flex-wrap">
            {KIND_ORDER.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider transition-colors cursor-pointer rounded-none border ${
                  kindFilter === k
                    ? 'border-amber-400/50 bg-amber-500/10 text-amber-200 font-bold'
                    : 'border-transparent text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                {KIND_INFO[k]?.label || k} ({kindCounts[k] || 0})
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
                  onClick={() => setStyleFilter(id)}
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
                  onClick={() => setOwnershipFilter(id)}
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
      </div>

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
                {pageItems.map((it) => (
                  <MediaCard
                    key={`${it.kind}:${it.item_id}`}
                    item={it}
                    equipped={equippedKeys.has(`${it.kind}:${it.item_id}`)}
                    accent={accent}
                  />
                ))}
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
            ) : kindFilter === 'emote' ? (
              <div className="space-y-5">
                {pageStickers.length > 0 && (
                  <section className="space-y-2">
                    <div className="flex items-center gap-2 border-b border-amber-400/25 pb-1.5">
                      <Sparkles className="w-4 h-4 text-amber-300" />
                      <h3 className="text-xs font-sans font-bold uppercase tracking-wider text-amber-200">
                        Stickers
                      </h3>
                      <span className="text-[10px] font-mono text-neutral-500">({pageStickers.length})</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                      {pageStickers.map((it) => (
                        <StickerTile
                          key={`${it.kind}:${it.item_id}`}
                          item={it}
                          equipped={equippedKeys.has(`${it.kind}:${it.item_id}`)}
                        />
                      ))}
                    </div>
                  </section>
                )}
                {pagePhrases.length > 0 && (
                  <section className="space-y-2">
                    <div className="flex items-center gap-2 border-b border-white/10 pb-1.5">
                      <MessageSquare className="w-4 h-4 text-neutral-300" />
                      <h3 className="text-xs font-sans font-bold uppercase tracking-wider text-neutral-200">
                        Emote Phrases
                      </h3>
                      <span className="text-[10px] font-mono text-neutral-500">({pagePhrases.length})</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                      {pagePhrases.map((it) => (
                        <EmoteTile
                          key={`${it.kind}:${it.item_id}`}
                          item={it}
                          equipped={equippedKeys.has(`${it.kind}:${it.item_id}`)}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            ) : kindFilter === 'avatar' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2">
                {pageItems.map((it) => (
                  <AvatarTile
                    key={`${it.kind}:${it.item_id}`}
                    item={it}
                    equipped={equippedKeys.has(`${it.kind}:${it.item_id}`)}
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2">
                {pageItems.map((it) => (
                  <StyleTile
                    key={`${it.kind}:${it.item_id}`}
                    item={it}
                    equipped={equippedKeys.has(`${it.kind}:${it.item_id}`)}
                    styleUrl={it.art_id != null ? styleArtUrls[String(it.art_id)] : undefined}
                  />
                ))}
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
    </div>
  );
};

export default CosmeticsPanel;
