export type InAppBrowserName = 'Zalo' | 'Messenger' | 'Facebook' | 'Instagram' | 'TikTok';

interface InAppSignature {
  name: InAppBrowserName;
  pattern: RegExp;
}

const IN_APP_SIGNATURES: readonly InAppSignature[] = [
  {
    name: 'Zalo',
    pattern: /\bZalo(?:Theme|PC|App)?\b|Zalo\//i,
  },
  {
    name: 'Messenger',
    pattern: /MessengerForiOS|FBAN\/Messenger|Orca-Android|MessengerLite|FB_IAB.*Messenger|\bMessenger\b/i,
  },
  {
    name: 'Instagram',
    pattern: /\bInstagram\b/i,
  },
  {
    name: 'TikTok',
    pattern: /TikTok|BytedanceWebview|musical_ly|\bTrill\b|\bAweme\b/i,
  },
  {
    name: 'Facebook',
    pattern: /FBAN|FBAV|FB_IAB|FBIOS|FB4A|FBSV/i,
  },
];

/**
 * Detects whether the current (or provided) User-Agent belongs to a common in-app
 * WebView (Zalo, Messenger, Instagram, TikTok, Facebook) where cookie storage is
 * isolated from Safari/Chrome. Used solely to warn the owner on the "Cây đã sẵn sàng" screen.
 */
export function detectInAppBrowser(userAgent?: string): InAppBrowserName | null {
  const ua =
    userAgent !== undefined
      ? userAgent
      : typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
        ? navigator.userAgent
        : '';

  if (!ua) {
    return null;
  }

  for (const sig of IN_APP_SIGNATURES) {
    if (sig.pattern.test(ua)) {
      return sig.name;
    }
  }

  return null;
}
