import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { clamp } from '../../util/math';
import { shots, type View } from './camera';

const minZoom = 0.8;
type Point = { x: number; y: number };

export function useExplorerCamera(automatic: View, scope: string, maxZoom = 1.32) {
  const [manual, set] = useState<{ scope: string; view: View } | null>(null);
  const points = useRef(new Map<number, Point>());
  const gesture = useRef(false);
  const surface = useRef<HTMLDivElement>(null);
  if (manual && manual.scope !== scope) set(null);
  const view = manual?.view ?? automatic;
  const reset = () => set(null);
  const select = (view: View) => set({ scope, view });

  function move(horizontal: number, vertical: number, factor = 1) {
    set((last) => {
      const v = last?.view ?? automatic;
      // Stop before the teaching plane turns edge-on or the learner looks under the table.
      const yaw = clamp(v.yaw + horizontal, -0.95, 0.95);
      const pitch = clamp(v.pitch + vertical, 0, 0.52);
      const zoom = clamp(v.zoom * factor, minZoom, maxZoom);
      return yaw === v.yaw && pitch === v.pitch && zoom === v.zoom
        ? last
        : { scope, view: { yaw, pitch, zoom } };
    });
  }
  const zoomBy = (factor: number) => move(0, 0, factor);
  const wheel = useRef(zoomBy);
  wheel.current = zoomBy;
  useEffect(() => {
    const node = surface.current!;
    function scroll(e: WheelEvent) {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaMode === 0 ? e.deltaY : e.deltaY * 30;
      wheel.current(Math.exp(-clamp(delta, -100, 100) * 0.0015));
    }
    node.addEventListener('wheel', scroll, { passive: false });
    return () => node.removeEventListener('wheel', scroll);
  }, []);

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || points.current.size >= 2) return;
    gesture.current = points.current.size > 0;
    const target = e.target instanceof HTMLButtonElement ? e.target : e.currentTarget;
    target.setPointerCapture(e.pointerId);
    points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const p = points.current.get(e.pointerId);
    if (!p) return;
    if (points.current.size === 2) {
      for (const other of points.current.values()) {
        if (p === other) continue;
        const before = Math.hypot(p.x - other.x, p.y - other.y);
        const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        if (before > 4 && after > 4) zoomBy(after / before);
      }
    } else {
      if (!gesture.current && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4) return;
      gesture.current = true;
      const scale = 2 / e.currentTarget.clientWidth;
      move((p.x - e.clientX) * scale, (e.clientY - p.y) * scale);
    }
    p.x = e.clientX;
    p.y = e.clientY;
  }
  function release(e: PointerEvent) {
    points.current.delete(e.pointerId);
  }
  function onClickCapture(e: MouseEvent) {
    // A pinch can start on a platform button. Only a tap should switch platforms.
    if (gesture.current && e.detail > 0) e.stopPropagation();
  }
  function onKeyDown(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    switch (e.key) {
      case 'ArrowLeft':
        move(-0.1, 0);
        break;
      case 'ArrowRight':
        move(0.1, 0);
        break;
      case 'ArrowUp':
        move(0, 0.08);
        break;
      case 'ArrowDown':
        move(0, -0.08);
        break;
      case '+':
      case '=':
        zoomBy(1.1);
        break;
      case '-':
        zoomBy(1 / 1.1);
        break;
      case 'Home':
        reset();
        break;
      default:
        return;
    }
    e.preventDefault();
  }
  function analog(pad: Gamepad, seconds: number) {
    const x = pad.axes[2] ?? 0;
    const y = pad.axes[3] ?? 0;
    const z = (pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0);
    if (Math.max(Math.abs(x), Math.abs(y)) < 0.18 && Math.abs(z) < 0.08) return;
    move(
      Math.abs(x) < 0.18 ? 0 : x * seconds * 1.5,
      Math.abs(y) < 0.18 ? 0 : -y * seconds,
      Math.exp(z * seconds * 0.65),
    );
  }
  return {
    view,
    analog,
    surface: {
      role: 'group',
      'aria-label': 'Rotate with arrow keys. Zoom with plus and minus. Home resets the view.',
      tabIndex: 0,
      ref: surface,
      onPointerDown,
      onPointerMove,
      onLostPointerCapture: release,
      onPointerUp: release,
      onPointerCancel: release,
      onClickCapture,
      onKeyDown,
    },
    controls: (
      <div className="cx-camera" role="group" aria-label="Camera controls">
        <div className="cx-presets">
          <button aria-pressed={view.yaw === 0 && view.pitch === 0} onClick={() => select(shots.front)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 8V4h4m10 0h4v4m0 8v4h-4M7 20H3v-4M7 8h10v8H7z" />
            </svg>
            Front view
          </button>
          <button
            aria-pressed={view.yaw === shots.scenic.yaw && view.pitch === shots.scenic.pitch}
            onClick={() => select(shots.scenic)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m12 2 9 5v10l-9 5-9-5V7zm0 10 9-5m-9 5L3 7m9 5v10" />
            </svg>
            3D view
          </button>
        </div>
        <span className="cx-gesture">Drag to rotate · Scroll or pinch to zoom</span>
        <div className="cx-zoom">
          <button aria-label="Zoom out" disabled={view.zoom <= minZoom} onClick={() => zoomBy(1 / 1.1)}>
            −
          </button>
          <span aria-label="Zoom level">{Math.round(view.zoom * 100)}%</span>
          <button aria-label="Zoom in" disabled={view.zoom >= maxZoom} onClick={() => zoomBy(1.1)}>
            +
          </button>
        </div>
        <button className="cx-reset" aria-label="Reset view" title="Reset view" onClick={reset}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 4v6h6M4 10a8.5 8.5 0 1 1 2 8" />
          </svg>
        </button>
      </div>
    ),
  };
}
