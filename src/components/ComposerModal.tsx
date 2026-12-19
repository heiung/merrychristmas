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
        className="modal-backdrop absolute inset-0 bg-[#0B0C0E]/38 backdrop-blur-sm"
      />

      {/* Dialog Surface */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-state={animState}
        className="modal-surface relative flex h-full w-full flex-col overflow-hidden bg-white text-[#0B0C0E] shadow-[0_28px_80px_rgba(11,12,14,0.18)] sm:h-auto sm:max-h-[92vh] sm:max-w-[1040px] sm:rounded-[28px] sm:border sm:border-[#E6E8EE]"
      >
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-[#ECEDF2] px-5 py-4 sm:px-7">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="font-display text-[1.35rem] font-medium tracking-[-0.025em] text-[#0B0C0E] leading-tight sm:text-[1.6rem]"
            >
              Viết thư Giáng sinh
            </h2>
            <p className="mt-0.5 text-[0.8125rem] text-[#525660]">
              Chọn mẫu giấy, viết lời chúc và treo lên cây thông 3D
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            aria-label="Đóng cửa sổ soạn thư"
            className="btn-wollo-outline flex h-11 w-11 shrink-0 items-center justify-center rounded-xl cursor-pointer disabled:opacity-50"
          >
            <X className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
          </button>
        </header>

        {/* Inline Unsaved Draft Confirmation Bar */}
        {confirmDiscard && (
          <div
            role="alertdialog"
            aria-label="Xác nhận bỏ bản nháp"
            className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#F45197]/30 bg-[#FFF2F7] px-5 py-3 sm:px-7"
          >
            <p className="text-[0.875rem] font-medium text-[#0B0C0E]">
              Bỏ bản nháp? Nội dung bạn đang viết sẽ không được lưu.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="btn-wollo-outline min-h-[40px] rounded-xl px-4 text-[0.85rem] font-medium cursor-pointer"
              >
                Tiếp tục viết
              </button>
              <button
                type="button"
                onClick={forceClose}
                className="min-h-[40px] rounded-xl bg-[#D92D6F] px-4 text-[0.85rem] font-medium text-white transition-colors cursor-pointer active:scale-[0.97] motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#BE235E]"
              >
                Đóng
              </button>
            </div>
          </div>
        )}

        {/* Mobile Segmented Toggle */}
        <div className="shrink-0 border-b border-[#ECEDF2] px-5 py-3 md:hidden">
          <div
            role="tablist"
            aria-label="Chuyển đổi soạn thư và xem trước"
            className="grid grid-cols-2 gap-1 rounded-2xl bg-[#F6F7F9] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'write'}
              onClick={() => setMobileTab('write')}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-[0.875rem] font-medium transition-[background-color,color,transform] duration-150 cursor-pointer active:scale-[0.97] motion-reduce:active:scale-100 ${
                mobileTab === 'write'
                  ? 'bg-[#0B0C0E] text-white'
                  : 'text-[#525660]'
              }`}
            >
              <PenLine className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
              <span>Soạn thư</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'preview'}
              onClick={() => setMobileTab('preview')}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-[0.875rem] font-medium transition-[background-color,color,transform] duration-150 cursor-pointer active:scale-[0.97] motion-reduce:active:scale-100 ${
                mobileTab === 'preview'
                  ? 'bg-[#0B0C0E] text-white'
                  : 'text-[#525660]'
              }`}
            >
              <Eye className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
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
                  className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[0.875rem] text-red-900"
                >
                  <AlertCircle
                    className="mt-0.5 h-4.5 w-4.5 shrink-0 text-red-600"
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                  <p className="leading-relaxed">{submitError}</p>
                </div>
              )}

              {/* Template Selector */}
              <fieldset className="space-y-2.5">
                <legend
                  id={templateGroupLabelId}
                  className="text-[0.76rem] font-semibold uppercase tracking-[0.12em] text-[#525660]"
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
                        className={`group relative flex min-h-[64px] flex-col justify-between rounded-2xl border p-2.5 text-left transition-[transform,border-color,background-color,box-shadow] duration-150 cursor-pointer active:scale-[0.97] motion-reduce:active:scale-100 ${
                          selected
                            ? 'border-[#6A24FA] bg-white shadow-[0_0_0_2px_rgba(106,36,250,0.16)]'
                            : 'border-[#E6E8EE] bg-[#F6F7F9] [@media(hover:hover)_and_(pointer:fine)]:hover:border-[#C2C7D4] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white'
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
                                className="flex h-4.5 w-4.5 items-center justify-center rounded-full bg-[#6A24FA] text-white"
                              >
                                <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                              </span>
                            )}
                          </span>
                        </div>
                        <span className="mt-2 text-[0.78rem] font-semibold text-[#0B0C0E] leading-tight">
                          {item.name}
                        </span>
                        <span className="mt-0.5 text-[0.68rem] text-[#525660] leading-tight">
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
                    className="text-[0.875rem] font-medium text-[#0B0C0E]"
                  >
                    Tên người nhận
                  </label>
                  <span
                    className="tabular-nums text-[0.78rem] text-[#6E7482]"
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
                  className={`min-h-[46px] w-full rounded-xl border bg-[#F6F7F9] px-3.5 py-2.5 text-[16px] text-[#0B0C0E] placeholder:text-[#868C9B] transition-[border-color,background-color] duration-150 focus:bg-white ${
                    fieldErrors.recipient
                      ? 'border-red-500'
                      : 'border-[#E6E8EE] focus:border-[#6A24FA]'
                  }`}
                />
                {fieldErrors.recipient && (
                  <p id={recipientErrId} role="alert" className="text-[0.8125rem] text-red-600">
                    {fieldErrors.recipient}
                  </p>
                )}
              </div>

              {/* Sender */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={senderId}
                    className="text-[0.875rem] font-medium text-[#0B0C0E]"
                  >
                    Tên người gửi
                  </label>
                  <span
                    className="tabular-nums text-[0.78rem] text-[#6E7482]"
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
                  className={`min-h-[46px] w-full rounded-xl border bg-[#F6F7F9] px-3.5 py-2.5 text-[16px] text-[#0B0C0E] placeholder:text-[#868C9B] transition-[border-color,background-color] duration-150 focus:bg-white ${
                    fieldErrors.sender
                      ? 'border-red-500'
                      : 'border-[#E6E8EE] focus:border-[#6A24FA]'
                  }`}
                />
                {fieldErrors.sender && (
                  <p id={senderErrId} role="alert" className="text-[0.8125rem] text-red-600">
                    {fieldErrors.sender}
                  </p>
                )}
              </div>

              {/* Body */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={bodyId}
                    className="text-[0.875rem] font-medium text-[#0B0C0E]"
                  >
                    Lời chúc Giáng sinh
                  </label>
                  <span
                    className="tabular-nums text-[0.78rem] text-[#6E7482]"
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
                  className={`scroll-contain min-h-[140px] w-full resize-y rounded-xl border bg-[#F6F7F9] px-3.5 py-3 text-[16px] leading-relaxed text-[#0B0C0E] placeholder:text-[#868C9B] transition-[border-color,background-color] duration-150 focus:bg-white ${
                    fieldErrors.body
                      ? 'border-red-500'
                      : 'border-[#E6E8EE] focus:border-[#6A24FA]'
                  }`}
                />
                {fieldErrors.body && (
                  <p id={bodyErrId} role="alert" className="text-[0.8125rem] text-red-600">
                    {fieldErrors.body}
                  </p>
                )}
              </div>
            </form>

            {/* Right Column: Live Preview on crisp neutral gallery mat */}
            <aside
              aria-label="Xem trước lá thư"
              className={`${mobileTab === 'preview' ? 'block' : 'hidden md:block'} md:sticky md:top-0`}
            >
              <p className="mb-2.5 hidden text-[0.76rem] font-semibold uppercase tracking-[0.12em] text-[#525660] md:block">
                Xem trước trực tiếp
              </p>
              <div className="rounded-[22px] border border-[#E6E8EE] bg-[#F4F5F8] p-4 sm:p-5">
                <LetterStationeryCard letter={previewLetter} compact />
              </div>
            </aside>
          </div>
        </div>

        {/* Sticky Footer Action */}
        <footer className="flex shrink-0 items-center justify-end gap-3 border-t border-[#ECEDF2] bg-white px-5 py-3.5 sm:px-7 pb-[max(0.95rem,env(safe-area-inset-bottom,0px))]">
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            className="btn-wollo-outline hidden min-h-[48px] items-center justify-center px-5 text-[0.9rem] font-medium cursor-pointer disabled:opacity-50 sm:inline-flex"
          >
            Hủy
          </button>
          <button
            type="submit"
            form="composer-form"
            disabled={isSubmitting}
            aria-busy={isSubmitting}
            className="btn-wollo-violet inline-flex min-h-[48px] w-full items-center justify-center gap-2 px-6 text-[0.94rem] font-medium cursor-pointer disabled:cursor-wait disabled:opacity-80 sm:w-auto sm:min-w-[216px]"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={1.75} aria-hidden="true" />
                <span>Đang gửi thư…</span>
              </>
            ) : (
              <>
                <Send className="h-[17px] w-[17px]" strokeWidth={1.7} aria-hidden="true" />
                <span>Gửi &amp; treo lên cây</span>
              </>
            )}
          </button>
        </footer>
      </div>
    </div>
  );
}
