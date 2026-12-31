import { useEffect, useRef, useState } from 'react';

type CursorMode = 'default' | 'interactive' | 'text' | 'disabled' | 'select';

const INTERACTIVE_SELECTOR =
  'button, a, [role="button"], [role="link"], summary, label[for], .comic-btn, .cursor-pointer';

const TEXT_SELECTOR =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"]), textarea, [contenteditable="true"]';

const DISABLED_SELECTOR = 'button:disabled, input:disabled, textarea:disabled, select:disabled, [aria-disabled="true"]';

const BONK_SPARKS: Array<{ dx: number; dy: number; color: string; size: number }> = [
  { dx: -19, dy: -11, color: 'var(--accent-warn)', size: 6 },
  { dx: 18, dy: -13, color: 'var(--accent-secondary)', size: 5 },
  { dx: -15, dy: 12, color: 'var(--accent-primary)', size: 5 },
  { dx: 17, dy: 10, color: 'var(--accent-warn)', size: 6 },
  { dx: 0, dy: -20, color: 'var(--accent-primary)', size: 4 },
];

export function ArcadeCursor() {
  const [enabled, setEnabled] = useState(false);

  const cursorRef = useRef<HTMLDivElement | null>(null);
  const sparkLayerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;

    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const syncEnabled = () => {
      setEnabled(finePointer.matches && !reducedMotion.matches);
    };
    syncEnabled();

    finePointer.addEventListener('change', syncEnabled);
    reducedMotion.addEventListener('change', syncEnabled);
    return () => {
      finePointer.removeEventListener('change', syncEnabled);
      reducedMotion.removeEventListener('change', syncEnabled);
    };
  }, []);

  useEffect(() => {
    if (!enabled) {
      document.documentElement.classList.remove('arcade-cursor-enabled');
      return;
    }

    document.documentElement.classList.add('arcade-cursor-enabled');

    let x = -100;
    let y = -100;
    let visible = false;
    let swinging = false;
    let mode: CursorMode = 'default';
    let swingTimer: number | null = null;

    const detectMode = (el: EventTarget | null): CursorMode => {
      if (!(el instanceof Element)) return 'default';
      if (el.closest(DISABLED_SELECTOR)) return 'disabled';
      if (el.closest(TEXT_SELECTOR)) return 'text';
      if (el.closest('select')) return 'select';
      if (el.closest(INTERACTIVE_SELECTOR)) return 'interactive';
      return 'default';
    };

    const syncDom = () => {
      const node = cursorRef.current;
      if (!node) return;
      node.style.opacity = visible ? '1' : '0';
      // 1:1 exact native pointer coordinate — zero lag, zero floaty drift
      node.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      node.dataset.mode = mode;
      node.dataset.swing = swinging ? 'true' : 'false';
    };

    const spawnBonk = (bx: number, by: number) => {
      const layer = sparkLayerRef.current;
      if (!layer) return;

      const ring = document.createElement('span');
      ring.className = 'arcade-bonk-ring';
      ring.style.left = `${bx}px`;
      ring.style.top = `${by}px`;
      layer.appendChild(ring);
      window.setTimeout(() => ring.remove(), 280);

      BONK_SPARKS.forEach((s) => {
        const spark = document.createElement('span');
        spark.className = 'arcade-click-spark';
        spark.style.left = `${bx}px`;
        spark.style.top = `${by}px`;
        spark.style.width = `${s.size}px`;
        spark.style.height = `${s.size}px`;
        spark.style.backgroundColor = s.color;
        spark.style.setProperty('--spark-x', `${s.dx}px`);
        spark.style.setProperty('--spark-y', `${s.dy}px`);
        layer.appendChild(spark);
        window.setTimeout(() => spark.remove(), 300);
      });
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      x = e.clientX;
      y = e.clientY;
      visible = true;
      mode = detectMode(e.target);
      syncDom();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      x = e.clientX;
      y = e.clientY;
      mode = detectMode(e.target);
      swinging = true;
      syncDom();

      if (swingTimer !== null) window.clearTimeout(swingTimer);
      swingTimer = window.setTimeout(() => {
        swinging = false;
        syncDom();
      }, 130);

      if (mode === 'default' || mode === 'interactive' || mode === 'select') {
        spawnBonk(e.clientX, e.clientY);
      }
    };

    const onPointerUp = () => {
      if (swinging) {
        swinging = false;
        syncDom();
      }
    };

    const onPointerLeave = () => {
      visible = false;
      swinging = false;
      syncDom();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('blur', onPointerLeave);

    return () => {
      if (swingTimer !== null) window.clearTimeout(swingTimer);
      document.documentElement.classList.remove('arcade-cursor-enabled');
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('blur', onPointerLeave);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div className="arcade-cursor-layer" aria-hidden="true">
      {/* Bonk impact ring & spark burst container */}
      <div ref={sparkLayerRef} className="fixed inset-0 pointer-events-none z-[120]" />

      {/* Unified zero-lag themed cursor container positioned at exact (x, y) */}
      <div ref={cursorRef} className="arcade-cursor-root" data-mode="default" data-swing="false">
        {/* 1. Classic Whac-A-Mole Arcade Mallet (Default & Interactive Pointer) */}
        <div className="arcade-variant arcade-variant-mallet">
          <svg
            width="38"
            height="38"
            viewBox="0 0 38 38"
            fill="none"
            className="arcade-mallet-svg"
          >
            {/* Hard comic offset shadow */}
            <g transform="translate(2 2)" opacity="0.9">
              <rect x="19" y="13" width="6" height="20" rx="2" transform="rotate(-12 19 13)" fill="var(--shadow-color)" />
              <rect x="3" y="4" width="24" height="14" rx="4" transform="rotate(-12 15 11)" fill="var(--shadow-color)" />
            </g>

            {/* Wooden / Arcade Grip Handle */}
            <rect
              x="17"
              y="13"
              width="6"
              height="20"
              rx="2.5"
              transform="rotate(-12 19 13)"
              fill="var(--accent-warn)"
              stroke="var(--ink)"
              strokeWidth="2.2"
            />
            {/* Handle Grip Stripes */}
            <line
              x1="20.5"
              y1="25"
              x2="25.5"
              y2="24"
              stroke="var(--ink)"
              strokeWidth="1.8"
            />
            <line
              x1="21.2"
              y1="28.5"
              x2="26.2"
              y2="27.5"
              stroke="var(--ink)"
              strokeWidth="1.8"
            />

            {/* Chunky Mallet Head */}
            <g transform="rotate(-12 15 11)">
              <rect
                x="3"
                y="4"
                width="24"
                height="14"
                rx="4"
                className="arcade-mallet-head"
                stroke="var(--ink)"
                strokeWidth="2.4"
              />
              {/* Left & Right Rubber Strike Caps (left cap tip sits at exact click hotspot!) */}
              <rect
                x="3"
                y="4"
                width="5.5"
                height="14"
                rx="2"
                fill="var(--accent-warn)"
                stroke="var(--ink)"
                strokeWidth="2"
              />
              <rect
                x="21.5"
                y="4"
                width="5.5"
                height="14"
                rx="2"
                fill="var(--accent-warn)"
                stroke="var(--ink)"
                strokeWidth="2"
              />
              {/* Comic Specular Highlight */}
              <rect x="10.5" y="6.8" width="9" height="2.6" rx="1.2" fill="var(--bg-panel)" opacity="0.82" />
            </g>
          </svg>
        </div>

        {/* 2. Theme-Matched Arcade Text I-Beam Cursor (Inputs, Textareas, Code Editor) */}
        <div className="arcade-variant arcade-variant-text">
          <svg width="20" height="26" viewBox="0 0 20 26" fill="none">
            {/* Hard comic shadow */}
            <path
              d="M5 3H15M10 3V23M5 23H15"
              transform="translate(1.5 1.5)"
              stroke="var(--shadow-color)"
              strokeWidth="4.5"
              strokeLinecap="square"
            />
            {/* Ink outer border */}
            <path
              d="M5 3H15M10 3V23M5 23H15"
              stroke="var(--ink)"
              strokeWidth="5.2"
              strokeLinecap="square"
            />
            {/* Theme-colored arcade caret core */}
            <path
              d="M5.5 3H14.5M10 3V23M5.5 23H14.5"
              stroke="var(--accent-primary)"
              strokeWidth="2.6"
              strokeLinecap="square"
            />
          </svg>
        </div>

        {/* 3. Theme-Matched Arcade Disabled / Blocked Badge */}
        <div className="arcade-variant arcade-variant-disabled">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <circle cx="13" cy="13" r="8.5" fill="var(--shadow-color)" />
            <circle cx="11.5" cy="11.5" r="8.5" fill="var(--bg-panel)" stroke="var(--ink)" strokeWidth="2.4" />
            <line x1="6.5" y1="6.5" x2="16.5" y2="16.5" stroke="var(--accent-danger)" strokeWidth="2.8" strokeLinecap="round" />
            <line x1="16.5" y1="6.5" x2="6.5" y2="16.5" stroke="var(--accent-danger)" strokeWidth="2.8" strokeLinecap="round" />
          </svg>
        </div>

        {/* 4. Theme-Matched Select / Dropdown Pointer */}
        <div className="arcade-variant arcade-variant-select">
          <svg width="26" height="26" viewBox="0 0 26 26" fill="none">
            <path d="M5 4H21L13 20L5 4Z" transform="translate(2 2)" fill="var(--shadow-color)" />
            <path
              d="M4 3H20L12 19L4 3Z"
              fill="var(--accent-secondary)"
              stroke="var(--ink)"
              strokeWidth="2.4"
              strokeLinejoin="miter"
            />
            <rect x="8.5" y="6" width="7" height="2.4" fill="var(--bg-panel)" opacity="0.85" />
          </svg>
        </div>
      </div>
    </div>
  );
}
