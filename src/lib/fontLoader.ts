export const APP_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,SOFT,wght@0,9..144,50,600..800;1,9..144,50,600..700&family=Lora:ital,wght@0,500;0,600;0,700;1,500;1,600&family=Nunito:wght@500;600;700;800&display=swap';

/**
 * Sample string containing Vietnamese diacritics (including stacked vowels ữ ỡ ặ ẫ)
 * so FontFaceSet.load() fetches the `vietnamese` unicode-range subset before canvas draws.
 */
const VIETNAMESE_FONT_SAMPLE = 'Giáng sinh Lời chúc Một người bí mật ữ ỡ ặ ẫ';

const PRIMARY_CANVAS_FONT_SPECS = [
  'italic 600 22px "Fraunces"',
  '600 17px "Fraunces"',
  '700 32px "Fraunces"',
  '700 24px "Nunito"',
];

const LETTER_FONT_SPECS = [
  ...PRIMARY_CANVAS_FONT_SPECS,
  '500 17px "Lora"',
  'italic 600 20px "Lora"',
];

const FONT_TIMEOUT_MS = 2500;

let stylesheetPromise: Promise<void> | null = null;
let letterFontsPromise: Promise<void> | null = null;

function ensureAppFontsStylesheet(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (stylesheetPromise) return stylesheetPromise;

  stylesheetPromise = new Promise<void>((resolve) => {
    const existing = document.querySelector<HTMLLinkElement>(
      'link[data-app-fonts="true"], link[href*="family=Fraunces"]',
    );
    if (existing) {
      if (existing.rel === 'stylesheet') {
        resolve();
        return;
      }
      const onDone = () => resolve();
      existing.addEventListener('load', onDone, { once: true });
      existing.addEventListener('error', onDone, { once: true });
      window.setTimeout(resolve, FONT_TIMEOUT_MS);
      return;
    }

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = APP_FONTS_HREF;
    link.setAttribute('data-app-fonts', 'true');
    link.onload = () => resolve();
    link.onerror = () => resolve();
    document.head.appendChild(link);
  });

  return stylesheetPromise;
}

async function loadFontSpecsWithTimeout(specs: string[]): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;

  const fontLoads = specs.map((spec) =>
    document.fonts.load(spec, VIETNAMESE_FONT_SAMPLE).catch(() => []),
  );

  try {
    await Promise.race([
      Promise.allSettled([document.fonts.ready, ...fontLoads]).then(() => undefined),
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, FONT_TIMEOUT_MS);
      }),
    ]);
  } catch {
    // Proceed gracefully if FontFaceSet rejects
  }
}

/**
 * Ensures the app's Vietnamese-capable fonts (Fraunces, Nunito, Lora) are loaded
 * before rendering stationery cards in the Composer or Letter Reader.
 */
export function ensureLetterFontsLoaded(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (letterFontsPromise) return letterFontsPromise;

  letterFontsPromise = ensureAppFontsStylesheet().then(() =>
    loadFontSpecsWithTimeout(LETTER_FONT_SPECS),
  );
  return letterFontsPromise;
}

/**
 * Resolves once the browser's primary Vietnamese fonts (Fraunces, Nunito) and their
 * Vietnamese diacritic subsets are ready for 3D envelope canvas rendering.
 */
export async function waitForPrimaryFonts(): Promise<void> {
  if (typeof document === 'undefined') return;
  await ensureAppFontsStylesheet();
  await loadFontSpecsWithTimeout(PRIMARY_CANVAS_FONT_SPECS);
}
