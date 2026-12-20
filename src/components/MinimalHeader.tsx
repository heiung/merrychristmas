import { useMemo, type PointerEvent as ReactPointerEvent } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';

function updateButtonLight(
  el: HTMLElement,
  clientX: number,
  clientY: number,
  opacity: string,
): void {
  const rect = el.getBoundingClientRect();
  el.style.setProperty('--lg-x', `${(clientX - rect.left).toFixed(1)}px`);
  el.style.setProperty('--lg-y', `${(clientY - rect.top).toFixed(1)}px`);
  el.style.setProperty('--lg-o', opacity);
}

function createHeaderButtonPointerHandlers<T extends HTMLElement = HTMLElement>() {
  return {
    onPointerEnter: (e: ReactPointerEvent<T>) => {
      updateButtonLight(e.currentTarget, e.clientX, e.clientY, '1');
    },
    onPointerMove: (e: ReactPointerEvent<T>) => {
      updateButtonLight(e.currentTarget, e.clientX, e.clientY, '1');
    },
    onPointerDown: (e: ReactPointerEvent<T>) => {
      updateButtonLight(e.currentTarget, e.clientX, e.clientY, '1');
    },
    onPointerLeave: (e: ReactPointerEvent<T>) => {
      e.currentTarget.style.setProperty('--lg-o', '0');
    },
    onPointerCancel: (e: ReactPointerEvent<T>) => {
      e.currentTarget.style.setProperty('--lg-o', '0');
    },
  };
}

export interface MinimalHeaderProps {
  autoRotateEnabled: boolean;
  audioEnabled: boolean;
  reducedMotion: boolean;
  showAutoRotate?: boolean;
  onToggleAutoRotate: () => void;
  onToggleAudio: () => void;
}

/**
 * Minimal top-right stage controls (auto-rotate when 3D is active + sound)
 * shared across the Home (/) and Tree (/cay/:slug) routes per spec §8 & §11.
 */
export function MinimalHeader({
  autoRotateEnabled,
  audioEnabled,
  reducedMotion,
  showAutoRotate = true,
  onToggleAutoRotate,
  onToggleAudio,
}: MinimalHeaderProps) {
  const liquidHandlers = useMemo(() => createHeaderButtonPointerHandlers<HTMLButtonElement>(), []);

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-end pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] pt-[max(0.75rem,env(safe-area-inset-top,0px))] sm:pr-[max(1rem,env(safe-area-inset-right,0px))] sm:pt-[max(0.9rem,env(safe-area-inset-top,0px))]">
      <div className="pointer-events-auto flex shrink-0 items-center gap-2">
          {showAutoRotate && (
            <button
              type="button"
              onClick={onToggleAutoRotate}
              disabled={reducedMotion}
              aria-pressed={reducedMotion ? undefined : autoRotateEnabled}
              aria-label={
                reducedMotion
                  ? 'Tự xoay đã tắt do cài đặt giảm chuyển động'
                  : autoRotateEnabled
                    ? 'Tạm dừng tự động xoay cây'
                    : 'Bật tự động xoay cây'
              }
              title={
                reducedMotion
                  ? 'Đã tắt tự xoay theo tùy chọn giảm chuyển động của thiết bị'
                  : autoRotateEnabled
                    ? 'Tạm dừng tự xoay'
                    : 'Tự xoay cây'
              }
              {...liquidHandlers}
              className={`lg-icon-btn flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                reducedMotion ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'
              }`}
            >
              {autoRotateEnabled && !reducedMotion ? (
                <Pause className="relative z-[2] h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Play
                  className="relative z-[2] h-[18px] w-[18px] translate-x-[1px]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleAudio}
            aria-pressed={audioEnabled}
            aria-label={audioEnabled ? 'Tắt âm thanh Giáng sinh' : 'Bật âm thanh Giáng sinh'}
            title={audioEnabled ? 'Tắt âm thanh' : 'Bật âm thanh'}
            {...liquidHandlers}
            className={`lg-icon-btn flex h-11 w-11 shrink-0 items-center justify-center rounded-full cursor-pointer ${
              audioEnabled ? 'lg-icon-btn-warm' : ''
            }`}
          >
            {audioEnabled ? (
              <Volume2 className="relative z-[2] h-[18px] w-[18px]" strokeWidth={1.85} aria-hidden="true" />
            ) : (
              <VolumeX className="relative z-[2] h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>
      </div>
    </header>
  );
}
