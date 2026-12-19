import { useMemo } from 'react';
import type { LetterRecord } from '../../shared/letterValidation';
import { LETTER_TEMPLATES } from '../data/templates';

export interface LetterStationeryCardProps {
  letter: Pick<LetterRecord, 'sender' | 'recipient' | 'body' | 'template' | 'created_at'>;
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
  const senderDisplay = letter.sender.trim() || 'Một người gửi ấm áp';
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

  // Scale body font gently so 2-paragraph Vietnamese letters fit cleanly without inner scrollbars
  const bodyLength = letter.body.trim().length;
  const bodySizeClass = compact
    ? bodyLength > 260
      ? 'text-[0.76rem] leading-[1.48]'
      : 'text-[0.84rem] leading-[1.54]'
    : bodyLength > 340
      ? 'text-[0.86rem] sm:text-[0.92rem] leading-[1.56]'
      : 'text-[0.95rem] sm:text-[1.02rem] leading-[1.62]';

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
          className={`shrink-0 px-[13%] text-center font-serif font-semibold italic tracking-[0.01em] break-words ${
            compact ? 'text-[1.02rem] leading-tight' : 'text-[1.28rem] sm:text-[1.44rem] leading-snug'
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
            className={`font-semibold tracking-wide ${signatureOffsetClass} ${
              compact ? 'text-[0.95rem]' : 'text-[1.14rem] sm:text-[1.28rem]'
            }`}
            style={{
              fontFamily: "'Dancing Script', 'Be Vietnam Pro', cursive",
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
              className={`font-serif font-semibold break-words max-w-full ${
                compact ? 'text-[0.84rem] leading-tight' : 'text-[1.06rem] sm:text-[1.16rem] leading-tight'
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
              className={`font-medium tabular-nums mt-0.5 ${
                compact ? 'text-[0.68rem]' : 'text-[0.76rem]'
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
