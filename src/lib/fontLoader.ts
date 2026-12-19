const EXTRA_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Charm:wght@400;700&family=Lora:ital,wght@0,400;0,500;1,400;1,500&family=Patrick+Hand&display=swap';

let loadPromise: Promise<void> | null = null;

/**
 * Lazily injects secondary Vietnamese handwritten/serif fonts (Charm, Patrick Hand, Lora)
 * when the Composer or Letter Reader opens, keeping initial page load crisp.
 */
export function ensureLetterFontsLoaded(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (loadPromise) return loadPromise;

  loadPromise = new Promise<void>((resolve) => {
    const existing = document.querySelector<HTMLLinkElement>('link[data-letter-fonts="true"]');
    if (existing) {
      resolve();
      return;
    }

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = EXTRA_FONTS_HREF;
    link.setAttribute('data-letter-fonts', 'true');
    link.onload = () => resolve();
    link.onerror = () => resolve();
    document.head.appendChild(link);
  });

  return loadPromise;
}

/**
 * Resolves once the browser's primary Vietnamese fonts are ready for 3D canvas rendering.
 */
export async function waitForPrimaryFonts(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 2500);
      }),
    ]);
  } catch {
    // Proceed gracefully if FontFaceSet rejects
  }
}
