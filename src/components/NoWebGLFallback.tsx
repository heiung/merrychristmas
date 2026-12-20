import { useMemo } from 'react';
import { Lock, Mail, MailOpen, Sparkles, TreePine } from 'lucide-react';
import {
  buildFallbackEnvelopeItems,
  getFallbackStageNotice,
  type FallbackReason,
} from '../lib/noWebglFallback';
import type { TreeEnvelopeItem } from '../types/scene';

export interface NoWebGLFallbackProps {
  mode: 'home' | 'tree';
  envelopes: readonly TreeEnvelopeItem[];
  onSelectEnvelope: (envelope: TreeEnvelopeItem) => void;
  reason?: FallbackReason;
}

function WinterTreeIllustration({ compact = false }: { compact?: boolean }) {
  return (
    <svg
      viewBox="0 0 360 360"
      className={`mx-auto h-auto w-full drop-shadow-[0_24px_48px_rgba(0,0,0,0.52)] ${
        compact ? 'max-w-[240px] sm:max-w-[280px]' : 'max-w-[280px] sm:max-w-[340px]'
      }`}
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
          <stop offset="0%" stopColor="#263b5e" stopOpacity="0.72" />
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
      <g stroke="#e8c070" strokeWidth="1.6" strokeOpacity="0.58" strokeLinecap="round">
        <path d="M138 134Q180 148 222 134" />
        <path d="M112 194Q180 218 248 194" />
        <path d="M88 264Q180 292 272 264" />
      </g>

      {/* Crimson & gold holiday baubles */}
      <g>
        <circle cx="148" cy="166" r="5" fill="#c41e2e" stroke="#f7dda0" strokeWidth="1" />
        <circle cx="212" cy="174" r="4.5" fill="#e8c070" stroke="#fff3c9" strokeWidth="0.9" />
        <circle cx="126" cy="236" r="5.2" fill="#d62638" stroke="#f7dda0" strokeWidth="1" />
        <circle cx="184" cy="228" r="4.6" fill="#f7dda0" stroke="#fff8e8" strokeWidth="0.9" />
        <circle cx="234" cy="244" r="5" fill="#c41e2e" stroke="#f7dda0" strokeWidth="1" />
      </g>

      {/* Warm golden twinkling lights */}
      <g className="holiday-twinkle">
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

/**
 * 2D fallback stage replacing `<ChristmasScene>` whenever WebGL is unavailable
 * or lost mid-session. Keeps all Variant A floating cards mounted on top while
 * rendering either a festive 2D tree backdrop (Home / empty Tree) or a flat
 * scrollable list of hanging envelopes (Tree page).
 */
export function NoWebGLFallback({
  mode,
  envelopes,
  onSelectEnvelope,
  reason = 'unsupported',
}: NoWebGLFallbackProps) {
  const items = useMemo(() => buildFallbackEnvelopeItems(envelopes), [envelopes]);
  const modeNotice = getFallbackStageNotice(reason);
  const showEnvelopeList = mode === 'tree' && items.length > 0;

  if (!showEnvelopeList) {
    return (
      <div
        data-testid="no-webgl-fallback"
        data-fallback-reason={reason}
        className={`winter-backdrop relative flex h-full w-full flex-col items-center justify-start overflow-hidden px-4 pb-[18rem] text-[#F5F7FA] sm:justify-center sm:pb-[16rem] ${
          // Tree mode reserves room for the Owner status pill (header + pill) on notched phones
          mode === 'tree'
            ? 'pt-[max(8.5rem,calc(env(safe-area-inset-top,0px)+7.5rem))] sm:pt-[6rem]'
            : 'pt-[max(4.75rem,calc(env(safe-area-inset-top,0px)+4rem))] sm:pt-16'
        }`}
      >
        <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#F2C6CB]/35 bg-[#122038]/80 px-4 py-1.5 text-[1rem] font-bold text-[#F5F7FA] shadow-[0_8px_24px_rgba(5,9,20,0.38)] backdrop-blur-sm">
          <TreePine className="h-4 w-4 shrink-0 text-[#FFE184]" aria-hidden="true" />
          <span>{modeNotice}</span>
        </p>

        <div className="flex w-full max-w-[360px] flex-1 items-center justify-center sm:flex-initial">
          <WinterTreeIllustration compact={mode === 'tree'} />
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="no-webgl-fallback"
      data-fallback-reason={reason}
      className="winter-backdrop scroll-contain relative h-full w-full overflow-y-auto px-4 pt-[max(8.5rem,calc(env(safe-area-inset-top,0px)+7.5rem))] pb-[20rem] text-[#F5F7FA] sm:px-6 sm:pt-[6rem] sm:pb-[19rem]"
    >
      <div className="mx-auto flex w-full max-w-[780px] flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#FFE184]/45 bg-[#173B2D]/90 shadow-[0_6px_18px_rgba(5,9,20,0.4)]"
            >
              <TreePine className="h-5 w-5 text-[#FFE184]" strokeWidth={1.9} />
            </span>
            <h2 className="font-display text-[1.35rem] font-bold leading-tight text-[#FFFDF9] sm:text-[1.5rem]">
              Phong bì treo trên cây
            </h2>
          </div>

          <p className="rounded-full border border-[#F2C6CB]/35 bg-[#122038]/85 px-3.5 py-1 text-[1rem] font-bold text-[#F5F7FA]/95">
            {modeNotice}
          </p>
        </div>

        <section
          role="region"
          aria-label="Các phong bì treo trên cây"
          data-testid="no-webgl-envelope-list"
        >
          <ul className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {items.map((item) => {
              const { envelope } = item;
              return (
                <li key={envelope.id}>
                  <button
                    type="button"
                    data-envelope-id={envelope.id}
                    data-envelope-slot={envelope.slot}
                    data-unread={item.isUnread ? 'true' : 'false'}
                    onClick={() => onSelectEnvelope(envelope)}
                    className={`flex min-h-[82px] w-full items-center gap-3.5 rounded-2xl border-2 bg-[#FFFDF9]/96 px-4 py-3.5 text-left text-[#241718] transition-[transform,border-color,background-color] duration-150 cursor-pointer active:scale-[0.98] motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:border-[#C41E2E] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#FFF5F6] ${
                      item.isUnread
                        ? 'fallback-envelope-unread border-[#C41E2E]'
                        : 'border-[#F2C6CB]/90 shadow-[0_12px_28px_rgba(5,9,20,0.36)]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="relative flex h-12 w-15 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-black/15 shadow-inner"
                      style={{ background: item.swatchGradient }}
                    >
                      <svg
                        viewBox="0 0 60 44"
                        className="absolute inset-0 h-full w-full"
                        fill="none"
                      >
                        <path
                          d="M3 4L30 25L57 4"
                          stroke={item.envelopeAccent}
                          strokeOpacity="0.85"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <span
                        className="relative z-[1] mt-2 h-4 w-4 rounded-full border border-white/75 shadow-sm"
                        style={{ backgroundColor: item.waxColor }}
                      />
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-[1.125rem] font-bold leading-snug text-[#241718]">
                        {item.senderDisplay}
                      </span>
                      <span className="mt-0.5 block truncate text-[1rem] font-semibold leading-snug text-[#4A383A]">
                        {item.templateName}
                      </span>
                      {item.isUnread && (
                        <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-[#C41E2E] bg-[#FFF0F1] px-2.5 py-0.5 text-[1rem] font-extrabold leading-tight text-[#B91929]">
                          <Sparkles className="h-4 w-4 shrink-0 text-[#C41E2E]" aria-hidden="true" />
                          <span>Chưa đọc</span>
                        </span>
                      )}
                    </span>

                    <span aria-hidden="true" className="shrink-0">
                      {item.status === 'unread' ? (
                        <Mail className="h-5 w-5 text-[#C41E2E]" strokeWidth={2} />
                      ) : item.status === 'read' ? (
                        <MailOpen className="h-5 w-5 text-[#6E565A]" strokeWidth={1.85} />
                      ) : (
                        <Lock className="h-5 w-5 text-[#A81624]/80" strokeWidth={1.9} />
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
