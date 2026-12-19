import { expect, test } from '@playwright/test';
import { getServerClock, resetServerClock, shiftServerClock } from './helpers/clock';
import {
  createIsolatedSession,
  DEFAULT_E2E_BASE_URL,
  MOBILE_VIEWPORT,
} from './helpers/sessions';

const WEBGL_FALLBACK_TEXT = /chưa hỗ trợ hiển thị 3D WebGL|Ngữ cảnh đồ họa 3D tạm gián đoạn/i;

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

  test('opens a sample letter link and lets the reader view the letter', async ({ page }) => {
    // Use reduced motion so SwiftShader software WebGL does not bottleneck on 18+ clamped animation frames
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/thu/sample-velvet-01');

    await expect(page.locator('canvas[role="img"]')).toBeVisible();
    await expect(page.getByText(WEBGL_FALLBACK_TEXT)).toHaveCount(0);

    const recipientCard = page.getByRole('region', { name: 'Thông báo có thư mới' });
    await expect(recipientCard).toBeVisible();
    await expect(recipientCard).toContainText('Từ Bảo Khang gửi Minh Anh');

    await page.getByRole('button', { name: 'Mở thư của bạn' }).click();

    const readerDialog = page.getByRole('dialog');
    await expect(readerDialog).toBeVisible();
    await expect(readerDialog).toContainText('Minh Anh');
    await expect(readerDialog).toContainText('Giáng sinh này tuy trời không rơi tuyết trắng ngoài phố');
  });

  test('navigates hanging envelopes with Tab, shows visible focus indicator, and opens a sample letter via Enter', async ({
    page,
  }) => {
    // Use reduced motion so SwiftShader software WebGL uses the fast 180ms open path
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // Legacy sample letters remain accessible on /thu/... until Ticket 14 removes the 1:1 flow
    await page.goto('/thu/sample-velvet-01');

    const canvas = page.locator('canvas[role="img"]');
    await expect(canvas).toBeVisible();
    await expect(page.getByText(WEBGL_FALLBACK_TEXT)).toHaveCount(0);
    const canvasLabel = await canvas.getAttribute('aria-label');
    expect(canvasLabel).toContain('Tab');
    expect(canvasLabel).not.toContain('danh sách thư');

    const envelopeRegion = page.getByRole('region', { name: 'Các phong bì treo trên cây' });
    const envelopeButtons = envelopeRegion.getByRole('button');
    await expect(envelopeButtons).toHaveCount(6);

    const firstEnvelopeBtn = envelopeRegion.getByRole('button', { name: /Bảo Khang/i });
    const secondEnvelopeBtn = envelopeRegion.getByRole('button', { name: /Thanh Thảo/i });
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

    // Pressing Enter triggers the same open flow as tapping the 3D envelope
    await page.keyboard.press('Enter');

    const readerDialog = page.getByRole('dialog');
    await expect(readerDialog).toBeVisible();
    await expect(readerDialog).toContainText('Gia đình thương yêu');
    await expect(readerDialog).toContainText(
      'Càng lớn con càng hiểu chẳng có món quà Giáng sinh nào quý giá hơn bữa cơm nóng bên mái nhà mình',
    );

    // Closing the reader returns cleanly to the tree view
    await page.keyboard.press('Escape');
    await expect(readerDialog).toBeHidden();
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
      await expect(
        zaloSession.page.getByRole('tablist', { name: 'Chuyển mục hiển thị' }),
      ).toHaveCount(0);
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
