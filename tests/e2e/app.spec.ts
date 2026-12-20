import { expect, test } from '@playwright/test';
import type { CreateTreeResponse } from '../../shared/treeValidation';
import { getServerClock, resetServerClock, shiftServerClock } from './helpers/clock';
import {
  createIsolatedSession,
  DEFAULT_E2E_BASE_URL,
  MOBILE_VIEWPORT,
} from './helpers/sessions';

const WEBGL_FALLBACK_TEXT = /Chế độ 2D · (Không cần đồ họa 3D|Cảnh 3D tạm gián đoạn)/i;

test.describe('Christmas Tree 3D app (E2E)', () => {
  test('opens home page and renders the 3D tree canvas via software WebGL without fallback', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/');

    const canvas = page.locator('canvas[role="img"]');
    await expect(canvas).toBeVisible();

    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(100);
    expect(box!.height).toBeGreaterThan(100);

    await expect(page.getByText(WEBGL_FALLBACK_TEXT)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('redirects legacy /thu/* links cleanly to the Home page', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/thu/bat-ky');

    await expect(page).toHaveURL(/\/$/);
    expect(new URL(page.url()).pathname).toBe('/');
    await expect(page.locator('canvas[role="img"]')).toBeVisible();
    await expect(page.getByText(WEBGL_FALLBACK_TEXT)).toHaveCount(0);

    await expect(page.getByRole('heading', { level: 1, name: 'Merry Christmas' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tạo cây thông của bạn' })).toBeVisible();
    await expect(page.getByRole('tablist')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Thông báo có thư mới' })).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('navigates hanging envelopes with Tab on an unlocked Tree, shows visible focus indicator, opens WishReaderModal via Enter, and closes via Escape', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    try {
      await shiftServerClock(request, { targetIso: '2026-12-20T05:00:00.000Z' });

      // Create Tree via page.context().request so `page` receives the HttpOnly Owner cookie
      const createTreeRes = await page.context().request.post('/api/trees', {
        headers: { 'X-Forwarded-For': '198.51.100.240' },
        data: {
          ownerName: 'Bảo Khang',
          greeting: 'Viết lời chúc cho mình nhé!',
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
      });
      expect(createTreeRes.status()).toBe(201);
      const created = (await createTreeRes.json()) as CreateTreeResponse;
      const slug = created.tree.slug;

      const w1Res = await request.post(`/api/trees/${slug}/wishes`, {
        headers: { 'X-Forwarded-For': '198.51.100.241' },
        data: {
          guestName: 'Minh Anh',
          anonymous: false,
          body: 'Chúc Bảo Khang một mùa Giáng sinh thật ấm áp và an lành!',
          template: 'velvet-red',
        },
      });
      expect(w1Res.status()).toBe(201);

      const w2Res = await request.post(`/api/trees/${slug}/wishes`, {
        headers: { 'X-Forwarded-For': '198.51.100.242' },
        data: {
          guestName: null,
          anonymous: true,
          body: 'Lời chúc bí mật mở bằng bàn phím qua phím Tab và Enter! 🎄',
          template: 'snowfall',
        },
      });
      expect(w2Res.status()).toBe(201);

      // Advance server clock past Unlock time so Owner can open envelopes
      await shiftServerClock(request, { targetIso: '2026-12-25T00:05:00.000Z' });

      // Use reduced motion so SwiftShader software WebGL uses the fast 180ms open path
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(`/cay/${slug}`);

      const canvas = page.locator('canvas[role="img"]');
      await expect(canvas).toBeVisible();
      await expect(page.getByText(WEBGL_FALLBACK_TEXT)).toHaveCount(0);
      const canvasLabel = await canvas.getAttribute('aria-label');
      expect(canvasLabel).toContain('Tab');
      expect(canvasLabel).not.toContain('danh sách thư');

      const envelopeRegion = page.getByRole('region', { name: 'Các phong bì treo trên cây' });
      const envelopeButtons = envelopeRegion.getByRole('button');
      await expect(envelopeButtons).toHaveCount(2);

      const firstEnvelopeBtn = envelopeRegion.getByRole('button', { name: /Minh Anh/i });
      const secondEnvelopeBtn = envelopeRegion.getByRole('button', { name: /Một người bí mật/i });
      await expect(firstEnvelopeBtn).toHaveAttribute('data-envelope-slot', '0');
      await expect(secondEnvelopeBtn).toHaveAttribute('data-envelope-slot', '1');

      // Reach the first envelope purely by pressing Tab from the start of the document
      let reachedFirst = false;
      for (let i = 0; i < 25; i += 1) {
        await page.keyboard.press('Tab');
        const isFocused = await firstEnvelopeBtn.evaluate((el) => document.activeElement === el);
        if (isFocused) {
          reachedFirst = true;
          break;
        }
      }
      expect(reachedFirst).toBe(true);

      // Focused button reveals visibly with accessible size (>= 44px tall)
      const firstBox = await firstEnvelopeBtn.boundingBox();
      expect(firstBox).not.toBeNull();
      expect(firstBox!.width).toBeGreaterThan(100);
      expect(firstBox!.height).toBeGreaterThanOrEqual(44);

      // Next Tab moves directly to the second envelope in fixed slot order
      await page.keyboard.press('Tab');
      await expect(secondEnvelopeBtn).toBeFocused();
      const secondBox = await secondEnvelopeBtn.boundingBox();
      expect(secondBox).not.toBeNull();
      expect(secondBox!.width).toBeGreaterThan(100);
      expect(secondBox!.height).toBeGreaterThanOrEqual(44);

      // Pressing Enter opens WishReaderModal with the Wish content
      await page.keyboard.press('Enter');

      const readerDialog = page.getByRole('dialog');
      await expect(readerDialog).toBeVisible({ timeout: 15_000 });
      await expect(readerDialog).toContainText('Gửi Bảo Khang!');
      await expect(readerDialog).toContainText('Từ: Một người bí mật');
      await expect(readerDialog).toContainText(
        'Lời chúc bí mật mở bằng bàn phím qua phím Tab và Enter! 🎄',
      );

      // Pressing Escape closes the reader cleanly back to the Tree view
      await page.keyboard.press('Escape');
      await expect(readerDialog).toHaveCount(0);
      expect(pageErrors).toEqual([]);
    } finally {
      await resetServerClock(request);
    }
  });

  test('supports at least two isolated browser sessions with separate cookies simultaneously', async ({
    baseURL,
  }) => {
    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;
    const ownerSession = await createIsolatedSession({ baseURL: appOrigin });
    const guestSession = await createIsolatedSession({ baseURL: appOrigin });

    try {
      await ownerSession.context.addCookies([
        {
          name: 'tree_owner_session',
          value: 'owner-secret-token',
          url: appOrigin,
        },
      ]);

      await guestSession.context.addCookies([
        {
          name: 'tree_guest_session',
          value: 'guest-device-token',
          url: appOrigin,
        },
      ]);

      await ownerSession.page.goto('/');
      await expect(ownerSession.page.locator('canvas[role="img"]')).toBeVisible();

      await guestSession.page.goto('/');
      await expect(guestSession.page.locator('canvas[role="img"]')).toBeVisible();

      const [ownerBrowserCookies, guestBrowserCookies] = await Promise.all([
        ownerSession.context.cookies(appOrigin),
        guestSession.context.cookies(appOrigin),
      ]);

      expect(ownerBrowserCookies.map((c) => `${c.name}=${c.value}`)).toEqual([
        'tree_owner_session=owner-secret-token',
      ]);
      expect(guestBrowserCookies.map((c) => `${c.name}=${c.value}`)).toEqual([
        'tree_guest_session=guest-device-token',
      ]);

      const [ownerDocCookie, guestDocCookie] = await Promise.all([
        ownerSession.page.evaluate(() => document.cookie),
        guestSession.page.evaluate(() => document.cookie),
      ]);

      expect(ownerDocCookie).toContain('tree_owner_session=owner-secret-token');
      expect(ownerDocCookie).not.toContain('tree_guest_session');

      expect(guestDocCookie).toContain('tree_guest_session=guest-device-token');
      expect(guestDocCookie).not.toContain('tree_owner_session');
    } finally {
      await Promise.all([ownerSession.close(), guestSession.close()]);
    }
  });

  test('emulates Zalo in-app browser User-Agent and mobile viewport while keeping 3D WebGL active', async ({
    browser,
    baseURL,
  }) => {
    const zaloSession = await createIsolatedSession({
      browser,
      baseURL,
      preset: 'zalo-mobile',
    });

    try {
      await zaloSession.page.goto('/');

      await expect(zaloSession.page.locator('canvas[role="img"]')).toBeVisible();
      await expect(zaloSession.page.getByText(WEBGL_FALLBACK_TEXT)).toHaveCount(0);

      const envInfo = await zaloSession.page.evaluate(() => ({
        userAgent: navigator.userAgent,
        width: window.innerWidth,
        height: window.innerHeight,
      }));

      expect(envInfo.userAgent).toContain('Zalo');
      expect(envInfo.width).toBe(MOBILE_VIEWPORT.width);
      expect(envInfo.height).toBe(MOBILE_VIEWPORT.height);

      await expect(
        zaloSession.page.getByRole('button', { name: 'Tạo cây thông của bạn' }),
      ).toBeVisible();
      await expect(zaloSession.page.getByRole('tablist')).toHaveCount(0);
    } finally {
      await zaloSession.close();
    }
  });

  test('allows E2E tests to shift and reset the server clock via /api/__test/clock', async ({
    request,
  }) => {
    try {
      const shifted = await shiftServerClock(request, {
        targetIso: '2027-12-25T00:00:00.000Z',
      });
      expect(shifted.serverNow.startsWith('2027-12-25T00:00:')).toBe(true);

      const snapshot = await getServerClock(request);
      expect(Date.parse(snapshot.serverNow)).toBeGreaterThanOrEqual(
        Date.parse(shifted.serverNow),
      );
    } finally {
      const reset = await resetServerClock(request);
      expect(reset.offsetMs).toBe(0);
    }
  });
});
