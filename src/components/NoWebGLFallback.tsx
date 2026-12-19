import { Feather, Info, MailOpen } from 'lucide-react';
import type { LetterRecord } from '../../shared/letterValidation';
import { LETTER_TEMPLATES } from '../data/templates';

export interface NoWebGLFallbackProps {
  letters: LetterRecord[];
  onSelectLetter: (letter: LetterRecord) => void;
  onOpenComposer: () => void;
  reason?: 'unsupported' | 'context-lost';
}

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

function WinterTreeIllustration() {
  return (
    <svg
      viewBox="0 0 360 360"
      className="mx-auto h-auto w-full max-w-[300px] sm:max-w-[340px] drop-shadow-[0_24px_48px_rgba(0,0,0,0.5)]"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="fallback-star-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff3c9" stopOpacity="0.95" />
          <stop offset="45%" stopColor="#e8c070" stopOpacity="0.38" />
          <stop offset="100%" stopColor="#e8c070" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="fallback-tier-1" x1="180" y1="68" x2="180" y2="152" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#265a44" />
          <stop offset="100%" stopColor="#123025" />
        </linearGradient>
        <linearGradient id="fallback-tier-2" x1="180" y1="120" x2="180" y2="218" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#204f3b" />
          <stop offset="100%" stopColor="#0f2920" />
        </linearGradient>
        <linearGradient id="fallback-tier-3" x1="180" y1="176" x2="180" y2="294" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1b4333" />
          <stop offset="100%" stopColor="#0c2019" />
        </linearGradient>
        <radialGradient id="fallback-snow-hill" cx="50%" cy="15%" r="65%">
          <stop offset="0%" stopColor="#263b5e" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#081020" stopOpacity="0.1" />
        </radialGradient>
      </defs>

      {/* Soft snowfall dots */}
      <g fill="#e8f1fb">
        <circle cx="48" cy="64" r="2.2" opacity="0.65" />
        <circle cx="92" cy="36" r="1.4" opacity="0.55" />
        <circle cx="272" cy="48" r="2" opacity="0.7" />
        <circle cx="316" cy="94" r="1.6" opacity="0.55" />
        <circle cx="38" cy="184" r="1.8" opacity="0.45" />
        <circle cx="322" cy="212" r="2.3" opacity="0.5" />
        <circle cx="72" cy="242" r="1.4" opacity="0.6" />
        <circle cx="290" cy="264" r="1.5" opacity="0.45" />
        <circle cx="116" cy="96" r="1.2" opacity="0.5" />
        <circle cx="244" cy="112" r="1.2" opacity="0.5" />
      </g>

      {/* Snow ground glow */}
      <ellipse cx="180" cy="316" rx="134" ry="24" fill="url(#fallback-snow-hill)" />

      {/* Trunk */}
      <rect x="165" y="282" width="30" height="36" rx="5" fill="#3a2314" />

      {/* Tiered pine silhouette */}
      <path
        d="M180 176L72 292Q180 308 288 292Z"
        fill="url(#fallback-tier-3)"
        stroke="#2f6650"
        strokeWidth="1"
        strokeOpacity="0.4"
      />
      <path
        d="M180 120L96 218Q180 232 264 218Z"
        fill="url(#fallback-tier-2)"
        stroke="#36755b"
        strokeWidth="1"
        strokeOpacity="0.4"
      />
      <path
        d="M180 68L124 148Q180 160 236 148Z"
        fill="url(#fallback-tier-1)"
        stroke="#468e70"
        strokeWidth="1"
        strokeOpacity="0.45"
      />

      {/* Golden garland ribbons */}
      <g stroke="#e8c070" strokeWidth="1.5" strokeOpacity="0.55" strokeLinecap="round">
        <path d="M138 134Q180 148 222 134" />
        <path d="M112 194Q180 218 248 194" />
        <path d="M88 264Q180 292 272 264" />
      </g>

      {/* Hanging miniature envelopes */}
      <g>
        <g transform="translate(132 162) rotate(-8)">
          <rect x="0" y="0" width="22" height="15" rx="2" fill="#f5efe2" stroke="#c89b4b" strokeWidth="0.9" />
          <path d="M1 1L11 9L21 1" stroke="#b8893a" strokeWidth="0.9" />
          <circle cx="11" cy="9" r="2.2" fill="#8b1e2e" />
        </g>
        <g transform="translate(206 170) rotate(9)">
          <rect x="0" y="0" width="22" height="15" rx="2" fill="#6e1624" stroke="#e2be70" strokeWidth="0.9" />
          <path d="M1 1L11 9L21 1" stroke="#e2be70" strokeWidth="0.9" />
          <circle cx="11" cy="9" r="2.2" fill="#d4a94e" />
        </g>
        <g transform="translate(114 234) rotate(-6)">
          <rect x="0" y="0" width="24" height="16" rx="2" fill="#e2ecf7" stroke="#6c94c0" strokeWidth="0.9" />
          <path d="M1 1L12 10L23 1" stroke="#4a72a1" strokeWidth="0.9" />
          <circle cx="12" cy="10" r="2.2" fill="#4a72a1" />
        </g>
        <g transform="translate(172 222) rotate(4)">
          <rect x="0" y="0" width="22" height="15" rx="2" fill="#d8bc95" stroke="#4a311e" strokeWidth="0.8" />
          <path d="M1 1L11 9L21 1" stroke="#4a311e" strokeWidth="0.8" />
          <circle cx="11" cy="9" r="2.2" fill="#8b1e2e" />
        </g>
        <g transform="translate(226 244) rotate(7)">
          <rect x="0" y="0" width="22" height="15" rx="2" fill="#173b2d" stroke="#cf9e58" strokeWidth="0.9" />
          <path d="M1 1L11 9L21 1" stroke="#cf9e58" strokeWidth="0.9" />
          <circle cx="11" cy="9" r="2.2" fill="#a86e2f" />
        </g>
      </g>

      {/* Warm golden twinkling lights */}
      <g>
        <circle cx="152" cy="118" r="3.4" fill="#ffe6a8" />
        <circle cx="204" cy="112" r="2.8" fill="#f7dda0" />
        <circle cx="180" cy="144" r="3.2" fill="#fff0c4" />
        <circle cx="128" cy="198" r="3.4" fill="#f7dda0" />
        <circle cx="188" cy="186" r="3" fill="#ffe6a8" />
        <circle cx="232" cy="204" r="3.4" fill="#fff0c4" />
        <circle cx="102" cy="272" r="3.5" fill="#ffe6a8" />
        <circle cx="158" cy="264" r="3" fill="#f7dda0" />
        <circle cx="208" cy="270" r="3.2" fill="#fff0c4" />
        <circle cx="258" cy="276" r="3" fill="#f7dda0" />
      </g>

      {/* Topper star with halo */}
      <circle cx="180" cy="58" r="44" fill="url(#fallback-star-glow)" />
      <path
        d="M180 28L186.2 50.6L209.5 58L186.2 65.4L180 88L173.8 65.4L150.5 58L173.8 50.6L180 28Z"
        fill="#f7dda0"
      />
      <path
        d="M180 41L183.4 53.8L196.2 58L183.4 62.2L180 75L176.6 62.2L163.8 58L176.6 53.8L180 41Z"
        fill="#fff8e8"
      />
    </svg>
  );
}

export function NoWebGLFallback({
  letters,
  onSelectLetter,
  onOpenComposer,
  reason = 'unsupported',
}: NoWebGLFallbackProps) {
  return (
    <div className="scroll-contain relative h-full w-full overflow-y-auto bg-white px-5 pt-24 pb-28 text-[#0B0C0E] sm:px-8 sm:pt-28 md:pb-12">
      <div className="mx-auto flex w-full max-w-[920px] flex-col items-center">
        {/* Subtle reason banner */}
        <div
          role="status"
          className="mb-6 inline-flex max-w-xl items-center gap-2.5 rounded-full border border-[#E6E8EE] bg-[#F6F7F9] px-4 py-2 text-[0.8125rem] text-[#525660]"
        >
          <Info className="h-4 w-4 shrink-0 text-[#6A24FA]" strokeWidth={1.7} aria-hidden="true" />
          <span>
            {reason === 'context-lost'
              ? 'Ngữ cảnh đồ họa 3D tạm gián đoạn — bạn vẫn có thể đọc và viết thư ngay bên dưới.'
              : 'Thiết bị chưa hỗ trợ hiển thị 3D WebGL — mời bạn trải nghiệm phiên bản minh họa nhẹ nhàng.'}
          </span>
        </div>

        {/* Hero illustration inside dark night showcase frame */}
        <section className="w-full text-center">
          <div className="winter-backdrop mx-auto max-w-[380px] rounded-[24px] p-4 shadow-[0_18px_48px_rgba(11,12,14,0.16)]">
            <WinterTreeIllustration />
          </div>

          <h2 className="mt-6 font-display text-[1.9rem] font-medium tracking-[-0.03em] text-[#0B0C0E] leading-tight text-balance sm:text-[2.3rem]">
            Cây Thông Thư Giáng Sinh
          </h2>
          <p className="mx-auto mt-2.5 max-w-lg text-[0.94rem] leading-relaxed text-[#525660] text-pretty">
            Chọn mẫu giấy sang trọng, viết lời chúc ấm áp và chia sẻ liên kết riêng cho những người bạn yêu thương trong mùa lễ 2026.
          </p>

          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={onOpenComposer}
              className="btn-wollo-violet inline-flex min-h-[48px] items-center justify-center gap-2.5 px-7 text-[0.94rem] font-medium cursor-pointer"
            >
              <Feather className="h-[18px] w-[18px]" strokeWidth={1.7} aria-hidden="true" />
              <span>Viết thư Giáng sinh</span>
            </button>
          </div>
        </section>

        {/* Accessible list of hanging letters */}
        <section
          aria-labelledby="fallback-letters-heading"
          className="mt-10 w-full"
        >
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <MailOpen className="h-5 w-5 text-[#6A24FA]" strokeWidth={1.7} aria-hidden="true" />
              <h3
                id="fallback-letters-heading"
                className="font-display text-[1.25rem] font-medium tracking-[-0.02em] text-[#0B0C0E]"
              >
                Những lá thư đang treo trên cây
              </h3>
            </div>
            <span className="tabular-nums rounded-full bg-[#FFD428] px-3 py-1 text-[0.76rem] font-semibold text-[#0B0C0E]">
              {`${letters.length} lá thư`}
            </span>
          </div>

          {letters.length === 0 ? (
            <div className="rounded-2xl border border-[#E6E8EE] bg-[#F6F7F9] p-8 text-center">
              <p className="text-[0.95rem] text-[#525660]">
                Chưa có lá thư nào. Hãy viết lời chúc đầu tiên để mở màn mùa lễ!
              </p>
            </div>
          ) : (
            <ul className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {letters.map((item) => {
                const template = LETTER_TEMPLATES[item.template];
                const formattedDate = formatShortDate(item.created_at);

                return (
                  <li key={item.slug}>
                    <button
                      type="button"
                      onClick={() => onSelectLetter(item)}
                      className="flex min-h-[84px] w-full items-center gap-4 rounded-2xl border border-[#E6E8EE] bg-[#F6F7F9] p-4 text-left transition-[transform,border-color,background-color] duration-150 cursor-pointer active:scale-[0.98] motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:border-[#6A24FA] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white"
                    >
                      <span
                        aria-hidden="true"
                        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-black/15 shadow-inner"
                        style={{ background: template.swatchGradient }}
                      >
                        <span
                          className="h-4.5 w-4.5 rounded-full border border-white/60"
                          style={{ backgroundColor: template.waxColor }}
                        />
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-display text-[1.06rem] font-medium text-[#0B0C0E] truncate">
                            {`Gửi ${item.recipient}`}
                          </span>
                          {item.isSample && (
                            <span className="shrink-0 rounded-full border border-[#E2E5EC] bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#525660]">
                              Mẫu
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[0.83rem] text-[#525660] truncate">
                          {`Từ ${item.sender} · ${template.name}`}
                        </p>
                        {formattedDate && (
                          <time
                            dateTime={item.created_at}
                            className="mt-0.5 block text-[0.75rem] text-[#6E7482] tabular-nums"
                          >
                            {formattedDate}
                          </time>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
