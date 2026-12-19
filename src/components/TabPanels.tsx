import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, Feather, Mail, X } from 'lucide-react';
import type { LetterRecord, TemplateId } from '../../shared/letterValidation';
import { LETTER_TEMPLATES, TEMPLATE_LIST } from '../data/templates';
import type { ActiveTab } from './HudOverlay';

type PanelTab = Exclude<ActiveTab, 'tree'>;

export interface TabPanelsProps {
  activeTab: ActiveTab;
  disabled?: boolean;
  letters: LetterRecord[];
  activeSlug: string | null;
  highlightedSlug: string | null;
  onClose: () => void;
  onChangeTab: (tab: ActiveTab) => void;
  onSelectLetter: (letter: LetterRecord) => void;
  onOpenComposer: (templateId?: TemplateId) => void;
}

const EXIT_DURATION_MS = 190;

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

function formatShortDate(isoDate: string): string {
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return '';
  return SHORT_DATE_FORMATTER.format(new Date(parsed));
}

export function TabPanels({
  activeTab,
  disabled = false,
  letters,
  activeSlug,
  highlightedSlug,
  onClose,
  onChangeTab,
  onSelectLetter,
  onOpenComposer,
}: TabPanelsProps) {
  const titleId = useId();
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const isOpen = activeTab !== 'tree';
  const [mounted, setMounted] = useState(isOpen);
  const [animState, setAnimState] = useState<'closed' | 'open' | 'closing'>(
    isOpen ? 'open' : 'closed',
  );
  const [displayedTab, setDisplayedTab] = useState<PanelTab>(
    isOpen ? activeTab : 'letters',
  );
  const [letterFilter, setLetterFilter] = useState<'all' | 'user' | 'sample'>('all');

  useEffect(() => {
    if (activeTab !== 'tree') {
      setDisplayedTab(activeTab);
    }
  }, [activeTab]);

  useEffect(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (isOpen) {
      if (!mounted) {
        previousFocusRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setMounted(true);
        setAnimState('closed');
        rafRef.current = window.requestAnimationFrame(() => {
          setAnimState('open');
          rafRef.current = null;
        });
      } else {
        setAnimState('open');
      }
    } else if (mounted) {
      setAnimState('closing');
      exitTimerRef.current = window.setTimeout(() => {
        setMounted(false);
        setAnimState('closed');
        exitTimerRef.current = null;
        if (previousFocusRef.current && previousFocusRef.current.isConnected) {
          previousFocusRef.current.focus();
        }
      }, EXIT_DURATION_MS);
    }

    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isOpen, mounted]);

  useEffect(() => {
    if (!mounted || !isOpen || disabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mounted, isOpen, disabled, onClose]);

  const filteredLetters = useMemo(() => {
    if (letterFilter === 'all') return letters;
    if (letterFilter === 'user') return letters.filter((item) => !item.isSample);
    return letters.filter((item) => item.isSample);
  }, [letters, letterFilter]);

  if (!mounted) return null;

  const widthClass =
    displayedTab === 'letters'
      ? 'max-w-[560px]'
      : displayedTab === 'templates'
        ? 'max-w-[920px]'
        : 'max-w-[880px]';

  return (
    <div
      className={`fixed inset-0 z-30 flex items-start justify-center px-3 pt-[calc(max(0.85rem,env(safe-area-inset-top,0px))+4.5rem)] pb-[calc(max(0.85rem,env(safe-area-inset-bottom,0px))+5rem)] sm:px-6 md:pt-[86px] md:pb-8 ${
        isOpen ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      role="presentation"
    >
      {/* Dimmed backdrop */}
      <div
        data-state={animState}
        onClick={onClose}
        aria-hidden="true"
        className="modal-backdrop absolute inset-0 bg-[#050914]/40 backdrop-blur-[3px]"
      />

      {/* Centered Wollo Floating Card */}
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-state={animState}
        className={`modal-surface relative flex max-h-full w-full ${widthClass} flex-col overflow-hidden rounded-[28px] border border-[#E6E8EE] bg-white text-[#0B0C0E] shadow-[0_28px_80px_rgba(5,9,20,0.42)]`}
      >
        {displayedTab === 'letters' && (
          <>
            <header className="shrink-0 border-b border-[#ECEDF2] px-5 pt-4 pb-3.5 sm:px-6">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <h2
                    id={titleId}
                    className="font-display text-[1.22rem] font-medium tracking-[-0.02em] text-[#0B0C0E] truncate sm:text-[1.35rem]"
                  >
                    Những lá thư trên cây
                  </h2>
                  <span className="tabular-nums inline-flex h-6 min-w-[24px] shrink-0 items-center justify-center rounded-full bg-[#FFD428] px-2 text-[0.74rem] font-semibold text-[#0B0C0E]">
                    {letters.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Đóng danh sách thư"
                  className="btn-wollo-outline flex h-11 w-11 shrink-0 items-center justify-center rounded-xl cursor-pointer"
                >
                  <X className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
                </button>
              </div>

              <div
                role="tablist"
                aria-label="Lọc danh sách thư"
                className="mt-3 inline-flex items-center rounded-full border border-[#E2E5EC] bg-[#F6F7F9] p-1"
              >
                {(
                  [
                    ['all', 'Tất cả'],
                    ['user', 'Của bạn'],
                    ['sample', 'Thư mẫu'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={letterFilter === key}
                    onClick={() => setLetterFilter(key)}
                    className={`min-h-[32px] rounded-full px-3 text-[0.78rem] font-medium transition-colors cursor-pointer ${
                      letterFilter === key
                        ? 'bg-[#0B0C0E] text-white'
                        : 'text-[#525660] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[#0B0C0E]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </header>

            <div className="scroll-contain flex-1 overflow-y-auto px-4 py-4 sm:px-5">
              {filteredLetters.length === 0 ? (
                <div className="flex min-h-[210px] flex-col items-center justify-center px-4 text-center">
                  <div
                    aria-hidden="true"
                    className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F6F7F9] text-[#6A24FA]"
                  >
                    <Mail className="h-6 w-6" strokeWidth={1.7} />
                  </div>
                  <p className="mt-4 font-display text-[1.15rem] font-medium text-[#0B0C0E]">
                    {letterFilter === 'user'
                      ? 'Bạn chưa có lá thư riêng nào'
                      : 'Chưa có lá thư nào'}
                  </p>
                  <p className="mt-1.5 text-[0.86rem] leading-relaxed text-[#525660] text-pretty">
                    {letterFilter === 'user'
                      ? 'Viết lời chúc đầu tiên để phong bì bay lên treo trên cây thông đêm nay.'
                      : 'Hãy là người đầu tiên gửi lời chúc ấm áp và treo lên cây thông.'}
                  </p>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {filteredLetters.map((item) => {
                    const template = LETTER_TEMPLATES[item.template];
                    const isActive = item.slug === activeSlug;
                    const isHighlighted = item.slug === highlightedSlug;
                    const formattedDate = formatShortDate(item.created_at);

                    return (
                      <li key={item.slug}>
                        <button
                          type="button"
                          onClick={() => onSelectLetter(item)}
                          className={`group flex min-h-[68px] w-full items-center gap-3.5 rounded-2xl border px-3.5 py-3 text-left transition-[transform,border-color,background-color,box-shadow] duration-150 cursor-pointer active:scale-[0.98] motion-reduce:active:scale-100 ${
                            isActive
                              ? 'border-[#6A24FA] bg-white shadow-[0_0_0_2px_rgba(106,36,250,0.14)]'
                              : isHighlighted
                                ? 'border-[#6A24FA]/45 bg-[#6A24FA]/6 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#6A24FA]/10'
                                : 'border-[#E6E8EE] bg-[#F6F7F9] [@media(hover:hover)_and_(pointer:fine)]:hover:border-[#C2C7D4] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-black/15 shadow-inner"
                            style={{ background: template.swatchGradient }}
                          >
                            <span
                              className="h-4 w-4 rounded-full border border-white/60 shadow-sm"
                              style={{ backgroundColor: template.waxColor }}
                            />
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="text-[0.95rem] font-medium text-[#0B0C0E] truncate">
                                {item.recipient}
                              </span>
                              {isHighlighted && (
                                <span className="shrink-0 rounded-full bg-[#6A24FA] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                                  Của bạn
                                </span>
                              )}
                              {!isHighlighted && item.isSample && (
                                <span className="shrink-0 rounded-full border border-[#E2E5EC] bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#525660]">
                                  Mẫu
                                </span>
                              )}
                            </div>

                            <div className="mt-1 flex items-center justify-between gap-2 text-[0.8rem] text-[#525660]">
                              <span className="truncate">{`Từ ${item.sender}`}</span>
                              {formattedDate && (
                                <time
                                  dateTime={item.created_at}
                                  className="tabular-nums shrink-0 text-[0.75rem] text-[#6E7482]"
                                >
                                  {formattedDate}
                                </time>
                              )}
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <footer className="shrink-0 border-t border-[#ECEDF2] bg-white px-5 py-3.5 sm:px-6">
              <button
                type="button"
                onClick={() => onOpenComposer()}
                className="btn-wollo-violet inline-flex min-h-[46px] w-full items-center justify-center gap-2 px-5 text-[0.92rem] font-medium cursor-pointer"
              >
                <Feather className="h-[17px] w-[17px]" strokeWidth={1.75} aria-hidden="true" />
                <span>Viết thư Giáng sinh</span>
              </button>
            </footer>
          </>
        )}

        {displayedTab === 'templates' && (
          <>
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#ECEDF2] px-5 py-4 sm:px-6">
              <div className="min-w-0">
                <h2
                  id={titleId}
                  className="font-display text-[1.22rem] font-medium tracking-[-0.02em] text-[#0B0C0E] sm:text-[1.4rem]"
                >
                  6 Mẫu Giấy Thủ Công
                </h2>
                <p className="mt-0.5 text-[0.84rem] text-[#525660]">
                  Đồng bộ cả mặt thư 2D lẫn phong bì 3D treo trên cây
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng bộ mẫu thư"
                className="btn-wollo-outline flex h-11 w-11 shrink-0 items-center justify-center rounded-xl cursor-pointer"
              >
                <X className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
              </button>
            </header>

            <div className="scroll-contain grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 sm:grid-cols-2 lg:grid-cols-3">
              {TEMPLATE_LIST.map((tpl) => (
                <article
                  key={tpl.id}
                  className="flex flex-col rounded-2xl border border-[#E6E8EE] bg-[#F6F7F9] p-3.5"
                >
                  <div className="flex items-center justify-center rounded-xl bg-[#EEF0F5] p-3">
                    <img
                      src={tpl.cardImage}
                      alt={tpl.name}
                      loading="lazy"
                      className="h-[170px] w-auto object-contain drop-shadow-[0_8px_18px_rgba(11,12,14,0.14)]"
                    />
                  </div>

                  <div className="mt-3 flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/15"
                      style={{ background: tpl.swatchGradient }}
                    />
                    <h3 className="font-display text-[1.02rem] font-medium text-[#0B0C0E] truncate">
                      {tpl.name}
                    </h3>
                  </div>
                  <p className="mt-0.5 text-[0.8rem] text-[#525660]">{tpl.subtitle}</p>

                  <button
                    type="button"
                    onClick={() => onOpenComposer(tpl.id)}
                    className="btn-wollo-outline mt-3 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 px-3 text-[0.84rem] font-medium cursor-pointer"
                  >
                    <span>Viết với mẫu này</span>
                    <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </article>
              ))}
            </div>
          </>
        )}

        {displayedTab === 'guide' && (
          <>
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#ECEDF2] px-5 py-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-2.5">
                <h2
                  id={titleId}
                  className="font-display text-[1.25rem] font-medium tracking-[-0.02em] text-[#0B0C0E] sm:text-[1.45rem]"
                >
                  Cách Gửi Thư
                </h2>
                <span className="inline-flex shrink-0 items-center rounded-full bg-[#FFD428] px-3 py-1 text-[0.76rem] font-semibold text-[#0B0C0E]">
                  3 Bước
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng hướng dẫn gửi thư"
                className="btn-wollo-outline flex h-11 w-11 shrink-0 items-center justify-center rounded-xl cursor-pointer"
              >
                <X className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
              </button>
            </header>

            <div className="scroll-contain flex-1 overflow-y-auto p-5 sm:p-6">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {/* Step 01 — Tangerine */}
                <article className="flex flex-col rounded-[22px] bg-[#F6F7F9] p-3.5">
                  <h3 className="px-1.5 pt-1 pb-3.5 font-display text-[1.05rem] font-normal leading-snug text-[#0B0C0E]">
                    Chọn mẫu giấy &amp; viết lời chúc tiếng Việt
                  </h3>
                  <div className="flex min-h-[178px] flex-1 flex-col justify-between rounded-[18px] bg-[#F46A25] p-5 text-white">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[0.8rem] font-medium text-white/90">
                        Soạn thảo trực quan
                      </span>
                      <svg viewBox="0 0 64 56" className="h-12 w-14 shrink-0" fill="none" aria-hidden="true">
                        <rect x="10" y="10" width="44" height="36" rx="8" fill="#FFFFFF" fillOpacity="0.24" stroke="#FFD428" strokeWidth="2" />
                        <path d="M12 15L32 31L52 15" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                        <circle cx="48" cy="14" r="5" fill="#FFD428" />
                      </svg>
                    </div>
                    <div className="flex items-end justify-between">
                      <span className="font-display text-[3.5rem] font-light leading-[0.86] tracking-[-0.05em] tabular-nums">
                        01
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenComposer()}
                        aria-label="Mở trình soạn thư Giáng sinh"
                        className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#0B0C0E] transition-transform duration-150 cursor-pointer active:scale-[0.94] [@media(hover:hover)_and_(pointer:fine)]:hover:scale-105"
                      >
                        <ArrowRight className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </article>

                {/* Step 02 — Magenta */}
                <article className="flex flex-col rounded-[22px] bg-[#F6F7F9] p-3.5">
                  <h3 className="px-1.5 pt-1 pb-3.5 font-display text-[1.05rem] font-normal leading-snug text-[#0B0C0E]">
                    Treo phong bì 3D lên cành thông tuyết
                  </h3>
                  <div className="flex min-h-[178px] flex-1 flex-col justify-between rounded-[18px] bg-[#F45197] p-5 text-white">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[0.8rem] font-medium text-white/90">
                        Hiệu ứng bay mượt
                      </span>
                      <svg viewBox="0 0 64 56" className="h-12 w-14 shrink-0" fill="none" aria-hidden="true">
                        <path
                          d="M32 46C32 46 10 33 10 18.5C10 11.6 15.5 7 21.8 7C26.1 7 29.9 9.2 32 12.6C34.1 9.2 37.9 7 42.2 7C48.5 7 54 11.6 54 18.5C54 33 32 46 32 46Z"
                          fill="#FFD428"
                        />
                        <path
                          d="M32 37C32 37 19 29 19 20.5C19 16.4 22.2 13.8 25.8 13.8C28.3 13.8 30.6 15.1 32 17.2C33.4 15.1 35.7 13.8 38.2 13.8C41.8 13.8 45 16.4 45 20.5C45 29 32 37 32 37Z"
                          fill="#6A24FA"
                        />
                      </svg>
                    </div>
                    <div className="flex items-end justify-between">
                      <span className="font-display text-[3.5rem] font-light leading-[0.86] tracking-[-0.05em] tabular-nums">
                        02
                      </span>
                      <button
                        type="button"
                        onClick={onClose}
                        aria-label="Quay lại ngắm cây thông 3D"
                        className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#0B0C0E] transition-transform duration-150 cursor-pointer active:scale-[0.94] [@media(hover:hover)_and_(pointer:fine)]:hover:scale-105"
                      >
                        <ArrowRight className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </article>

                {/* Step 03 — Electric Violet */}
                <article className="flex flex-col rounded-[22px] bg-[#F6F7F9] p-3.5">
                  <h3 className="px-1.5 pt-1 pb-3.5 font-display text-[1.05rem] font-normal leading-snug text-[#0B0C0E]">
                    Chia sẻ liên kết riêng tới người thương
                  </h3>
                  <div className="flex min-h-[178px] flex-1 flex-col justify-between rounded-[18px] bg-[#6A24FA] p-5 text-white">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[0.8rem] font-medium text-white/90">
                        Mở thư bằng 1 chạm
                      </span>
                      <svg viewBox="0 0 64 56" className="h-12 w-14 shrink-0" fill="none" aria-hidden="true">
                        <g transform="rotate(-10 32 28)">
                          <rect x="6" y="10" width="52" height="36" rx="7" fill="#2A0E7A" stroke="#C5B0FF" strokeWidth="1.5" />
                          <path d="M8 14L32 30L56 14" stroke="#C5B0FF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                          <circle cx="32" cy="29" r="5" fill="#FFD428" />
                        </g>
                      </svg>
                    </div>
                    <div className="flex items-end justify-between">
                      <span className="font-display text-[3.5rem] font-light leading-[0.86] tracking-[-0.05em] tabular-nums">
                        03
                      </span>
                      <button
                        type="button"
                        onClick={() => onChangeTab('letters')}
                        aria-label="Mở danh sách thư đang treo"
                        className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#0B0C0E] transition-transform duration-150 cursor-pointer active:scale-[0.94] [@media(hover:hover)_and_(pointer:fine)]:hover:scale-105"
                      >
                        <ArrowRight className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </article>
              </div>

              {/* Compact 3D Tips Bar */}
              <div className="mt-5 flex flex-col items-start justify-between gap-3 rounded-2xl border border-[#E6E8EE] bg-[#F6F7F9] px-4 py-3.5 sm:flex-row sm:items-center">
                <p className="text-[0.85rem] leading-relaxed text-[#525660] text-pretty">
                  <span className="font-semibold text-[#0B0C0E]">Mẹo điều khiển 3D:</span>{' '}
                  Kéo để xoay cây · Cuộn / chụm vào vị trí muốn phóng to · Chạm phong bì để mở thư
                </p>
                <button
                  type="button"
                  onClick={() => onOpenComposer()}
                  className="btn-wollo-violet inline-flex min-h-[44px] shrink-0 items-center justify-center px-5 text-[0.86rem] font-medium whitespace-nowrap cursor-pointer"
                >
                  Viết thư ngay
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
