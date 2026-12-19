import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Feather, Link2, X } from 'lucide-react';
import type { LetterRecord } from '../../shared/letterValidation';
import { ensureLetterFontsLoaded } from '../lib/fontLoader';
import { buildShareUrl } from '../lib/lettersApi';
import { LetterStationeryCard } from './LetterStationeryCard';
import { createLiquidPointerHandlers } from './LiquidGlass';

export interface LetterReaderModalProps {
  letter: LetterRecord | null;
  onClose: () => void;
  onReply: (recipientName: string) => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const EXIT_DURATION_MS = 190;

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function LetterReaderModal({ letter, onClose, onReply }: LetterReaderModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [displayedLetter, setDisplayedLetter] = useState<LetterRecord | null>(letter);
  const [mounted, setMounted] = useState(Boolean(letter));
  const [animState, setAnimState] = useState<'closed' | 'open' | 'closing'>(
    letter ? 'open' : 'closed',
  );
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const btnLiquidHandlers = useMemo(() => createLiquidPointerHandlers<HTMLButtonElement>(), []);
  const dockLiquidHandlers = useMemo(() => createLiquidPointerHandlers<HTMLDivElement>(), []);

  useEffect(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (letter) {
      void ensureLetterFontsLoaded();
      setCopyStatus('idle');
      if (!mounted) {
        previousFocusRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setDisplayedLetter(letter);
        setMounted(true);
        setAnimState('closed');
        rafRef.current = window.requestAnimationFrame(() => {
          setAnimState('open');
          rafRef.current = null;
        });
      } else {
        setDisplayedLetter(letter);
        setAnimState('open');
      }
    } else if (mounted) {
      setAnimState('closing');
      exitTimerRef.current = window.setTimeout(() => {
        setMounted(false);
        setDisplayedLetter(null);
        setAnimState('closed');
        setCopyStatus('idle');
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
  }, [letter, mounted]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (animState !== 'open') return;
    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(focusTimer);
  }, [animState]);

  useEffect(() => {
    if (!mounted) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => el.offsetParent !== null);

      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (event.shiftKey) {
        if (active === first || !dialogRef.current.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialogRef.current.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mounted, onClose]);

  const handleCopyLink = useCallback(async () => {
    if (!displayedLetter) return;
    const url = buildShareUrl(displayedLetter.slug);
    const ok = await copyTextSafe(url);
    setCopyStatus(ok ? 'copied' : 'error');
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopyStatus('idle');
      copyTimerRef.current = null;
    }, 2400);
  }, [displayedLetter]);

  if (!mounted || !displayedLetter) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      role="presentation"
    >
      {/* Blurred dark night-sky backdrop (click anywhere outside the card to close) */}
      <div
        data-state={animState}
        onClick={onClose}
        aria-hidden="true"
        className="modal-backdrop absolute inset-0 bg-[#050914]/64 backdrop-blur-md"
      />

      {/* Frameless Floating Dialog Container */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-state={animState}
        className="modal-surface pointer-events-none relative flex h-dvh w-full flex-col items-center justify-center px-3.5 pt-[max(3.75rem,calc(env(safe-area-inset-top,0px)+3rem))] pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:px-6 sm:pt-12 sm:pb-6"
      >
        <h2 id={titleId} className="sr-only">
          {`Thư gửi ${displayedLetter.recipient} từ ${displayedLetter.sender}`}
        </h2>

        {/* Detached Top-Right Circular Liquid Glass Close Button */}
        <button
          ref={closeBtnRef}
          type="button"
          onClick={onClose}
          aria-label="Đóng lá thư"
          {...btnLiquidHandlers}
          className="lg-icon-btn pointer-events-auto absolute top-[max(1rem,env(safe-area-inset-top,0px))] right-[max(1rem,env(safe-area-inset-right,0px))] z-10 flex h-11 w-11 items-center justify-center rounded-full cursor-pointer"
        >
          <X className="relative z-[2] h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
        </button>

        {/* Frameless Physical Letter Card floating directly over the 3D tree */}
        <div className="pointer-events-auto w-full max-w-[min(476px,calc((100dvh-148px)*0.75))]">
          <LetterStationeryCard letter={displayedLetter} />
        </div>

        {/* Detached Minimal Floating Liquid Glass Action Pill Dock */}
        <div
          {...dockLiquidHandlers}
          className="lg-shell pointer-events-auto mt-4 sm:mt-5 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-full p-1.5"
        >
          <button
            type="button"
            onClick={handleCopyLink}
            className="lg-inner-dock-btn inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full px-4 text-[0.84rem] font-medium text-white/92 whitespace-nowrap cursor-pointer"
          >
            {copyStatus === 'copied' ? (
              <>
                <Check className="h-4 w-4 text-emerald-300" strokeWidth={2.2} aria-hidden="true" />
                <span className="text-emerald-200">Đã sao chép</span>
              </>
            ) : (
              <>
                <Link2 className="h-4 w-4 text-white/82" strokeWidth={1.75} aria-hidden="true" />
                <span>Sao chép liên kết</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onReply(displayedLetter.sender)}
            {...btnLiquidHandlers}
            className="lg-violet-pill inline-flex min-h-[42px] items-center justify-center gap-2 px-[18px] text-[0.84rem] font-medium whitespace-nowrap cursor-pointer"
          >
            <Feather className="relative z-[2] h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span className="relative z-[2]">Viết thư hồi đáp</span>
          </button>
        </div>

        <span className="sr-only" aria-live="polite">
          {copyStatus === 'copied'
            ? 'Đã sao chép liên kết lá thư vào bộ nhớ tạm.'
            : copyStatus === 'error'
              ? 'Không thể sao chép tự động. Vui lòng thử lại.'
              : ''}
        </span>

        {copyStatus === 'error' && (
          <span
            role="status"
            className="pointer-events-auto mt-2 rounded-full border border-red-400/35 bg-[#2A0E14]/85 px-3.5 py-1 text-[0.78rem] font-medium text-red-200 backdrop-blur-md"
          >
            Chưa sao chép được liên kết
          </span>
        )}
      </div>
    </div>
  );
}
