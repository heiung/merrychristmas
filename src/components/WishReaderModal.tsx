import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import type { TreeWishContent } from '../../shared/treeValidation';
import { ensureLetterFontsLoaded } from '../lib/fontLoader';
import { soundEngine } from '../lib/soundEngine';
import { useModalFocus } from '../hooks/useModalFocus';
import { getEnvelopeSenderDisplay } from '../three/letters/envelopeSlots';
import { LetterStationeryCard } from './LetterStationeryCard';

export interface WishReaderModalProps {
  wish: TreeWishContent | null;
  ownerName: string;
  onClose: () => void;
}

/**
 * Variant A Wish Reader modal for the Tree Owner from Unlock time onward (spec §2.6, §4, §8).
 * Displays the wish on its chosen stationery card with a round close button and scrollable body.
 * Intentionally omits reply, share, delete, and download controls.
 */
export function WishReaderModal({ wish, ownerName, onClose }: WishReaderModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const isOpen = wish !== null;

  useModalFocus(isOpen, dialogRef, {
    initialFocusRef: closeBtnRef,
    onEscape: () => {
      soundEngine.playSoftTap();
      onClose();
    },
  });

  useEffect(() => {
    if (isOpen) {
      void ensureLetterFontsLoaded();
    }
  }, [isOpen]);

  if (!wish) {
    return null;
  }

  const senderDisplay = getEnvelopeSenderDisplay(wish.guestName);

  const handleCloseClick = () => {
    soundEngine.playSoftTap();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-5 sm:p-6"
      role="presentation"
    >
      {/* Blurred dark backdrop — click outside stationery card to return to tree */}
      <div
        onClick={handleCloseClick}
        aria-hidden="true"
        className="modal-backdrop-enter absolute inset-0 bg-[#050914]/70 backdrop-blur-sm"
      />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="modal-card-enter relative z-10 w-full max-w-[min(476px,calc((100dvh-104px)*0.75))]"
      >
        <h2 id={titleId} className="sr-only">
          {`Lời chúc gửi ${ownerName} từ ${senderDisplay}`}
        </h2>

        <button
          ref={closeBtnRef}
          type="button"
          onClick={handleCloseClick}
          aria-label="Đóng lời chúc"
          className="btn-crimson absolute -top-3 -right-3 z-10 flex h-12 w-12 items-center justify-center rounded-full text-white cursor-pointer"
        >
          <X className="relative z-[2] h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
        </button>

        <LetterStationeryCard
          letter={{
            sender: wish.guestName,
            recipient: ownerName,
            body: wish.body,
            template: wish.template,
            created_at: wish.createdAt,
          }}
        />
      </div>
    </div>
  );
}
