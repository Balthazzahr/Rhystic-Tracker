import { useEffect } from 'react';
import type { MouseEvent } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';

/**
 * Persists an overlay window's logical position + size through a backend
 * command whenever it is moved or resized (debounced).
 */
export function useOverlayBoundsPersistence(
  saveCommand: string,
  rememberStorageKey: string
) {
  useEffect(() => {
    let disposed = false;
    let eventsReady = false;
    let unlistenMoved: (() => void) | null = null;
    let unlistenResized: (() => void) | null = null;
    let saveTimeout: ReturnType<typeof setTimeout> | null = null;
    // Ignore geometry events fired during initial window mapping/placement.
    const readyTimeout = setTimeout(() => {
      eventsReady = true;
    }, 800);

    const scheduleSave = () => {
      if (!eventsReady) return;
      if (localStorage.getItem(rememberStorageKey) === 'false') return;
      if (saveTimeout) clearTimeout(saveTimeout);
      saveTimeout = setTimeout(async () => {
        try {
          const win = getCurrentWindow();
          const factor = await win.scaleFactor();
          const [physPos, physSize] = await Promise.all([win.outerPosition(), win.innerSize()]);
          const pos = physPos.toLogical(factor);
          const size = physSize.toLogical(factor);
          await invoke(saveCommand, {
            x: pos.x,
            y: pos.y,
            width: size.width,
            height: size.height,
          });
        } catch (err) {
          console.error(`Failed to persist overlay bounds via ${saveCommand}:`, err);
        }
      }, 300);
    };

    const win = getCurrentWindow();
    Promise.all([win.onMoved(scheduleSave), win.onResized(scheduleSave)])
      .then(([unMoved, unResized]) => {
        if (disposed) {
          unMoved();
          unResized();
          return;
        }
        unlistenMoved = unMoved;
        unlistenResized = unResized;
      })
      .catch((err) => {
        console.error('Failed to register overlay bounds listeners:', err);
      });

    return () => {
      disposed = true;
      clearTimeout(readyTimeout);
      if (unlistenMoved) unlistenMoved();
      if (unlistenResized) unlistenResized();
      if (saveTimeout) clearTimeout(saveTimeout);
    };
  }, [saveCommand, rememberStorageKey]);
}

/**
 * Synchronous mouse-down drag handler for a dedicated overlay drag bar.
 * Must call startDragging directly in the gesture (no async import hop).
 */
export function startOverlayDrag(e: MouseEvent) {
  if (e.button !== 0) return;
  const target = e.target as HTMLElement | null;
  if (target && target.closest('button, input, textarea, select, a, [data-no-drag]')) return;
  e.preventDefault();
  getCurrentWindow().startDragging().catch((err) => {
    console.error('Failed to start overlay window drag:', err);
  });
}
