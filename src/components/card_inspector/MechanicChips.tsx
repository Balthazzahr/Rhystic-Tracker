import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';
import { useModalEscape } from '../../utils/modalStack';
import type { MechanicChipData } from './mechanicsGlossary';

interface MechanicChipsProps {
  mechanics: MechanicChipData[];
}

export const MechanicChips: React.FC<MechanicChipsProps> = ({ mechanics }) => {
  const [openName, setOpenName] = useState<string | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const chipRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useModalEscape(!!openName, () => setOpenName(null), 20);

  useEffect(() => {
    if (!openName) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest?.('[data-mechanic-popover]')) return;
      if (target.closest?.('[data-mechanic-chip]')) return;
      setOpenName(null);
    };
    const onScrollOrResize = () => setOpenName(null);
    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [openName]);

  if (!mechanics || mechanics.length === 0) return null;
  const openMechanic = mechanics.find((m) => m.name === openName) || null;

  const toggleChip = (name: string, el: HTMLButtonElement) => {
    if (openName === name) {
      setOpenName(null);
      setPos(null);
      return;
    }
    const rect = el.getBoundingClientRect();
    const width = 292;
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.left));
    const spaceBelow = window.innerHeight - rect.bottom;
    const estimatedHeight = 150;
    const top =
      spaceBelow < estimatedHeight + 16
        ? Math.max(12, rect.top - estimatedHeight - 8)
        : rect.bottom + 8;
    setPos({ top, left });
    setOpenName(name);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {mechanics.map((mechanic) => {
          const active = openName === mechanic.name;
          return (
            <button
              key={mechanic.name}
              ref={(el) => {
                chipRefs.current[mechanic.name] = el;
              }}
              type="button"
              data-mechanic-chip
              onClick={(e) => {
                e.stopPropagation();
                toggleChip(mechanic.name, e.currentTarget);
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 border text-[10px] font-mono uppercase tracking-wider cursor-pointer rounded-none transition-colors"
              style={{
                borderColor: active ? 'var(--rt-accent)' : 'var(--rt-border)',
                backgroundColor: active ? 'var(--rt-mantle)' : 'var(--rt-surface)',
                color: active ? 'var(--rt-text)' : 'var(--rt-text)',
              }}
              title={`${mechanic.name} — click for rules reminder`}
              aria-expanded={active}
            >
              <span>{mechanic.name}</span>
              <Info className="w-3 h-3 shrink-0 opacity-70" />
            </button>
          );
        })}
      </div>
      {openMechanic &&
        pos &&
        createPortal(
          <div
            data-mechanic-popover
            className="fixed z-[320] w-[292px] max-w-[calc(100vw-24px)] border border-[var(--rt-border)] bg-[var(--rt-mantle)] shadow-2xl p-3 space-y-1.5 rounded-none"
            style={{
              top: pos.top,
              left: pos.left,
              color: 'var(--rt-text)',
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--rt-border)] pb-1.5">
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[var(--rt-text)]">
                {openMechanic.name}
              </span>
              <span className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]">
                Rules Reminder
              </span>
            </div>
            <p className="text-xs font-sans leading-relaxed text-[var(--rt-text)]">
              {openMechanic.reminder}
            </p>
            <p className="text-[9px] font-mono text-[var(--rt-subtext)] leading-snug">
              Press Esc or click outside to close.
            </p>
          </div>,
          document.body
        )}
    </>
  );
};
