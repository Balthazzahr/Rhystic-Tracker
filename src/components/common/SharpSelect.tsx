import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export interface SharpSelectOption {
  value: string;
  label: string;
}

interface SharpSelectProps {
  value: string;
  options: SharpSelectOption[];
  onChange: (value: string) => void;
  title?: string;
  className?: string;
  menuClassName?: string;
}

/** Dark, sharp-edged dropdown used across filter toolbars. */
export const SharpSelect: React.FC<SharpSelectProps> = ({
  value,
  options,
  onChange,
  title,
  className = '',
  menuClassName = '',
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value) || options[0];

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className={`relative ${className}`} title={title}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full h-8 px-2.5 flex items-center justify-between gap-2 bg-neutral-950 border border-white/15 hover:border-white/35 text-[10px] font-mono uppercase tracking-wider text-neutral-200 outline-none cursor-pointer rounded-none"
      >
        <span className="truncate">{selected?.label ?? value}</span>
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 text-neutral-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div
          className={`absolute top-full left-0 mt-1 min-w-full max-w-[320px] max-h-64 overflow-y-auto custom-scrollbar bg-neutral-950 border border-white/20 shadow-2xl z-[70] py-1 rounded-none ${menuClassName}`}
        >
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
              className={`w-full text-left px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider cursor-pointer rounded-none transition-colors ${
                opt.value === value
                  ? 'bg-amber-500/15 text-amber-200 font-bold'
                  : 'text-neutral-300 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default SharpSelect;
