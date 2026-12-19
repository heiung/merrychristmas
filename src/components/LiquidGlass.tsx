import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { ActiveTab } from './HudOverlay';

export interface LiquidGlassTabItem {
  id: ActiveTab;
  label: string;
  badge?: string;
}

export interface LiquidGlassTabBarProps {
  tabs: LiquidGlassTabItem[];
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
  reducedMotion: boolean;
  variant: 'desktop' | 'mobile';
  ariaLabel: string;
  className?: string;
}

interface TabRect {
  id: ActiveTab;
  left: number;
  top: number;
  width: number;
  height: number;
  center: number;
}

interface PointerSample {
  x: number;
  t: number;
}

interface PhysicsState {
  x: number;
  vx: number;
  w: number;
  vw: number;
  y: number;
  h: number;
  targetX: number;
  targetW: number;
  initialized: boolean;
  dragging: boolean;
  dragMoved: boolean;
  pendingPointerId: number | null;
  capturedPointerId: number | null;
  downX: number;
  grabOffsetX: number;
  history: PointerSample[];
  rafId: number | null;
  lastTime: number;
  suppressClick: boolean;
  energy: number;
}

const DRAG_THRESHOLD_PX = 6;
const SPRING_X_STIFFNESS = 340;
const SPRING_X_DAMPING = 26;
const SPRING_W_STIFFNESS = 360;
const SPRING_W_DAMPING = 30;
const DECELERATION_RATE = 0.99;

function rubberband(overshoot: number, dimension: number, constant = 0.48): number {
  const abs = Math.abs(overshoot);
  if (abs === 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * abs);
}

function projectMomentum(velocityPxPerSec: number, decelerationRate = DECELERATION_RATE): number {
  return (velocityPxPerSec / 1000) * (decelerationRate / (1 - decelerationRate));
}

function updateElementLight(el: HTMLElement, clientX: number, clientY: number, opacity: string): void {
  const rect = el.getBoundingClientRect();
  el.style.setProperty('--lg-x', `${(clientX - rect.left).toFixed(1)}px`);
  el.style.setProperty('--lg-y', `${(clientY - rect.top).toFixed(1)}px`);
  el.style.setProperty('--lg-o', opacity);
}

export function createLiquidPointerHandlers<T extends HTMLElement = HTMLElement>() {
  return {
    onPointerEnter: (e: ReactPointerEvent<T>) => {
      updateElementLight(e.currentTarget, e.clientX, e.clientY, '1');
    },
    onPointerMove: (e: ReactPointerEvent<T>) => {
      updateElementLight(e.currentTarget, e.clientX, e.clientY, '1');
    },
    onPointerDown: (e: ReactPointerEvent<T>) => {
      updateElementLight(e.currentTarget, e.clientX, e.clientY, '1');
    },
    onPointerLeave: (e: ReactPointerEvent<T>) => {
      e.currentTarget.style.setProperty('--lg-o', '0');
    },
    onPointerCancel: (e: ReactPointerEvent<T>) => {
      e.currentTarget.style.setProperty('--lg-o', '0');
    },
  };
}

export function LiquidGlassTabBar({
  tabs,
  activeTab,
  onChangeTab,
  reducedMotion,
  variant,
  ariaLabel,
  className = '',
}: LiquidGlassTabBarProps) {
  const navRef = useRef<HTMLElement>(null);
  const lensRef = useRef<HTMLDivElement>(null);
  const tabBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const rectsRef = useRef<TabRect[]>([]);
  const activeTabRef = useRef<ActiveTab>(activeTab);
  const reducedMotionRef = useRef<boolean>(reducedMotion);
  const [previewTabId, setPreviewTabId] = useState<ActiveTab | null>(null);
  const previewTabRef = useRef<ActiveTab | null>(null);

  const physicsRef = useRef<PhysicsState>({
    x: 0,
    vx: 0,
    w: 0,
    vw: 0,
    y: 4,
    h: 38,
    targetX: 0,
    targetW: 0,
    initialized: false,
    dragging: false,
    dragMoved: false,
    pendingPointerId: null,
    capturedPointerId: null,
    downX: 0,
    grabOffsetX: 0,
    history: [],
    rafId: null,
    lastTime: 0,
    suppressClick: false,
    energy: 0,
  });

  activeTabRef.current = activeTab;
  reducedMotionRef.current = reducedMotion;

  const paintLens = useCallback((p: PhysicsState, isDragScale: boolean) => {
    const lens = lensRef.current;
    const nav = navRef.current;
    if (!lens || !nav || p.w <= 0) return;

    const noMotion = reducedMotionRef.current;
    const clampedEnergy = noMotion ? 0 : Math.min(1, Math.max(0, p.energy));
    const scaleX = noMotion
      ? 1
      : isDragScale
        ? 1.03 + clampedEnergy * 0.09
        : 1 + clampedEnergy * 0.065;
    const scaleY = noMotion
      ? 1
      : isDragScale
        ? 1.07
        : 1 - clampedEnergy * 0.045;

    lens.style.opacity = '1';
    lens.style.top = `${p.y}px`;
    lens.style.height = `${p.h}px`;
    lens.style.width = `${p.w.toFixed(2)}px`;
    lens.style.transform = `translate3d(${p.x.toFixed(2)}px, 0, 0) scaleX(${scaleX.toFixed(4)}) scaleY(${scaleY.toFixed(4)})`;

    nav.style.setProperty('--lg-energy', clampedEnergy.toFixed(3));
    if (isDragScale || (!noMotion && clampedEnergy > 0.04)) {
      nav.style.setProperty('--lg-x', `${(p.x + p.w * 0.5).toFixed(1)}px`);
      nav.style.setProperty('--lg-y', `${(p.y + p.h * 0.36).toFixed(1)}px`);
    }
  }, []);

  const stopLoop = useCallback(() => {
    const p = physicsRef.current;
    if (p.rafId !== null) {
      window.cancelAnimationFrame(p.rafId);
      p.rafId = null;
    }
  }, []);

  const stepFrame = useCallback(
    (now: number) => {
      const p = physicsRef.current;
      const dt = Math.min(0.032, Math.max(0.001, (now - p.lastTime) / 1000));
      p.lastTime = now;

      if (p.dragging) {
        p.energy = Math.min(1, Math.abs(p.vx) / 900 + 0.25);
        paintLens(p, true);
        p.rafId = window.requestAnimationFrame(stepFrame);
        return;
      }

      if (reducedMotionRef.current) {
        p.x = p.targetX;
        p.w = p.targetW;
        p.vx = 0;
        p.vw = 0;
        p.energy = 0;
        paintLens(p, false);
        p.rafId = null;
        return;
      }

      const ax = (p.targetX - p.x) * SPRING_X_STIFFNESS - p.vx * SPRING_X_DAMPING;
      p.vx += ax * dt;
      p.x += p.vx * dt;

      const aw = (p.targetW - p.w) * SPRING_W_STIFFNESS - p.vw * SPRING_W_DAMPING;
      p.vw += aw * dt;
      p.w += p.vw * dt;

      p.energy = Math.min(1, Math.abs(p.vx) / 950);
      paintLens(p, false);

      const settled =
        Math.abs(p.targetX - p.x) < 0.25 &&
        Math.abs(p.vx) < 2 &&
        Math.abs(p.targetW - p.w) < 0.25 &&
        Math.abs(p.vw) < 2;

      if (settled) {
        p.x = p.targetX;
        p.w = p.targetW;
        p.vx = 0;
        p.vw = 0;
        p.energy = 0;
        paintLens(p, false);
        p.rafId = null;
        return;
      }

      p.rafId = window.requestAnimationFrame(stepFrame);
    },
    [paintLens],
  );

  const ensureLoop = useCallback(() => {
    const p = physicsRef.current;
    if (p.rafId === null) {
      p.lastTime = performance.now();
      p.rafId = window.requestAnimationFrame(stepFrame);
    }
  }, [stepFrame]);

  const measureTabs = useCallback(
    (snapToActive: boolean) => {
      const rects: TabRect[] = [];
      for (let i = 0; i < tabs.length; i += 1) {
        const btn = tabBtnRefs.current[i];
        if (!btn) continue;
        const left = btn.offsetLeft;
        const width = btn.offsetWidth;
        if (width <= 0) continue;
        rects.push({
          id: tabs[i].id,
          left,
          top: btn.offsetTop,
          width,
          height: btn.offsetHeight,
          center: left + width * 0.5,
        });
      }
      if (rects.length === 0) return;
      rectsRef.current = rects;

      const target = rects.find((r) => r.id === activeTabRef.current) ?? rects[0];
      const p = physicsRef.current;
      p.y = target.top;
      p.h = target.height;
      p.targetX = target.left;
      p.targetW = target.width;

      if (!p.initialized || snapToActive || reducedMotionRef.current) {
        p.x = target.left;
        p.w = target.width;
        p.vx = 0;
        p.vw = 0;
        p.energy = 0;
        p.initialized = true;
        paintLens(p, false);
      } else if (!p.dragging) {
        ensureLoop();
      }
    },
    [ensureLoop, paintLens, tabs],
  );

  // Measure immediately on mount and when tab labels/badges change
  useLayoutEffect(() => {
    measureTabs(!physicsRef.current.initialized);
  }, [measureTabs, tabs]);

  // Animate lens smoothly whenever activeTab prop changes
  useEffect(() => {
    const rects = rectsRef.current;
    if (rects.length === 0) {
      measureTabs(false);
      return;
    }
    const target = rects.find((r) => r.id === activeTab);
    if (!target) return;

    const p = physicsRef.current;
    p.y = target.top;
    p.h = target.height;
    p.targetX = target.left;
    p.targetW = target.width;

    if (!p.initialized || reducedMotionRef.current) {
      p.x = target.left;
      p.w = target.width;
      p.vx = 0;
      p.vw = 0;
      p.energy = 0;
      p.initialized = true;
      paintLens(p, false);
      return;
    }

    if (!p.dragging) {
      ensureLoop();
    }
  }, [activeTab, ensureLoop, measureTabs, paintLens]);

  // Re-measure on resize and webfont load so pill aligns accurately
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    const ro = new ResizeObserver(() => {
      measureTabs(true);
    });
    ro.observe(nav);

    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) {
          measureTabs(true);
        }
      });
    }

    return () => {
      cancelled = true;
      ro.disconnect();
      stopLoop();
    };
  }, [measureTabs, stopLoop]);

  const findNearestRect = (centerX: number): TabRect | null => {
    const rects = rectsRef.current;
    if (rects.length === 0) return null;
    let best = rects[0];
    let bestDist = Math.abs(centerX - best.center);
    for (let i = 1; i < rects.length; i += 1) {
      const dist = Math.abs(centerX - rects[i].center);
      if (dist < bestDist) {
        bestDist = dist;
        best = rects[i];
      }
    }
    return best;
  };

  const computeInterpolatedWidth = (centerX: number): number => {
    const rects = rectsRef.current;
    if (rects.length === 0) return physicsRef.current.w;
    if (centerX <= rects[0].center) return rects[0].width;
    const last = rects[rects.length - 1];
    if (centerX >= last.center) return last.width;

    for (let i = 0; i < rects.length - 1; i += 1) {
      const a = rects[i];
      const b = rects[i + 1];
      if (centerX >= a.center && centerX <= b.center) {
        const span = Math.max(1, b.center - a.center);
        const t = (centerX - a.center) / span;
        return a.width + (b.width - a.width) * t;
      }
    }
    return physicsRef.current.w;
  };

  const computeReleaseVelocity = (): number => {
    const history = physicsRef.current.history;
    if (history.length < 2) return 0;
    const now = performance.now();
    const recent = history.filter((s) => now - s.t <= 95);
    const samples = recent.length >= 2 ? recent : history.slice(-2);
    const first = samples[0];
    const last = samples[samples.length - 1];
    const dtSec = (last.t - first.t) / 1000;
    if (dtSec < 0.004) return 0;
    const raw = (last.x - first.x) / dtSec;
    return Math.max(-2200, Math.min(2200, raw));
  };

  const finishDrag = useCallback(
    (navEl: HTMLElement, pointerId: number, commit: boolean) => {
      const p = physicsRef.current;
      const lens = lensRef.current;

      if (p.capturedPointerId === pointerId && navEl.hasPointerCapture(pointerId)) {
        try {
          navEl.releasePointerCapture(pointerId);
        } catch {
          // Ignore if already released by browser
        }
      }

      const wasDrag = p.dragging;
      p.pendingPointerId = null;
      p.capturedPointerId = null;
      p.dragging = false;
      p.dragMoved = false;

      if (lens) {
        lens.dataset.dragging = 'false';
      }

      if (previewTabRef.current !== null) {
        previewTabRef.current = null;
        setPreviewTabId(null);
      }

      if (!wasDrag) return;

      const rects = rectsRef.current;
      if (rects.length === 0) return;

      const releaseVelocity = commit ? computeReleaseVelocity() : 0;
      const currentCenter = p.x + p.w * 0.5;
      const projectedCenter =
        commit && !reducedMotionRef.current
          ? currentCenter + projectMomentum(releaseVelocity)
          : currentCenter;

      const targetRect =
        (commit ? findNearestRect(projectedCenter) : rects.find((r) => r.id === activeTabRef.current)) ??
        rects[0];

      p.targetX = targetRect.left;
      p.targetW = targetRect.width;
      p.y = targetRect.top;
      p.h = targetRect.height;
      p.vx = reducedMotionRef.current ? 0 : releaseVelocity * 0.85;
      p.history = [];

      // Suppress the synthetic click event fired after pointer drag release
      p.suppressClick = true;
      window.requestAnimationFrame(() => {
        physicsRef.current.suppressClick = false;
      });

      if (commit && targetRect.id !== activeTabRef.current) {
        onChangeTab(targetRect.id);
      }

      ensureLoop();
    },
    [ensureLoop, onChangeTab],
  );

  const handlePointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    e.stopPropagation();
    const nav = navRef.current;
    if (!nav) return;
    updateElementLight(nav, e.clientX, e.clientY, '1');

    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (rectsRef.current.length === 0) {
      measureTabs(true);
    }

    const navRect = nav.getBoundingClientRect();
    const localX = e.clientX - navRect.left;
    const p = physicsRef.current;

    p.pendingPointerId = e.pointerId;
    p.downX = e.clientX;
    p.dragMoved = false;
    p.history = [{ x: p.x, t: performance.now() }];

    if (localX >= p.x && localX <= p.x + p.w) {
      p.grabOffsetX = localX - p.x;
    } else {
      const targetAtPoint = findNearestRect(localX);
      p.grabOffsetX = (targetAtPoint ? targetAtPoint.width : p.w) * 0.5;
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const nav = navRef.current;
    if (!nav) return;
    updateElementLight(nav, e.clientX, e.clientY, '1');

    const p = physicsRef.current;
    if (p.pendingPointerId !== e.pointerId && p.capturedPointerId !== e.pointerId) return;

    const deltaX = Math.abs(e.clientX - p.downX);
    if (!p.dragging && deltaX > DRAG_THRESHOLD_PX) {
      p.dragging = true;
      p.dragMoved = true;
      p.capturedPointerId = e.pointerId;
      try {
        nav.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }
      if (lensRef.current) {
        lensRef.current.dataset.dragging = 'true';
      }
      ensureLoop();
    }

    if (!p.dragging) return;

    const rects = rectsRef.current;
    if (rects.length === 0) return;

    const navRect = nav.getBoundingClientRect();
    const localX = e.clientX - navRect.left;
    const minX = rects[0].left;
    const maxX = rects[rects.length - 1].left;

    const rawX = localX - p.grabOffsetX;
    let nextX = rawX;
    if (rawX < minX) {
      nextX = reducedMotionRef.current ? minX : minX + rubberband(rawX - minX, 72);
    } else if (rawX > maxX) {
      nextX = reducedMotionRef.current ? maxX : maxX + rubberband(rawX - maxX, 72);
    }

    const now = performance.now();
    const prevSample = p.history[p.history.length - 1];
    if (prevSample) {
      const dtSec = Math.max(0.004, (now - prevSample.t) / 1000);
      p.vx = (nextX - prevSample.x) / dtSec;
    }

    p.x = nextX;
    const desiredWidth = computeInterpolatedWidth(nextX + p.w * 0.5);
    p.w = desiredWidth;
    p.energy = reducedMotionRef.current ? 0 : Math.min(1, Math.abs(p.vx) / 900 + 0.25);

    p.history.push({ x: nextX, t: now });
    if (p.history.length > 6) {
      p.history.shift();
    }

    const nearest = findNearestRect(nextX + p.w * 0.5);
    if (nearest && nearest.id !== previewTabRef.current) {
      previewTabRef.current = nearest.id;
      setPreviewTabId(nearest.id);
    }

    paintLens(p, true);
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    const nav = navRef.current;
    if (!nav) return;
    if (
      physicsRef.current.pendingPointerId === e.pointerId ||
      physicsRef.current.capturedPointerId === e.pointerId
    ) {
      finishDrag(nav, e.pointerId, true);
    }
  };

  const handlePointerCancel = (e: ReactPointerEvent<HTMLElement>) => {
    const nav = navRef.current;
    if (!nav) return;
    nav.style.setProperty('--lg-o', '0');
    if (
      physicsRef.current.pendingPointerId === e.pointerId ||
      physicsRef.current.capturedPointerId === e.pointerId
    ) {
      finishDrag(nav, e.pointerId, false);
    }
  };

  const handlePointerLeave = (e: ReactPointerEvent<HTMLElement>) => {
    if (!physicsRef.current.dragging) {
      e.currentTarget.style.setProperty('--lg-o', '0');
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (index + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const targetTab = tabs[nextIdx];
      tabBtnRefs.current[nextIdx]?.focus();
      onChangeTab(targetTab.id);
    }
  };

  const highlightedTab = previewTabId ?? activeTab;
  const isDesktop = variant === 'desktop';

  return (
    <nav
      ref={navRef}
      role="tablist"
      aria-label={ariaLabel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerLeave={handlePointerLeave}
      className={`lg-shell touch-none select-none ${
        isDesktop
          ? 'hidden md:inline-flex items-center gap-0.5 rounded-full p-1'
          : 'lg-shell-snow grid w-full max-w-[388px] grid-cols-4 gap-0.5 rounded-full p-1.5'
      } ${className}`}
    >
      {/* Draggable / Spring-Gliding Liquid Glass Active Lens */}
      <div
        ref={lensRef}
        data-dragging="false"
        aria-hidden="true"
        className="lg-active-lens"
        style={{ opacity: 0, width: 0 }}
      />

      {tabs.map((tab, index) => {
        const isSelected = activeTab === tab.id;
        const isHighlighted = highlightedTab === tab.id;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              tabBtnRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            onClick={(e) => {
              if (physicsRef.current.suppressClick) {
                e.preventDefault();
                e.stopPropagation();
                return;
              }
              onChangeTab(tab.id);
            }}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={`relative z-[2] inline-flex items-center justify-center rounded-full whitespace-nowrap transition-[color,opacity,transform] duration-150 cursor-pointer active:scale-[0.96] motion-reduce:active:scale-100 ${
              isDesktop
                ? 'min-h-[44px] gap-1.5 px-3 text-[0.95rem] font-bold lg:px-4 lg:text-[1rem]'
                : 'min-h-[44px] gap-1 px-1.5 text-[0.875rem] font-bold [text-shadow:0_1px_4px_rgba(4,10,24,0.62)]'
            } ${
              isHighlighted
                ? 'text-white drop-shadow-[0_1px_4px_rgba(4,10,24,0.45)]'
                : 'text-white/82 [@media(hover:hover)_and_(pointer:fine)]:hover:text-white'
            }`}
          >
            <span>{tab.label}</span>
            {tab.badge && (
              <span
                className={`tabular-nums rounded-full font-extrabold leading-none transition-colors duration-150 ${
                  isDesktop ? 'px-2 py-0.5 text-[0.875rem]' : 'px-1.5 py-0.5 text-[0.75rem]'
                } ${
                  isHighlighted
                    ? 'bg-white/26 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4)]'
                    : 'bg-white/14 text-white/90'
                }`}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
