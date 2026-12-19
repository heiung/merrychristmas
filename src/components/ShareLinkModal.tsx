import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { BookOpen, Check, Copy, Share2, Sparkles, X } from 'lucide-react';
import type { LetterRecord } from '../../shared/letterValidation';
import { LETTER_TEMPLATES } from '../data/templates';
import { buildShareUrl } from '../lib/lettersApi';

export interface ShareLinkModalProps {
  letter: LetterRecord | null;
  onClose: () => void;
  onPreviewLetter: (letter: LetterRecord) => void;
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

export function ShareLinkModal({ letter, onClose, onPreviewLetter }: ShareLinkModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const copyBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [displayedLetter, setDisplayedLetter] = useState<LetterRecord | null>(letter);
  const [mounted, setMounted] = useState(Boolean(letter));
  const [animState, setAnimState] = useState<'closed' | 'open' | 'closing'>(
    letter ? 'open' : 'closed'
  );
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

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
      copyBtnRef.current?.focus();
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
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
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

  const shareUrl = displayedLetter ? buildShareUrl(displayedLetter.slug) : '';

  const handleCopy = useCallback(async () => {
    if (!shareUrl) return;
    const ok = await copyTextSafe(shareUrl);
    setCopyStatus(ok ? 'copied' : 'error');
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopyStatus('idle');
      copyTimerRef.current = null;
    }, 2600);
  }, [shareUrl]);

  const handleNativeShare = useCallback(async () => {
    if (!displayedLetter || !shareUrl || !canNativeShare) return;
    try {
      await navigator.share({
        title: `Thư Giáng sinh gửi ${displayedLetter.recipient}`,
        text: `${displayedLetter.sender} đã gửi một lá thư Giáng sinh ấm áp cho ${displayedLetter.recipient}.`,
        url: shareUrl,
      });
    } catch {
      // User dismissed share sheet — do not surface an error
    }
  }, [canNativeShare, displayedLetter, shareUrl]);

  if (!mounted || !displayedLetter) return null;

  const template = LETTER_TEMPLATES[displayedLetter.template];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="presentation"
    >
      {/* Backdrop */}
      <div
        data-state={animState}
        onClick={onClose}
        aria-hidden="true"
        className="modal-backdrop absolute inset-0 bg-[#050914]/50 backdrop-blur-sm"
      />

      {/* Dialog */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-state={animState}
        className="card-glass modal-surface scroll-contain relative max-h-[90vh] w-full max-w-[520px] overflow-y-auto p-6 sm:p-7"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng cửa sổ chia sẻ"
          className="btn-outline absolute top-4 right-4 flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer"
        >
          <X className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
        </button>

        {/* Celebratory crest */}
        <div className="flex flex-col items-center pt-2 text-center">
          <div
            aria-hidden="true"
            className="btn-crimson flex h-14 w-14 items-center justify-center rounded-2xl text-[#FFE184]"
          >
            <Sparkles className="h-6 w-6" strokeWidth={1.9} />
          </div>

          <span
            aria-hidden="true"
            className="eyebrow-pill mt-3"
          >
            <span
              className="h-2.5 w-2.5 rounded-full border border-black/15"
              style={{ backgroundColor: template.waxColor }}
            />
            {template.name}
          </span>

          <h2
            id={titleId}
            className="mt-3 font-display text-[1.65rem] font-bold tracking-[-0.015em] text-[#C41E2E] leading-tight text-balance"
          >
            Lá thư đã treo lên cây
          </h2>

          <p className="mt-1.5 text-[1.05rem] font-bold text-[#3D2B2D] break-words max-w-full">
            {`Gửi ${displayedLetter.recipient} · từ ${displayedLetter.sender}`}
          </p>

          <p className="mt-2 text-[1rem] font-semibold text-[#5E494C] text-pretty">
            Sao chép liên kết riêng bên dưới và gửi tới người thương để họ mở phong bì ngay trên cây thông 3D.
          </p>
        </div>

        {/* Share URL Box */}
        <div className="mt-5 rounded-2xl border-2 border-[#E7D5D8] bg-[#FFF5F6] px-4 py-3.5">
          <p className="field-label mb-1.5">
            Liên kết riêng của lá thư
          </p>
          <p className="font-mono text-[0.95rem] font-semibold text-[#1E1415] [overflow-wrap:anywhere] select-all leading-relaxed">
            {shareUrl}
          </p>
        </div>

        {/* Primary Copy & Share Buttons */}
        <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
          <button
            ref={copyBtnRef}
            type="button"
            onClick={handleCopy}
            className="btn-crimson inline-flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-xl px-5 text-[1.05rem] font-extrabold cursor-pointer"
          >
            {copyStatus === 'copied' ? (
              <>
                <Check className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden="true" />
                <span>Đã sao chép liên kết</span>
              </>
            ) : (
              <>
                <Copy className="h-[18px] w-[18px]" strokeWidth={1.85} aria-hidden="true" />
                <span>Sao chép liên kết</span>
              </>
            )}
          </button>

          {canNativeShare && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="btn-outline inline-flex min-h-[52px] items-center justify-center gap-2 px-5 text-[1rem] font-bold cursor-pointer"
            >
              <Share2 className="h-[18px] w-[18px]" strokeWidth={1.85} aria-hidden="true" />
              <span>Chia sẻ…</span>
            </button>
          )}
        </div>

        {/* Accessible live region for copy status */}
        <div aria-live="polite" className="mt-2.5 min-h-[24px] text-center text-[1rem]">
          {copyStatus === 'copied' && (
            <span className="font-bold text-[#173B2D]">
              Đã sao chép liên kết vào bộ nhớ tạm.
            </span>
          )}
          {copyStatus === 'error' && (
            <span className="font-bold text-[#B01626]">
              Không thể sao chép tự động — hãy chạm chọn đường dẫn ở trên để sao chép.
            </span>
          )}
        </div>

        {/* Secondary Navigation */}
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5 border-t border-[#F2C6CB]/70 pt-4">
          <button
            type="button"
            onClick={() => onPreviewLetter(displayedLetter)}
            className="btn-outline inline-flex min-h-[48px] items-center justify-center gap-2 px-5 text-[1rem] font-bold cursor-pointer"
          >
            <BookOpen className="h-4 w-4" strokeWidth={1.85} aria-hidden="true" />
            <span>Đọc lại thư</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="btn-outline inline-flex min-h-[48px] items-center justify-center px-5 text-[1rem] font-bold cursor-pointer"
          >
            Quay lại cây thông
          </button>
        </div>
      </div>
    </div>
  );
}
