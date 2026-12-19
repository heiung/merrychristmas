import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { AlertCircle, Check, Eye, Loader2, PenLine, Send, X } from 'lucide-react';
import {
  createLetterSchema,
  LETTER_LIMITS,
  type LetterRecord,
  type TemplateId,
} from '../../shared/letterValidation';
import { TEMPLATE_LIST } from '../data/templates';
import { ensureLetterFontsLoaded } from '../lib/fontLoader';
import { createLetter, LetterApiError } from '../lib/lettersApi';
import { LetterStationeryCard } from './LetterStationeryCard';

export interface ComposerModalProps {
  isOpen: boolean;
  initialRecipient?: string;
  initialTemplate?: TemplateId;
  onClose: () => void;
  onSubmitSuccess: (letter: LetterRecord) => void;
}

type FieldName = 'recipient' | 'sender' | 'body';
type FieldErrors = Partial<Record<FieldName, string>>;

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const EXIT_DURATION_MS = 190;

export function ComposerModal({
  isOpen,
  initialRecipient = '',
  initialTemplate,
  onClose,
  onSubmitSuccess,
}: ComposerModalProps) {
  const titleId = useId();
  const recipientId = useId();
  const senderId = useId();
  const bodyId = useId();
  const recipientErrId = useId();
  const senderErrId = useId();
  const bodyErrId = useId();
  const templateGroupLabelId = useId();

  const dialogRef = useRef<HTMLDivElement>(null);
  const recipientInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const draftDateRef = useRef<string>(new Date().toISOString());

  const [mounted, setMounted] = useState(isOpen);
  const [animState, setAnimState] = useState<'closed' | 'open' | 'closing'>(
    isOpen ? 'open' : 'closed'
  );

  const [recipient, setRecipient] = useState(initialRecipient);
  const [sender, setSender] = useState('');
  const [body, setBody] = useState('');
  const [template, setTemplate] = useState<TemplateId>(initialTemplate ?? 'velvet-red');
  const [mobileTab, setMobileTab] = useState<'write' | 'preview'>('write');

  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({});
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const isDirty =
    recipient.trim().length > 0 || sender.trim().length > 0 || body.trim().length > 0;

  const resetForm = useCallback((nextRecipient: string, nextTemplate?: TemplateId) => {
    setRecipient(nextRecipient);
    setSender('');
    setBody('');
    setTemplate(nextTemplate ?? 'velvet-red');
    setMobileTab('write');
    setTouched({});
    setFieldErrors({});
    setSubmitError(null);
    setConfirmDiscard(false);
    setIsSubmitting(false);
    draftDateRef.current = new Date().toISOString();
  }, []);

  // Synchronize interruptible open/close lifecycle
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
      void ensureLetterFontsLoaded();
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;

      if (!mounted) {
        resetForm(initialRecipient, initialTemplate);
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
        setConfirmDiscard(false);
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
  }, [isOpen, mounted, initialRecipient, initialTemplate, resetForm]);

  // Move focus into the dialog once opened
  useEffect(() => {
    if (animState !== 'open') return;
    const focusTimer = window.setTimeout(() => {
      recipientInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(focusTimer);
  }, [animState]);

  const requestClose = useCallback(() => {
    if (isSubmitting) return;
    if (isDirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  }, [isDirty, isSubmitting, onClose]);

  const forceClose = useCallback(() => {
    if (isSubmitting) return;
    setConfirmDiscard(false);
    resetForm('');
    onClose();
  }, [isSubmitting, onClose, resetForm]);

  // Trap focus & handle Escape key
  useEffect(() => {
    if (!mounted) return;

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (confirmDiscard) {
          setConfirmDiscard(false);
        } else {
          requestClose();
        }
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
  }, [mounted, confirmDiscard, requestClose]);

  const validateSingleField = useCallback(
    (name: FieldName, values: { recipient: string; sender: string; body: string }): string | undefined => {
      const result = createLetterSchema.safeParse({
        recipient: values.recipient,
        sender: values.sender,
        body: values.body,
        template,
      });
      if (result.success) return undefined;
      const issue = result.error.issues.find((entry) => entry.path[0] === name);
      return issue?.message;
    },
    [template]
  );

  const handleBlur = (name: FieldName) => {
    setTouched((prev) => ({ ...prev, [name]: true }));
    const err = validateSingleField(name, { recipient, sender, body });
    setFieldErrors((prev) => ({ ...prev, [name]: err }));
  };

  const handleTemplateKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % TEMPLATE_LIST.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + TEMPLATE_LIST.length) % TEMPLATE_LIST.length;
    }
    if (nextIndex === -1) return;
    event.preventDefault();
    const nextTemplate = TEMPLATE_LIST[nextIndex];
    setTemplate(nextTemplate.id);
    const group = event.currentTarget.closest('[role="radiogroup"]');
    const radios = group?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    radios?.[nextIndex]?.focus();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    setSubmitError(null);
    setConfirmDiscard(false);

    const validation = createLetterSchema.safeParse({
      recipient,
      sender,
      body,
      template,
    });

    if (!validation.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of validation.error.issues) {
        const key = issue.path[0];
        if (key === 'recipient' || key === 'sender' || key === 'body') {
          if (!nextErrors[key]) nextErrors[key] = issue.message;
        }
      }
      setTouched({ recipient: true, sender: true, body: true });
      setFieldErrors(nextErrors);
      setMobileTab('write');

      if (nextErrors.recipient) {
        document.getElementById(recipientId)?.focus();
      } else if (nextErrors.sender) {
        document.getElementById(senderId)?.focus();
      } else if (nextErrors.body) {
        document.getElementById(bodyId)?.focus();
      }
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      const created = await createLetter(validation.data);
      resetForm('');
      onSubmitSuccess(created);
    } catch (error) {
      const message =
        error instanceof LetterApiError
          ? error.message
          : 'Không thể gửi thư lúc này. Vui lòng kiểm tra kết nối mạng và thử lại.';
      setSubmitError(message);
      setMobileTab('write');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!mounted) return null;

  const previewLetter = {
    recipient,
    sender,
    body,
    template,
    created_at: draftDateRef.current,
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 md:p-6"
      role="presentation"
    >
      {/* Backdrop */}
      <div
        data-state={animState}
        onClick={requestClose}
        aria-hidden="true"
        className="modal-backdrop absolute inset-0 bg-[#050914]/50 backdrop-blur-sm"
      />

      {/* Dialog Surface */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-state={animState}
        className="modal-surface relative flex h-full w-full flex-col overflow-hidden bg-[#FFFDF9] text-[#241718] shadow-[0_28px_80px_rgba(5,9,20,0.44)] sm:h-auto sm:max-h-[92vh] sm:max-w-[1040px] sm:rounded-[28px] sm:border sm:border-[#F2C6CB]/85"
      >
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-[#F2C6CB]/70 px-5 py-4 sm:px-7">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="font-display text-[1.5rem] font-bold tracking-[-0.015em] text-[#C41E2E] leading-tight sm:text-[1.7rem]"
            >
              Viết thư Giáng sinh
            </h2>
            <p className="mt-1 text-[1rem] font-semibold text-[#4A383A]">
              Chọn mẫu giấy, viết lời chúc và treo lên cây thông 3D
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            aria-label="Đóng cửa sổ soạn thư"
            className="btn-outline flex h-11 w-11 shrink-0 items-center justify-center rounded-xl cursor-pointer disabled:opacity-50"
          >
            <X className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
          </button>
        </header>

        {/* Inline Unsaved Draft Confirmation Bar */}
        {confirmDiscard && (
          <div
            role="alertdialog"
            aria-label="Xác nhận bỏ bản nháp"
            className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#F0B4BC] bg-[#FFF0F1] px-5 py-3 sm:px-7"
          >
            <p className="text-[1rem] font-bold text-[#B01626]">
              Bỏ bản nháp? Nội dung bạn đang viết sẽ không được lưu.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="btn-outline min-h-[44px] rounded-xl px-4 text-[1rem] font-bold cursor-pointer"
              >
                Tiếp tục viết
              </button>
              <button
                type="button"
                onClick={forceClose}
                className="btn-crimson min-h-[44px] rounded-xl px-4 text-[1rem] font-extrabold cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        )}

        {/* Mobile Segmented Toggle */}
        <div className="shrink-0 border-b border-[#F2C6CB]/70 px-5 py-3 md:hidden">
          <div
            role="tablist"
            aria-label="Chuyển đổi soạn thư và xem trước"
            className="grid grid-cols-2 gap-1 rounded-2xl border border-[#F2C2C7] bg-[#FFF0F1] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'write'}
              onClick={() => setMobileTab('write')}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-[1rem] font-bold transition-[background-color,color,transform] duration-150 cursor-pointer active:scale-[0.97] motion-reduce:active:scale-100 ${
                mobileTab === 'write'
                  ? 'bg-[#C41E2E] text-white'
                  : 'text-[#A81624]'
              }`}
            >
              <PenLine className="h-4 w-4" strokeWidth={1.85} aria-hidden="true" />
              <span>Soạn thư</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'preview'}
              onClick={() => setMobileTab('preview')}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-[1rem] font-bold transition-[background-color,color,transform] duration-150 cursor-pointer active:scale-[0.97] motion-reduce:active:scale-100 ${
                mobileTab === 'preview'
                  ? 'bg-[#C41E2E] text-white'
                  : 'text-[#A81624]'
              }`}
            >
              <Eye className="h-4 w-4" strokeWidth={1.85} aria-hidden="true" />
              <span>Xem trước</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="scroll-contain flex-1 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-[1.06fr_0.94fr] md:items-start">
            {/* Left Column: Template picker + Form */}
            <form
              id="composer-form"
              noValidate
              onSubmit={handleSubmit}
              className={`space-y-5 ${mobileTab === 'write' ? 'block' : 'hidden md:block'}`}
            >
              {/* Submit Error Banner */}
              {submitError && (
                <div
                  role="alert"
                  className="alert-error flex items-start gap-2.5"
                >
                  <AlertCircle
                    className="mt-0.5 h-5 w-5 shrink-0 text-[#C41E2E]"
                    strokeWidth={1.85}
                    aria-hidden="true"
                  />
                  <p className="leading-relaxed">{submitError}</p>
                </div>
              )}

              {/* Template Selector */}
              <fieldset className="space-y-2.5">
                <legend
                  id={templateGroupLabelId}
                  className="field-label"
                >
                  Chọn mẫu giấy
                </legend>
                <div
                  role="radiogroup"
                  aria-labelledby={templateGroupLabelId}
                  className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
                >
                  {TEMPLATE_LIST.map((item, index) => {
                    const selected = template === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => setTemplate(item.id)}
                        onKeyDown={(event) => handleTemplateKeyDown(event, index)}
                        className={`group relative flex min-h-[76px] flex-col justify-between rounded-2xl border-2 p-3 text-left transition-[transform,border-color,background-color,box-shadow] duration-150 cursor-pointer active:scale-[0.97] motion-reduce:active:scale-100 ${
                          selected
                            ? 'border-[#C41E2E] bg-white shadow-[0_0_0_2px_rgba(196,30,46,0.16)]'
                            : 'border-[#EED9DC] bg-white/80 [@media(hover:hover)_and_(pointer:fine)]:hover:border-[#C41E2E] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span
                            aria-hidden="true"
                            className="h-5 w-8 rounded-md border border-black/15 shadow-inner"
                            style={{ background: item.swatchGradient }}
                          />
                          <span className="flex items-center gap-1.5">
                            <span
                              aria-hidden="true"
                              className="h-3 w-3 rounded-full border border-black/15"
                              style={{ backgroundColor: item.waxColor }}
                            />
                            {selected && (
                              <span
                                aria-hidden="true"
                                className="flex h-5 w-5 items-center justify-center rounded-full bg-[#C41E2E] text-white"
                              >
                                <Check className="h-3 w-3" strokeWidth={2.6} />
                              </span>
                            )}
                          </span>
                        </div>
                        <span className="mt-2 font-display text-[1rem] font-bold text-[#A81624] leading-tight">
                          {item.name}
                        </span>
                        <span className="mt-0.5 text-[0.9rem] font-semibold text-[#524042] leading-snug">
                          {item.subtitle}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {/* Recipient */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={recipientId}
                    className="field-label"
                  >
                    Tên người nhận
                  </label>
                  <span
                    className="tabular-nums text-[0.9375rem] font-bold text-[#6E565A]"
                    aria-live="off"
                  >
                    {`${recipient.length} / ${LETTER_LIMITS.recipientMax}`}
                  </span>
                </div>
                <input
                  ref={recipientInputRef}
                  id={recipientId}
                  name="recipient"
                  type="text"
                  autoComplete="off"
                  maxLength={LETTER_LIMITS.recipientMax}
                  value={recipient}
                  onChange={(event) => {
                    const value = event.target.value;
                    setRecipient(value);
                    if (touched.recipient) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        recipient: validateSingleField('recipient', { recipient: value, sender, body }),
                      }));
                    }
                  }}
                  onBlur={() => handleBlur('recipient')}
                  aria-invalid={Boolean(fieldErrors.recipient)}
                  aria-describedby={fieldErrors.recipient ? recipientErrId : undefined}
                  placeholder="Ví dụ: Minh Anh, Gia đình thương yêu…"
                  className={`field-input ${
                    fieldErrors.recipient ? 'border-[#B01626]' : ''
                  }`}
                />
                {fieldErrors.recipient && (
                  <p id={recipientErrId} role="alert" className="text-[1rem] font-bold text-[#B01626]">
                    {fieldErrors.recipient}
                  </p>
                )}
              </div>

              {/* Sender */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={senderId}
                    className="field-label"
                  >
                    Tên người gửi
                  </label>
                  <span
                    className="tabular-nums text-[0.9375rem] font-bold text-[#6E565A]"
                    aria-live="off"
                  >
                    {`${sender.length} / ${LETTER_LIMITS.senderMax}`}
                  </span>
                </div>
                <input
                  id={senderId}
                  name="sender"
                  type="text"
                  autoComplete="off"
                  maxLength={LETTER_LIMITS.senderMax}
                  value={sender}
                  onChange={(event) => {
                    const value = event.target.value;
                    setSender(value);
                    if (touched.sender) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        sender: validateSingleField('sender', { recipient, sender: value, body }),
                      }));
                    }
                  }}
                  onBlur={() => handleBlur('sender')}
                  aria-invalid={Boolean(fieldErrors.sender)}
                  aria-describedby={fieldErrors.sender ? senderErrId : undefined}
                  placeholder="Ví dụ: Bảo Khang, Bạn thân của cậu…"
                  className={`field-input ${
                    fieldErrors.sender ? 'border-[#B01626]' : ''
                  }`}
                />
                {fieldErrors.sender && (
                  <p id={senderErrId} role="alert" className="text-[1rem] font-bold text-[#B01626]">
                    {fieldErrors.sender}
                  </p>
                )}
              </div>

              {/* Body */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={bodyId}
                    className="field-label"
                  >
                    Lời chúc Giáng sinh
                  </label>
                  <span
                    className="tabular-nums text-[0.9375rem] font-bold text-[#6E565A]"
                    aria-live="off"
                  >
                    {`${body.length} / ${LETTER_LIMITS.bodyMax}`}
                  </span>
                </div>
                <textarea
                  id={bodyId}
                  name="body"
                  autoComplete="off"
                  rows={5}
                  maxLength={LETTER_LIMITS.bodyMax}
                  value={body}
                  onChange={(event) => {
                    const value = event.target.value;
                    setBody(value);
                    if (touched.body) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        body: validateSingleField('body', { recipient, sender, body: value }),
                      }));
                    }
                  }}
                  onBlur={() => handleBlur('body')}
                  aria-invalid={Boolean(fieldErrors.body)}
                  aria-describedby={fieldErrors.body ? bodyErrId : undefined}
                  placeholder="Viết những điều ấm áp bạn muốn gửi gắm trong mùa đông này…"
                  className={`field-input scroll-contain min-h-[160px] resize-y leading-[1.6] ${
                    fieldErrors.body ? 'border-[#B01626]' : ''
                  }`}
                />
                {fieldErrors.body && (
                  <p id={bodyErrId} role="alert" className="text-[1rem] font-bold text-[#B01626]">
                    {fieldErrors.body}
                  </p>
                )}
              </div>
            </form>

            {/* Right Column: Live Preview on warm-rose gallery mat */}
            <aside
              aria-label="Xem trước lá thư"
              className={`${mobileTab === 'preview' ? 'block' : 'hidden md:block'} md:sticky md:top-0`}
            >
              <p className="field-label mb-2.5 hidden md:block">
                Xem trước trực tiếp
              </p>
              <div className="rounded-[22px] border border-[#F2C6CB] bg-[#FFF5F6] p-4 sm:p-5">
                <LetterStationeryCard letter={previewLetter} compact />
              </div>
            </aside>
          </div>
        </div>

        {/* Sticky Footer Action */}
        <footer className="flex shrink-0 items-center justify-end gap-3 border-t border-[#F2C6CB]/70 bg-[#FFFDF9] px-5 py-3.5 sm:px-7 pb-[max(0.95rem,env(safe-area-inset-bottom,0px))]">
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            className="btn-outline hidden min-h-[50px] items-center justify-center px-5 text-[1rem] font-bold cursor-pointer disabled:opacity-50 sm:inline-flex"
          >
            Hủy
          </button>
          <button
            type="submit"
            form="composer-form"
            disabled={isSubmitting}
            aria-busy={isSubmitting}
            className="btn-crimson inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl px-6 text-[1.0625rem] font-extrabold cursor-pointer disabled:cursor-wait disabled:opacity-80 sm:w-auto sm:min-w-[230px]"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={1.85} aria-hidden="true" />
                <span>Đang gửi thư…</span>
              </>
            ) : (
              <>
                <Send className="h-[18px] w-[18px]" strokeWidth={1.85} aria-hidden="true" />
                <span>Gửi &amp; treo lên cây</span>
              </>
            )}
          </button>
        </footer>
      </div>
    </div>
  );
}
