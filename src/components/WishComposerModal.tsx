import { useEffect, useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import type { TemplateId } from '../../shared/letterValidation';
import {
  countUnicodeChars,
  TREE_LIMITS,
  validateCreateWishInput,
  type CreateWishResponse,
} from '../../shared/treeValidation';
import { TEMPLATE_LIST } from '../data/templates';
import { soundEngine } from '../lib/soundEngine';
import { createWish, TreeApiError } from '../lib/treesApi';
import { ANONYMOUS_SENDER_LABEL } from '../types/scene';
import { LetterStationeryCard } from './LetterStationeryCard';

export type WishConflictCode = 'tree_full' | 'device_limit';

export interface WishComposerModalProps {
  isOpen: boolean;
  treeSlug: string;
  ownerName: string;
  onClose: () => void;
  onWishCreated: (result: CreateWishResponse) => void;
  onWishConflict?: (code: WishConflictCode) => void;
}

export function WishComposerModal({
  isOpen,
  treeSlug,
  ownerName,
  onClose,
  onWishCreated,
  onWishConflict,
}: WishComposerModalProps) {
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateId | null>(null);
  const [guestName, setGuestName] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [previewDateIso, setPreviewDateIso] = useState(() => new Date().toISOString());

  useEffect(() => {
    if (isOpen) {
      setPreviewDateIso(new Date().toISOString());
      setError(null);
    }
  }, [isOpen]);

  // Reset form if switching to a different tree
  useEffect(() => {
    setSelectedTemplate(null);
    setGuestName('');
    setAnonymous(false);
    setBody('');
    setError(null);
    setSubmitting(false);
  }, [treeSlug]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) {
    return null;
  }

  const bodyCharCount = countUnicodeChars(body);
  const isBodyOverLimit = bodyCharCount > TREE_LIMITS.wishBodyMax;

  const handleSelectTemplate = (templateId: TemplateId) => {
    soundEngine.playSoftTap();
    setSelectedTemplate(templateId);
    setError(null);
  };

  const handleBackToTemplates = () => {
    if (submitting) return;
    soundEngine.playSoftTap();
    setSelectedTemplate(null);
    setError(null);
  };

  const handleClose = () => {
    if (submitting) return;
    soundEngine.playSoftTap();
    setError(null);
    onClose();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !selectedTemplate) return;

    const payload = {
      guestName: anonymous ? null : guestName,
      anonymous,
      body,
      template: selectedTemplate,
    };

    const clientCheck = validateCreateWishInput(payload);
    if (!clientCheck.success) {
      setError(clientCheck.error);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const response = await createWish(treeSlug, payload);
      // Clear draft only after server confirms persistence
      setSelectedTemplate(null);
      setGuestName('');
      setAnonymous(false);
      setBody('');
      setError(null);
      onWishCreated(response);
    } catch (err) {
      // Preserve ALL typed text on every error; never fall back to localStorage
      if (err instanceof TreeApiError) {
        setError(err.message);
        if (err.code === 'tree_full' || err.code === 'device_limit') {
          onWishConflict?.(err.code);
        }
      } else {
        setError('Không thể gửi lời chúc lúc này. Vui lòng thử lại sau.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#050914]/55 p-3 backdrop-blur-[2px]">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="wish-composer-title"
        className="card-glass scroll-contain max-h-full w-full max-w-[920px] overflow-y-auto p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id="wish-composer-title"
            className="font-display text-[1.55rem] font-bold leading-tight text-[#C41E2E] break-words sm:text-[1.7rem]"
          >
            {selectedTemplate ? `Viết cho ${ownerName}` : 'Bước 1 · Chọn mẫu thư'}
          </h2>

          {selectedTemplate ? (
            <button
              type="button"
              onClick={handleBackToTemplates}
              disabled={submitting}
              className="btn-outline inline-flex min-h-[44px] shrink-0 items-center px-4 text-[1rem] font-bold cursor-pointer disabled:opacity-60"
            >
              ← Đổi mẫu
            </button>
          ) : (
            <button
              type="button"
              onClick={handleClose}
              className="btn-outline inline-flex min-h-[44px] shrink-0 items-center px-4 text-[1rem] font-bold cursor-pointer"
            >
              Đóng
            </button>
          )}
        </div>

        {!selectedTemplate ? (
          <div className="mt-5 grid grid-cols-2 gap-3.5 sm:grid-cols-3">
            {TEMPLATE_LIST.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleSelectTemplate(tpl.id)}
                className="group overflow-hidden rounded-2xl border-2 border-[#EED9DC] bg-white text-left transition-colors hover:border-[#C41E2E] cursor-pointer"
              >
                <img
                  src={tpl.cardImage}
                  alt=""
                  className="aspect-[3/4] w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                />
                <div className="px-3 py-2.5">
                  <p className="font-display text-[1.08rem] font-bold text-[#A81624]">{tpl.name}</p>
                  <p className="mt-0.5 text-[1rem] font-semibold text-[#524042]">{tpl.subtitle}</p>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-5 grid gap-6 md:grid-cols-2">
            <form onSubmit={(e) => void handleSubmit(e)} noValidate className="flex flex-col gap-4">
              <div>
                <label htmlFor="wish-guest-name" className="field-label mb-1.5">
                  Tên của bạn
                </label>
                <input
                  id="wish-guest-name"
                  name="guestName"
                  type="text"
                  autoComplete="name"
                  maxLength={TREE_LIMITS.guestNameMax}
                  disabled={anonymous || submitting}
                  value={anonymous ? '' : guestName}
                  onChange={(e) => {
                    setGuestName(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder={anonymous ? ANONYMOUS_SENDER_LABEL : 'Ví dụ: Minh Anh'}
                  className="field-input"
                />

                <label className="mt-2.5 inline-flex min-h-[44px] items-center gap-2.5 text-[1rem] font-bold text-[#2D1D1F] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={anonymous}
                    disabled={submitting}
                    onChange={(e) => {
                      setAnonymous(e.target.checked);
                      if (error) setError(null);
                    }}
                    className="h-5 w-5 shrink-0 accent-[#C41E2E]"
                  />
                  <span>{`Gửi ẩn danh (cả ${ownerName} cũng không biết là ai)`}</span>
                </label>
              </div>

              <div>
                <label htmlFor="wish-body" className="field-label mb-1.5">
                  Lời chúc Giáng sinh{' '}
                  <span
                    className={`font-bold tabular-nums ${
                      isBodyOverLimit ? 'text-[#B01626]' : 'text-[#6E565A]'
                    }`}
                  >
                    ({bodyCharCount}/{TREE_LIMITS.wishBodyMax})
                  </span>
                </label>
                <textarea
                  id="wish-body"
                  name="body"
                  disabled={submitting}
                  value={body}
                  onChange={(e) => {
                    setBody(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Viết gì đó thật ấm áp…"
                  className="field-input min-h-[220px] resize-y leading-[1.6]"
                />
              </div>

              {error && (
                <p role="alert" className="alert-error">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="btn-crimson inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl px-6 text-[1.08rem] font-extrabold cursor-pointer disabled:opacity-60"
              >
                <Lock className="h-5 w-5" aria-hidden="true" />
                <span>{submitting ? 'Đang niêm phong…' : 'Niêm phong & treo lên cây'}</span>
              </button>
            </form>

            <div className="hidden md:flex md:items-start md:justify-center">
              <LetterStationeryCard
                compact
                letter={{
                  sender: anonymous ? null : guestName.trim() || '…',
                  recipient: ownerName,
                  body,
                  template: selectedTemplate,
                  created_at: previewDateIso,
                }}
              />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
