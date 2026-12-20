import { useMemo } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { createLiquidPointerHandlers } from './LiquidGlass';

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
  const liquidHandlers = useMemo(() => createLiquidPointerHandlers<HTMLButtonElement>(), []);

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-40 px-3 pt-[max(0.85rem,env(safe-area-inset-top,0px))] sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-[1380px] items-center justify-end">
        <div className="pointer-events-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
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
      </div>
    </header>
  );
}
