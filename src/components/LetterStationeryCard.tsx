import { useMemo } from 'react';
import type { TemplateId } from '../../shared/templates';
import { LETTER_TEMPLATES } from '../data/templates';
import { ANONYMOUS_SENDER_LABEL } from '../types/scene';

export interface StationeryCardContent {
  sender: string | null;
  recipient: string;
  body: string;
  template: TemplateId;
  created_at: string;
}

export interface LetterStationeryCardProps {
  letter: StationeryCardContent;
  compact?: boolean;
  className?: string;
}

const VI_SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

function formatVietnameseDate(isoDate: string): string {
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) {
    return VI_SHORT_DATE_FORMATTER.format(new Date());
  }
  return VI_SHORT_DATE_FORMATTER.format(new Date(parsed));
}

export function LetterStationeryCard({
  letter,
  compact = false,
  className = '',
}: LetterStationeryCardProps) {
  const template = LETTER_TEMPLATES[letter.template];
  const formattedDate = useMemo(() => formatVietnameseDate(letter.created_at), [letter.created_at]);

  const recipientDisplay = letter.recipient.trim() || 'Người thương';
  const senderDisplay = (letter.sender ?? '').trim() || ANONYMOUS_SENDER_LABEL;
  const hasBody = letter.body.trim().length > 0;
  const isParchment = template.id === 'parchment';
  const isDark = Boolean(template.isDarkCard);

  // Per-template safe writing margins aligned precisely with generated artwork
  const topPaddingClass =
    template.id === 'forest-green'
      ? 'pt-[21%]'
      : template.id === 'kraft' || template.id === 'snowfall'
        ? 'pt-[19%]'
        : 'pt-[17%]';

  // Keep signature flourish & footer clear of bottom-left/right illustrations (pine, stag, spire, right pine)
  const signatureOffsetClass =
    template.id === 'parchment'
      ? 'pl-[48%] pr-[9%] text-center'
      : template.id === 'kraft' || template.id === 'snowfall'
        ? 'pl-[36%] pr-[12%] text-center'
        : 'px-[12%] text-center';
  const footerPaddingClass =
    template.id === 'snowfall'
      ? 'pl-[40%] pr-[18%]'
      : template.id === 'parchment'
        ? 'pl-[48%] pr-[14%]'
        : 'pl-[44%] pr-[11%]';
  const bottomPaddingClass =
    template.id === 'snowfall' || template.id === 'parchment' ? 'pb-[12%]' : 'pb-[10%]';

  // Keep full-size reading body strictly >= 16px (Lora 1.04rem); long letters scroll cleanly
  const bodySizeClass = compact
    ? 'text-[0.92rem] leading-[1.58] font-medium'
    : template.bodyFontClass;

  return (
    <article
      className={`relative mx-auto aspect-[3/4] w-full ${
        compact
          ? 'max-w-[295px]'
          : 'max-w-[min(476px,calc((100dvh-148px)*0.75))]'
      } ${
        isParchment
          ? 'bg-transparent drop-shadow-[0_28px_46px_rgba(0,0,0,0.78)]'
          : `stationery-${template.pattern} overflow-hidden rounded-2xl shadow-[0_30px_84px_rgba(0,0,0,0.68)]`
      } ${className}`}
      style={{
        color: template.inkColor,
      }}
    >
      {/* Full-bleed photorealistic stationery artwork matching the reference sheet */}
      <img
        src={template.cardImage}
        alt=""
        aria-hidden="true"
        decoding="async"
        className="pointer-events-none absolute inset-0 h-full w-full object-fill select-none"
      />

      {/* Safe inner writing canvas layered cleanly above artwork */}
      <div
        className={`relative flex h-full w-full flex-col justify-between gap-1.5 ${topPaddingClass} ${bottomPaddingClass}`}
      >
        {/* Recipient greeting */}
        <p
          className={`shrink-0 px-[13%] text-center font-display font-semibold italic tracking-[0.01em] break-words ${
            compact ? 'text-[1.05rem] leading-tight' : 'text-[1.32rem] sm:text-[1.48rem] leading-snug'
          }`}
          style={{
            color: template.accentColor,
            textShadow: isDark ? '0 1px 4px rgba(0, 0, 0, 0.55)' : '0 1px 0 rgba(255,255,255,0.28)',
          }}
        >
          {`Gửi ${recipientDisplay}!`}
        </p>

        {/* Scrollable body prose filling available safe space cleanly */}
        <div
          className={`scroll-contain min-h-0 flex-1 overflow-y-auto px-[12%] py-1 flex flex-col text-center whitespace-pre-wrap break-words text-pretty ${bodySizeClass}`}
          style={{
            fontFamily: template.bodyFont,
            fontStyle: hasBody ? (template.bodyItalic ? 'italic' : 'normal') : 'italic',
            color: hasBody ? template.inkColor : template.inkMuted,
            textShadow: isDark ? '0 1px 3px rgba(0, 0, 0, 0.48)' : undefined,
          }}
        >
          <div className="my-auto">
            {hasBody
              ? letter.body
              : 'Những dòng chúc Giáng sinh ấm áp của bạn sẽ hiện lên tại đây…'}
          </div>
        </div>

        {/* Lower block: signature flourish + right-aligned sender/date keeping bottom-left artwork clear */}
        <div className="shrink-0 flex flex-col">
          <p
            className={`font-display font-bold tracking-[0.01em] ${signatureOffsetClass} ${
              compact ? 'text-[1rem]' : 'text-[1.2rem] sm:text-[1.32rem]'
            }`}
            style={{
              color: template.accentColor,
              textShadow: isDark ? '0 1px 4px rgba(0, 0, 0, 0.5)' : undefined,
            }}
          >
            Merry Christmas! ♡
          </p>

          {template.id === 'ivory-gold' && (
            <div
              aria-hidden="true"
              className="mx-auto mt-1 h-[1px] w-24 bg-[#C89B4B]/60"
            />
          )}

          <footer
            className={`flex flex-col items-end text-right ${footerPaddingClass} ${
              compact ? 'mt-1' : 'mt-2'
            }`}
          >
            <p
              className={`font-display font-bold break-words max-w-full ${
                compact ? 'text-[0.92rem] leading-tight' : 'text-[1.08rem] sm:text-[1.18rem] leading-tight'
              }`}
              style={{
                color: template.inkColor,
                textShadow: isDark ? '0 1px 3px rgba(0, 0, 0, 0.5)' : undefined,
              }}
            >
              {`Từ: ${senderDisplay}`}
            </p>
            <time
              dateTime={Number.isNaN(Date.parse(letter.created_at)) ? undefined : letter.created_at}
              className={`font-sans font-bold tabular-nums mt-0.5 ${
                compact ? 'text-[0.8rem]' : 'text-[0.875rem]'
              }`}
              style={{
                color: template.inkMuted,
                textShadow: isDark ? '0 1px 2px rgba(0, 0, 0, 0.45)' : undefined,
              }}
            >
              {`Ngày: ${formattedDate}`}
            </time>
          </footer>
        </div>
      </div>
    </article>
  );
}
