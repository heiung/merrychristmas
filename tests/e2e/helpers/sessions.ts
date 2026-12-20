import {
  chromium,
  devices,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';

export const DEFAULT_E2E_PORT = Number(process.env.E2E_PORT || 5179);
export const DEFAULT_E2E_BASE_URL = `http://127.0.0.1:${DEFAULT_E2E_PORT}`;

export const SOFTWARE_WEBGL_LAUNCH_ARGS = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-webgl',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
] as const;

export const MOBILE_VIEWPORT = {
  width: 390,
  height: 844,
} as const;

export const IN_APP_USER_AGENTS = {
  zalo: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Zalo/24.06.01',
  messenger:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/460.0.0]',
  instagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0',
  facebook:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/460.0.0]',
} as const;

export type SessionPreset = 'desktop' | 'mobile' | 'zalo-mobile' | 'messenger-mobile';

export interface CreateIsolatedSessionOptions {
  /**
   * Optional shared browser instance. When omitted, launches a dedicated Chromium
   * process so simultaneous 3D WebGL sessions do not starve a shared SwiftShader GPU process.
   */
  browser?: Browser;
  baseURL?: string;
  preset?: SessionPreset;
  userAgent?: string;
  viewport?: { width: number; height: number };
  reducedMotion?: 'reduce' | 'no-preference';
  contextOptions?: BrowserContextOptions;
}

export interface IsolatedBrowserSession {
  context: BrowserContext;
  page: Page;
  close: () => Promise<void>;
}

function resolvePresetOptions(preset: SessionPreset): BrowserContextOptions {
  switch (preset) {
    case 'mobile':
      return {
        viewport: { ...MOBILE_VIEWPORT },
        isMobile: true,
        hasTouch: true,
      };
    case 'zalo-mobile':
      return {
        viewport: { ...MOBILE_VIEWPORT },
        isMobile: true,
        hasTouch: true,
        userAgent: IN_APP_USER_AGENTS.zalo,
      };
    case 'messenger-mobile':
      return {
        viewport: { ...MOBILE_VIEWPORT },
        isMobile: true,
        hasTouch: true,
        userAgent: IN_APP_USER_AGENTS.messenger,
      };
    case 'desktop':
    default:
      return {
        ...devices['Desktop Chrome'],
      };
  }
}

export async function createIsolatedSession(
  options: CreateIsolatedSessionOptions = {},
): Promise<IsolatedBrowserSession> {
  const ownedBrowser = options.browser
    ? null
    : await chromium.launch({
        args: [...SOFTWARE_WEBGL_LAUNCH_ARGS],
      });

  const browser = options.browser ?? ownedBrowser!;
  const presetOptions = resolvePresetOptions(options.preset ?? 'desktop');
  const mergedOptions: BrowserContextOptions = {
    baseURL: options.baseURL ?? DEFAULT_E2E_BASE_URL,
    ...presetOptions,
    ...options.contextOptions,
  };

  if (options.userAgent !== undefined) {
    mergedOptions.userAgent = options.userAgent;
  }
  if (options.viewport !== undefined) {
    mergedOptions.viewport = options.viewport;
  }
  if (options.reducedMotion !== undefined) {
    mergedOptions.reducedMotion = options.reducedMotion;
  }

  try {
    const context = await browser.newContext(mergedOptions);
    const page = await context.newPage();

    return {
      context,
      page,
      close: async () => {
        try {
          await context.close();
        } finally {
          if (ownedBrowser) {
            await ownedBrowser.close();
          }
        }
      },
    };
  } catch (error) {
    if (ownedBrowser) {
      await ownedBrowser.close();
    }
    throw error;
  }
}
