import React from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';

type ResizeDir =
  | 'North'
  | 'South'
  | 'East'
  | 'West'
  | 'NorthEast'
  | 'NorthWest'
  | 'SouthEast'
  | 'SouthWest';

const HANDLES: { dir: ResizeDir; className: string }[] = [
  { dir: 'North', className: 'top-0 left-2.5 right-2.5 h-1.5 cursor-ns-resize' },
  { dir: 'South', className: 'bottom-0 left-2.5 right-2.5 h-1.5 cursor-ns-resize' },
  { dir: 'West', className: 'left-0 top-2.5 bottom-2.5 w-1.5 cursor-ew-resize' },
  { dir: 'East', className: 'right-0 top-2.5 bottom-2.5 w-1.5 cursor-ew-resize' },
  { dir: 'NorthWest', className: 'top-0 left-0 w-2.5 h-2.5 cursor-nwse-resize' },
  { dir: 'NorthEast', className: 'top-0 right-0 w-2.5 h-2.5 cursor-nesw-resize' },
  { dir: 'SouthWest', className: 'bottom-0 left-0 w-2.5 h-2.5 cursor-nesw-resize' },
  { dir: 'SouthEast', className: 'bottom-0 right-0 w-2.5 h-2.5 cursor-nwse-resize' },
];

/**
 * Invisible resize grips for frameless Linux/Windows/macOS overlay windows.
 * Native borders are unavailable with `decorations(false)`, so each edge and
 * corner triggers Tauri's native resize-drag loop explicitly.
 */
export const OverlayResizeHandles: React.FC = () => {
  return (
    <>
      {HANDLES.map(({ dir, className }) => (
        <div
          key={dir}
          aria-hidden="true"
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            getCurrentWindow().startResizeDragging(dir).catch((err) => {
              console.error(`Failed to start resize drag (${dir}):`, err);
            });
          }}
          className={`absolute z-[70] ${className}`}
        />
      ))}
    </>
  );
};
