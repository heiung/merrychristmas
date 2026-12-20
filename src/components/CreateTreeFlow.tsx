import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Copy, Eye, Sparkles, TreePine } from 'lucide-react';
import {
  formatUnlockDateVi,
  getBrowserTimeZone,
  getDefaultUnlockDate,
  getMaxUnlockDate,
  getMinUnlockDate,
} from '../../shared/treeDates';
import {
  TREE_LIMITS,
  type CreateTreeResponse,
  type TreeSummary,
} from '../../shared/treeValidation';
import { copyTextToClipboard } from '../lib/clipboard';
import { detectInAppBrowser } from '../lib/inAppBrowser';
import { soundEngine } from '../lib/soundEngine';
import {
  buildInviteUrl,
  buildOwnerUrl,
  createTree,
  TreeApiError,
} from '../lib/treesApi';
import { useModalFocus } from '../hooks/useModalFocus';

type FlowStep = 'welcome' | 'form' | 'ready';

export interface CreateTreeFlowProps {
  onNavigateToTree: (tree: TreeSummary) => void;
  onModalVisibilityChange?: (isModalOpen: boolean) => void;
  /** Optional slot below the welcome card (used by Ticket 12 for "Cây của tôi"). */
  belowWelcomeSlot?: ReactNode;
}

interface LinkCopyRowProps {
  inputId: string;
  title: string;
  value: string;
  copyAriaLabel: string;
  onCopy: () => void;
}

function LinkCopyRow({
  inputId,
  title,
  value,
  copyAriaLabel,
  onCopy,
}: LinkCopyRowProps) {
  return (
    <div>
      <label htmlFor={inputId} className="field-label mb-1.5">
        {title}
      </label>
      <div className="flex gap-2">
        <input
          id={inputId}
          type="text"
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          className="field-input truncate font-mono text-[1rem]"
        />
        <button
          type="button"
          onClick={onCopy}
          aria-label={copyAriaLabel}
          className="btn-crimson inline-flex min-h-[48px] shrink-0 items-center gap-1.5 rounded-xl px-4 text-[1rem] font-extrabold cursor-pointer"
        >
          <Copy className="h-4 w-4" aria-hidden="true" />
          <span>Chép</span>
        </button>
      </div>
    </div>
  );
}

export function CreateTreeFlow({
  onNavigateToTree,
  onModalVisibilityChange,
  belowWelcomeSlot,
}: CreateTreeFlowProps) {
  const timeZone = useMemo(() => getBrowserTimeZone(), []);
  const initialDateBounds = useMemo(() => {
    const now = new Date();
    return {
      defaultDate: getDefaultUnlockDate(now, timeZone),
      minDate: getMinUnlockDate(now, timeZone),
      maxDate: getMaxUnlockDate(now, timeZone),
    };
  }, [timeZone]);

  const [step, setStep] = useState<FlowStep>('welcome');
  const [peek, setPeek] = useState(false);
  const [cardCollapsed, setCardCollapsed] = useState(false);

  const [ownerName, setOwnerName] = useState('');
  const [greeting, setGreeting] = useState('');
  const [unlockDate, setUnlockDate] = useState(initialDateBounds.defaultDate);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [created, setCreated] = useState<CreateTreeResponse | null>(null);
  const [showOwnerLink, setShowOwnerLink] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const formDialogRef = useRef<HTMLElement>(null);
  const readyDialogRef = useRef<HTMLElement>(null);

  const inAppBrowser = useMemo(() => detectInAppBrowser(), []);

  const isOverlayModalOpen = (step === 'form' && !peek) || step === 'ready';

  useEffect(() => {
    onModalVisibilityChange?.(isOverlayModalOpen);
  }, [isOverlayModalOpen, onModalVisibilityChange]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useModalFocus(step === 'form' && !peek, formDialogRef, {
    onEscape: () => {
      if (submitting) return;
      setStep('welcome');
      setError(null);
    },
  });
  useModalFocus(step === 'ready', readyDialogRef);

  const showToast = (message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2400);
  };

  const handleOpenForm = () => {
    soundEngine.playSoftTap();
    setError(null);
    setPeek(false);
    setStep('form');
  };

  const handleCancelForm = () => {
    if (submitting) return;
    soundEngine.playSoftTap();
    setError(null);
    setPeek(false);
    setStep('welcome');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    setError(null);
    setSubmitting(true);
    try {
      const response = await createTree({
        ownerName,
        greeting,
        unlockDate,
        timeZone,
      });
      soundEngine.playSoftTap();
      setCreated(response);
      setShowOwnerLink(false);
      setStep('ready');
    } catch (err) {
      if (err instanceof TreeApiError) {
        setError(err.message);
      } else {
        setError('Không thể tạo cây thông lúc này. Vui lòng thử lại sau.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async (text: string, label: string) => {
    soundEngine.playSoftTap();
    const ok = await copyTextToClipboard(text);
    showToast(ok ? `Đã sao chép ${label}` : `Không thể sao chép ${label}`);
  };

  const toastBanner = toast ? (
    <div
      role="status"
      aria-live="polite"
      className="pill-red pointer-events-none fixed left-1/2 top-5 z-50 -translate-x-1/2 px-5 py-2.5 text-[1rem] font-extrabold whitespace-nowrap"
    >
      {toast}
    </div>
  ) : null;

  if (step === 'ready' && created) {
    const inviteUrl = buildInviteUrl(created.tree.slug);
    const ownerUrl = buildOwnerUrl(created.tree.slug, created.ownerSecret);

    return (
      <>
        {toastBanner}
        <div className="modal-backdrop-enter fixed inset-0 z-30 flex items-center justify-center bg-[#050914]/40 p-4">
          <section
            ref={readyDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="tree-ready-title"
            className="modal-card-enter card-glass scroll-contain max-h-full w-full max-w-[520px] overflow-y-auto p-6"
          >
            <div className="eyebrow-pill">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>Cây đã sẵn sàng</span>
            </div>

            <h2
              id="tree-ready-title"
              className="mt-3 font-display text-[1.65rem] font-bold leading-tight text-[#C41E2E] break-words sm:text-[1.8rem]"
            >
              {`Cây thông của ${created.tree.ownerName}`}
            </h2>
            <p className="mt-1 text-[1.05rem] font-bold text-[#3D2B2D]">
              {`Mở vào 00:00 ngày ${formatUnlockDateVi(created.tree.unlockDate)}`}
            </p>

            <div className="mt-5 flex flex-col gap-4">
              <LinkCopyRow
                inputId="invite-link-input"
                title="Link mời · gửi cho mọi người"
                value={inviteUrl}
                copyAriaLabel="Chép Link mời"
                onCopy={() => void handleCopy(inviteUrl, 'Link mời')}
              />

              {inAppBrowser && (
                <div role="alert" className="alert-inapp">
                  ⚠️ Bạn đang mở trong <strong>{inAppBrowser}</strong>. Hãy luôn mở cây bằng{' '}
                  <strong>{`chính ${inAppBrowser} này`}</strong>, hoặc lưu Link chủ cây bên dưới.
                </div>
              )}

              <div>
                <button
                  type="button"
                  aria-expanded={showOwnerLink}
                  onClick={() => {
                    soundEngine.playSoftTap();
                    setShowOwnerLink((prev) => !prev);
                  }}
                  className="inline-flex min-h-[44px] w-full items-center text-left text-[1rem] font-extrabold text-[#C41E2E] underline-offset-4 hover:underline cursor-pointer"
                >
                  {`${showOwnerLink ? '▾' : '▸'} Link chủ cây (giữ riêng, phòng khi đổi máy)`}
                </button>

                {showOwnerLink && (
                  <div className="mt-2 flex flex-col gap-2">
                    <LinkCopyRow
                      inputId="owner-link-input"
                      title="Link chủ cây · KHÔNG gửi cho ai"
                      value={ownerUrl}
                      copyAriaLabel="Chép Link chủ cây"
                      onCopy={() => void handleCopy(ownerUrl, 'Link chủ cây')}
                    />
                    <p className="text-[1rem] font-semibold leading-[1.5] text-[#5E494C]">
                      Ai có link này đều đọc được thư của bạn. Hãy tự gửi vào tin nhắn của chính mình.
                    </p>
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                soundEngine.playSoftTap();
                onNavigateToTree(created.tree);
              }}
              className="btn-crimson mt-6 inline-flex min-h-[54px] w-full items-center justify-center rounded-xl text-[1.08rem] font-extrabold cursor-pointer"
            >
              Xem cây của tôi
            </button>
          </section>
        </div>
      </>
    );
  }

  if (step === 'form' && peek) {
    return (
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))]">
        <button
          type="button"
          onClick={() => {
            soundEngine.playSoftTap();
            setPeek(false);
          }}
          className="btn-crimson pointer-events-auto inline-flex min-h-[56px] items-center gap-2.5 rounded-full px-8 text-[1.1rem] font-extrabold cursor-pointer"
        >
          <TreePine className="h-5 w-5 text-[#FFE184]" aria-hidden="true" />
          <span>Quay lại form</span>
        </button>
      </div>
    );
  }

  if (step === 'form') {
    return (
      <div className="modal-backdrop-enter fixed inset-0 z-30 flex items-center justify-center bg-[#050914]/40 p-4">
        <section
          ref={formDialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-tree-title"
          className="modal-card-enter card-glass scroll-contain max-h-full w-full max-w-[500px] overflow-y-auto p-6"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2
                id="create-tree-title"
                className="font-display text-[1.55rem] font-bold leading-tight text-[#C41E2E] sm:text-[1.75rem]"
              >
                Tạo cây thông của bạn
              </h2>
              <p className="mt-1 text-[1rem] font-semibold text-[#4A383A]">
                Cây phía sau chính là cây bạn sẽ nhận.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                soundEngine.playSoftTap();
                setPeek(true);
              }}
              className="btn-outline inline-flex min-h-[44px] shrink-0 items-center gap-1.5 px-3.5 text-[1rem] font-bold cursor-pointer"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              <span>Xem cây</span>
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="mt-5">
            <div className="flex flex-col gap-4">
              <div>
                <label htmlFor="create-tree-owner-name" className="field-label mb-1.5">
                  Tên của bạn
                </label>
                <input
                  id="create-tree-owner-name"
                  name="ownerName"
                  type="text"
                  autoComplete="name"
                  maxLength={TREE_LIMITS.ownerNameMax}
                  value={ownerName}
                  onChange={(e) => {
                    setOwnerName(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Ví dụ: Duy"
                  className="field-input"
                />
              </div>

              <div>
                <label htmlFor="create-tree-greeting" className="field-label mb-1.5">
                  Lời nhắn cho mọi người{' '}
                  <span className="font-bold text-[#6E565A] tabular-nums">
                    ({greeting.length}/{TREE_LIMITS.greetingMax})
                  </span>
                </label>
                <textarea
                  id="create-tree-greeting"
                  name="greeting"
                  maxLength={TREE_LIMITS.greetingMax}
                  value={greeting}
                  onChange={(e) => {
                    setGreeting(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Viết cho mình vài dòng nhé!"
                  className="field-input min-h-[96px] resize-none leading-[1.55]"
                />
              </div>

              <div>
                <label htmlFor="create-tree-unlock-date" className="field-label mb-1.5">
                  Ngày mở thư
                </label>
                <input
                  id="create-tree-unlock-date"
                  name="unlockDate"
                  type="date"
                  min={initialDateBounds.minDate}
                  max={initialDateBounds.maxDate}
                  value={unlockDate}
                  onChange={(e) => {
                    setUnlockDate(e.target.value);
                    if (error) setError(null);
                  }}
                  aria-describedby="create-tree-unlock-date-note"
                  className="field-input"
                />
                <p
                  id="create-tree-unlock-date-note"
                  className="mt-1.5 text-[1rem] font-semibold leading-[1.45] text-[#5E494C]"
                >
                  Mở lúc 00:00 ngày này. Không đổi được sau khi tạo.
                </p>
              </div>
            </div>

            {error && (
              <p role="alert" className="alert-error mt-4">
                {error}
              </p>
            )}

            <div className="mt-6 flex gap-3">
              <button
                type="button"
                onClick={handleCancelForm}
                disabled={submitting}
                className="btn-outline min-h-[52px] flex-1 text-[1.025rem] font-bold cursor-pointer disabled:opacity-60"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="btn-crimson min-h-[52px] flex-[2] rounded-xl text-[1.08rem] font-extrabold cursor-pointer disabled:opacity-60"
              >
                {submitting ? 'Đang tạo…' : 'Tạo link'}
              </button>
            </div>
          </form>
        </section>
      </div>
    );
  }

  if (cardCollapsed) {
    return (
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
        <div className="stage-panel-enter pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={handleOpenForm}
            className="btn-crimson inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-6 text-[1.02rem] font-extrabold cursor-pointer"
          >
            <TreePine className="h-5 w-5 text-[#FFE184]" aria-hidden="true" />
            <span>Tạo cây thông của bạn</span>
          </button>
          <button
            type="button"
            aria-expanded={false}
            aria-label="Mở rộng bảng chào mừng"
            title="Hiện bảng chào mừng"
            onClick={() => {
              soundEngine.playSoftTap();
              setCardCollapsed(false);
            }}
            className="btn-stage-glass inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full cursor-pointer"
          >
            <ChevronUp className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2.5 px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
      <section
        aria-label="Chào mừng đến Cây thông lời chúc"
        className="stage-panel-enter card-stage-glass pointer-events-auto relative w-full max-w-[440px] px-5 py-4 text-center"
      >
        <button
          type="button"
          aria-expanded={true}
          aria-label="Thu gọn bảng chào mừng"
          title="Thu gọn để ngắm cây"
          onClick={() => {
            soundEngine.playSoftTap();
            setCardCollapsed(true);
          }}
          className="btn-stage-glass absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full cursor-pointer"
        >
          <ChevronDown className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
        </button>

        <h1 className="px-10 font-display text-[1.9rem] font-extrabold leading-[1.08] tracking-[-0.015em] text-[#B81626] [text-shadow:0_1px_12px_rgba(255,255,255,0.75)] sm:text-[2.25rem]">
          Merry Christmas
        </h1>
        <p className="mt-1.5 text-[0.96rem] font-bold leading-[1.48] text-[#1E1214] [text-shadow:0_1px_8px_rgba(255,255,255,0.65)] sm:text-[1.02rem]">
          Tạo một cây thông, gửi link cho bạn bè. Họ treo lời chúc lên cây, và bạn chỉ được mở vào đúng ngày.
        </p>
        <button
          type="button"
          onClick={handleOpenForm}
          className="btn-crimson mt-3.5 inline-flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-full px-7 text-[1.04rem] font-extrabold cursor-pointer sm:w-auto"
        >
          <TreePine className="h-5 w-5 text-[#FFE184]" aria-hidden="true" />
          <span>Tạo cây thông của bạn</span>
        </button>
      </section>

      {belowWelcomeSlot}
    </div>
  );
}
