import {
  Feather,
  Pause,
  Play,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { LetterRecord } from '../../shared/letterValidation';
import { LETTER_TEMPLATES } from '../data/templates';

export type ActiveTab = 'tree' | 'letters' | 'templates' | 'guide';

export interface WolloNavbarProps {
  activeTab: ActiveTab;
  letterCount: number;
  autoRotateEnabled: boolean;
  audioEnabled: boolean;
  reducedMotion: boolean;
  onChangeTab: (tab: ActiveTab) => void;
  onToggleAutoRotate: () => void;
  onToggleAudio: () => void;
  onOpenComposer: () => void;
}

const DESKTOP_TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'tree', label: 'Cây thông 3D' },
  { id: 'letters', label: 'Danh sách thư' },
  { id: 'templates', label: 'Mẫu thư' },
  { id: 'guide', label: 'Cách gửi' },
];

const MOBILE_TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'tree', label: 'Cây thông' },
  { id: 'letters', label: 'Thư' },
  { id: 'templates', label: 'Mẫu thư' },
  { id: 'guide', label: 'Cách gửi' },
];

export function WolloNavbar({
  activeTab,
  letterCount,
  autoRotateEnabled,
  audioEnabled,
  reducedMotion,
  onChangeTab,
  onToggleAutoRotate,
  onToggleAudio,
  onOpenComposer,
}: WolloNavbarProps) {
  const formattedCount = letterCount > 99 ? '99+' : String(letterCount);

  return (
    <>
      {/* Top Floating Bar (Desktop: Merry Christmas emblem + transparent 4-tab bar + glass controls | Mobile: emblem + glass controls) */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-40 px-3 pt-[max(0.85rem,env(safe-area-inset-top,0px))] sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-2 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center lg:gap-3">
          {/* Left festive "Merry Christmas" emblem directly over the night sky */}
          <button
            type="button"
            onClick={() => onChangeTab('tree')}
            aria-label="Merry Christmas — Về Cây thông 3D"
            className="pointer-events-auto group relative inline-flex min-h-[44px] shrink-0 items-center gap-1.5 px-0.5 transition-opacity duration-150 cursor-pointer active:opacity-80 lg:justify-self-start [@media(hover:hover)_and_(pointer:fine)]:hover:opacity-95 sm:gap-2"
          >
            {/* Left holly sprig with serrated emerald leaves & glossy ruby berries */}
            <svg
              viewBox="0 0 36 32"
              className="h-6 w-6 shrink-0 drop-shadow-[0_2px_6px_rgba(4,10,24,0.65)] sm:h-7 sm:w-7"
              fill="none"
              aria-hidden="true"
            >
              {/* Upper-left leaf */}
              <path
                d="M17 18C13 13 6 12 3 9C5 13 4 17 7 20C10 22 14 21 17 18Z"
                fill="#2B8A56"
              />
              <path
                d="M16.2 17.6C12.2 14.5 7.8 12.2 4.6 10.2"
                stroke="#F2D28B"
                strokeWidth="0.9"
                strokeLinecap="round"
                strokeOpacity="0.65"
              />
              {/* Upper-right lighter emerald leaf */}
              <path
                d="M19 17C20 11 26 7 31 6C29 11 31 15 28 18C25 20 21 19 19 17Z"
                fill="#45B073"
              />
              <path
                d="M19.8 16.4C22.8 12.8 26.2 9.4 29.5 7.4"
                stroke="#F7E4B0"
                strokeWidth="0.9"
                strokeLinecap="round"
                strokeOpacity="0.7"
              />
              {/* Subtle pine needles peeking underneath */}
              <path
                d="M18 20L14 28M18 20L22 27M18 20L18 29"
                stroke="#2E7D4F"
                strokeWidth="1.2"
                strokeLinecap="round"
                strokeOpacity="0.8"
              />
              {/* 3 glossy ruby red berries */}
              <circle cx="15.2" cy="18.8" r="3.1" fill="#DC2638" />
              <circle cx="20.6" cy="19.2" r="3.1" fill="#C91D30" />
              <circle cx="17.8" cy="15.1" r="3.2" fill="#E33245" />
              {/* Tiny white specular highlights */}
              <circle cx="14.2" cy="17.8" r="0.9" fill="#FFFFFF" fillOpacity="0.85" />
              <circle cx="19.6" cy="18.1" r="0.85" fill="#FFFFFF" fillOpacity="0.78" />
              <circle cx="16.8" cy="14" r="0.95" fill="#FFFFFF" fillOpacity="0.9" />
            </svg>

            {/* Wordmark + surrounding twinkling star, snowflake & golden-red flourish */}
            <span className="relative inline-flex flex-col items-center">
              <span className="relative inline-flex items-center">
                {/* Tiny upper-left icy snowflake */}
                <svg
                  viewBox="0 0 16 16"
                  className="pointer-events-none mr-0.5 hidden h-3 w-3 shrink-0 text-[#CFE6FF]/90 sm:block"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M8 1.5V14.5M2.37 4.75L13.63 11.25M13.63 4.75L2.37 11.25"
                    stroke="currentColor"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                  />
                  <circle cx="8" cy="8" r="1.4" fill="currentColor" />
                </svg>

                <span className="bg-gradient-to-b from-white via-[#FFF7E2] to-[#F7D78C] bg-clip-text font-script text-[1.16rem] font-bold leading-none tracking-[0.01em] text-transparent whitespace-nowrap drop-shadow-[0_2px_10px_rgba(5,9,20,0.78)] sm:text-[1.5rem] lg:text-[1.68rem]">
                  Merry Christmas
                </span>

                {/* Glowing 4-point Bethlehem gold star */}
                <svg
                  viewBox="0 0 20 20"
                  className="holiday-twinkle pointer-events-none -mt-3 -ml-0.5 h-3.5 w-3.5 shrink-0 text-[#FFE184] drop-shadow-[0_0_8px_rgba(255,225,132,0.85)] sm:-mt-4 sm:h-4 sm:w-4"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M10 1L11.8 7.8L18.5 10L11.8 12.2L10 19L8.2 12.2L1.5 10L8.2 7.8L10 1Z" />
                </svg>
              </span>

              {/* Thin golden-red curved festive underline flourish */}
              <svg
                viewBox="0 0 180 12"
                className="pointer-events-none -mt-0.5 h-[7px] w-[108px] opacity-90 sm:h-[9px] sm:w-[148px] lg:w-[164px]"
                fill="none"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="holiday-flourish-grad" x1="0" y1="0" x2="180" y2="0" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#DC2638" stopOpacity="0" />
                    <stop offset="22%" stopColor="#E64A5A" stopOpacity="0.88" />
                    <stop offset="50%" stopColor="#FFE184" stopOpacity="0.98" />
                    <stop offset="78%" stopColor="#E64A5A" stopOpacity="0.88" />
                    <stop offset="100%" stopColor="#DC2638" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path
                  d="M6 4.5C46 10.5 134 10.5 174 4.5"
                  stroke="url(#holiday-flourish-grad)"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                <circle cx="90" cy="8.2" r="2" fill="#FFE184" />
                <circle cx="62" cy="7.6" r="1" fill="#F9B5BC" fillOpacity="0.85" />
                <circle cx="118" cy="7.6" r="1" fill="#F9B5BC" fillOpacity="0.85" />
              </svg>
            </span>

            {/* Extra delicate snowflake trailing on desktop */}
            <svg
              viewBox="0 0 16 16"
              className="pointer-events-none -mb-2 hidden h-3 w-3 shrink-0 text-[#CFE6FF]/75 lg:block"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M8 2V14M2.8 5L13.2 11M13.2 5L2.8 11"
                stroke="currentColor"
                strokeWidth="1.15"
                strokeLinecap="round"
              />
            </svg>
          </button>

          {/* Center Transparent / Borderless Glass 4-Tab Bar (Desktop & Tablet >= 768px) */}
          <nav
            role="tablist"
            aria-label="Điều hướng chính"
            className="pointer-events-auto hidden items-center gap-1 rounded-full border border-white/14 bg-[#071226]/22 p-1 backdrop-blur-md shadow-[0_8px_28px_rgba(4,10,24,0.2)] md:inline-flex lg:justify-self-center"
          >
            {DESKTOP_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onChangeTab(tab.id)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-2.5 text-[0.82rem] font-medium whitespace-nowrap transition-[background-color,border-color,color,transform] duration-150 cursor-pointer active:scale-[0.97] motion-reduce:active:scale-100 lg:px-4 lg:text-[0.85rem] ${
                    isActive
                      ? 'border-white/28 bg-white/16 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]'
                      : 'border-transparent bg-transparent text-white/80 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/10 [@media(hover:hover)_and_(pointer:fine)]:hover:text-white'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.id === 'letters' && (
                    <span
                      className={`tabular-nums rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-white/12 text-white/90'
                      }`}
                    >
                      {formattedCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Transparent Glass Utility Controls + Frosted Capsule CTA */}
          <div className="pointer-events-auto flex shrink-0 items-center gap-1.5 sm:gap-2 lg:justify-self-end">
            {/* Auto-Rotate Toggle */}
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
              className={`btn-sky-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                reducedMotion ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'
              }`}
            >
              {autoRotateEnabled && !reducedMotion ? (
                <Pause className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Play className="h-[18px] w-[18px] translate-x-[1px]" strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>

            {/* Christmas Audio Toggle */}
            <button
              type="button"
              onClick={onToggleAudio}
              aria-pressed={audioEnabled}
              aria-label={audioEnabled ? 'Tắt âm thanh Giáng sinh' : 'Bật âm thanh Giáng sinh'}
              title={audioEnabled ? 'Tắt âm thanh' : 'Bật âm thanh'}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-[transform,background-color,border-color,color,box-shadow] duration-150 cursor-pointer active:scale-[0.95] motion-reduce:active:scale-100 ${
                audioEnabled
                  ? 'border border-[#FFE099]/55 bg-[#FFE099]/18 text-[#FFE4A3] backdrop-blur-md shadow-[0_0_18px_rgba(255,214,120,0.22)]'
                  : 'btn-sky-icon'
              }`}
            >
              {audioEnabled ? (
                <Volume2 className="h-[18px] w-[18px]" strokeWidth={1.85} aria-hidden="true" />
              ) : (
                <VolumeX className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>

            {/* Transparent Frosted Glass Composer CTA */}
            <button
              type="button"
              onClick={onOpenComposer}
              className="btn-glass-cta inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 px-3 text-[0.82rem] font-medium whitespace-nowrap cursor-pointer sm:px-5 sm:text-[0.84rem]"
            >
              <Feather className="h-4 w-4 shrink-0 text-[#FFE184]" strokeWidth={1.8} aria-hidden="true" />
              <span className="sm:hidden">Viết thư</span>
              <span className="hidden sm:inline">Viết thư ngay</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Floating Bottom Transparent Glass 4-Tab Bar (< 768px) */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[max(0.85rem,env(safe-area-inset-bottom,0px))] md:hidden">
        <nav
          role="tablist"
          aria-label="Chuyển mục hiển thị"
          className="pointer-events-auto grid w-full max-w-[384px] grid-cols-4 gap-1 rounded-full border border-white/20 bg-[#071226]/46 p-1.5 backdrop-blur-xl shadow-[0_12px_36px_rgba(4,10,24,0.34)]"
        >
          {MOBILE_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onChangeTab(tab.id)}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-full border px-1 text-[0.74rem] font-medium whitespace-nowrap transition-[background-color,border-color,color,transform] duration-150 cursor-pointer active:scale-[0.96] motion-reduce:active:scale-100 ${
                  isActive
                    ? 'border-white/30 bg-white/20 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                    : 'border-transparent bg-transparent text-white/82'
                }`}
              >
                <span>{tab.label}</span>
                {tab.id === 'letters' && (
                  <span
                    className={`tabular-nums rounded-full px-1 py-[1px] text-[10px] font-semibold leading-none ${
                      isActive
                        ? 'bg-white/22 text-white'
                        : 'bg-white/14 text-white/90'
                    }`}
                  >
                    {formattedCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
}

export interface HudOverlayProps {
  hoveredLetter: LetterRecord | null;
  recipientLetter: LetterRecord | null;
  notFoundSlug: string | null;
  onFocusRecipientLetter: () => void;
  onDismissRecipientBanner: () => void;
  onDismissNotFound: () => void;
}

export function HudOverlay({
  hoveredLetter,
  recipientLetter,
  notFoundSlug,
  onFocusRecipientLetter,
  onDismissRecipientBanner,
  onDismissNotFound,
}: HudOverlayProps) {
  if (!recipientLetter && !notFoundSlug && !hoveredLetter) {
    return null;
  }

  const hoveredTemplate = hoveredLetter ? LETTER_TEMPLATES[hoveredLetter.template] : null;
  const recipientTemplate = recipientLetter ? LETTER_TEMPLATES[recipientLetter.template] : null;
  const truncatedSlug =
    notFoundSlug && notFoundSlug.length > 24
      ? `${notFoundSlug.slice(0, 24)}…`
      : notFoundSlug;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2.5 px-4 pb-[calc(max(0.85rem,env(safe-area-inset-bottom,0px))+4.75rem)] md:pb-6 select-none">
      {/* Recipient Welcome Card (crisp Wollo pure-white card) */}
      {recipientLetter && recipientTemplate && (
        <section
          aria-label="Thông báo có thư mới"
          className="pointer-events-auto w-full max-w-[420px] rounded-2xl border border-[#E6E8EE] bg-white/96 px-5 py-4 text-center text-[#0B0C0E] shadow-[0_18px_48px_rgba(5,9,20,0.34)] backdrop-blur-md"
        >
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#6A24FA]/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6A24FA]">
            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Bạn có một lá thư Giáng sinh</span>
          </div>

          <p className="mt-2 font-display text-[1.22rem] font-semibold leading-snug text-[#0B0C0E] break-words sm:text-[1.32rem]">
            {`Từ ${recipientLetter.sender} gửi ${recipientLetter.recipient}`}
          </p>

          <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onFocusRecipientLetter}
              className="btn-wollo-violet inline-flex min-h-[44px] items-center justify-center gap-2 px-5 text-[0.88rem] font-medium cursor-pointer"
            >
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-full border border-white/60"
                style={{ backgroundColor: recipientTemplate.waxColor }}
              />
              <span>Mở thư của bạn</span>
            </button>
            <button
              type="button"
              onClick={onDismissRecipientBanner}
              className="btn-wollo-outline inline-flex min-h-[44px] items-center justify-center px-4 text-[0.86rem] font-medium cursor-pointer"
            >
              Xem cả cây
            </button>
          </div>
        </section>
      )}

      {/* Not-Found Link Banner */}
      {!recipientLetter && notFoundSlug && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto flex w-full max-w-[440px] items-start justify-between gap-3 rounded-2xl border border-[#E6E8EE] bg-white/96 px-4 py-3.5 text-[#0B0C0E] shadow-[0_16px_42px_rgba(5,9,20,0.32)] backdrop-blur-md"
        >
          <div className="min-w-0 text-left">
            <span className="inline-block rounded-full bg-[#F45197]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#B91C67]">
              Không tìm thấy liên kết
            </span>
            <p className="mt-1.5 text-[0.84rem] leading-relaxed text-[#525660] text-pretty">
              Liên kết{' '}
              <span className="font-mono font-medium text-[#0B0C0E] break-all">
                {truncatedSlug}
              </span>{' '}
              không tồn tại hoặc đã bị xóa. Bạn vẫn có thể ngắm cây thông và viết lá thư mới.
            </p>
          </div>
          <button
            type="button"
            onClick={onDismissNotFound}
            aria-label="Đóng thông báo không tìm thấy thư"
            className="btn-wollo-outline flex h-11 w-11 shrink-0 items-center justify-center rounded-xl cursor-pointer"
          >
            <X className="h-4.5 w-4.5" strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Hovered Envelope Preview Pill */}
      {!recipientLetter && hoveredLetter && hoveredTemplate && (
        <div
          aria-hidden="true"
          className="pointer-events-none flex max-w-[90vw] items-center gap-2 rounded-full border border-white/80 bg-white/95 px-4 py-1.5 text-[0.84rem] text-[#0B0C0E] shadow-[0_10px_28px_rgba(5,9,20,0.26)] backdrop-blur-md"
        >
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/15"
            style={{ backgroundColor: hoveredTemplate.waxColor }}
          />
          <span className="font-semibold truncate">{`Gửi ${hoveredLetter.recipient}`}</span>
          <span className="shrink-0 text-[#9AA1B0]">·</span>
          <span className="truncate text-[#525660]">{`từ ${hoveredLetter.sender}`}</span>
        </div>
      )}
    </div>
  );
}
