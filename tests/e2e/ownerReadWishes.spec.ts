import { expect, test } from '@playwright/test';
import type { CreateTreeResponse } from '../../shared/treeValidation';
import { resetServerClock, shiftServerClock } from './helpers/clock';
import { createIsolatedSession, DEFAULT_E2E_BASE_URL } from './helpers/sessions';

const BEFORE_UNLOCK_ISO = '2026-12-20T05:00:00.000Z';
const AFTER_UNLOCK_ISO = '2026-12-25T00:10:00.000Z';

function buildLongVietnameseWish(): { body: string; startSentinel: string; endSentinel: string } {
  const startSentinel = 'ĐẦU_THƯ_CHÚC_GIÁNG_SINH_Ữ_Ỡ_Ặ_Ẫ_🎄';
  const endSentinel = 'CUỐI_THƯ_TRỌN_VẸN_AN_LÀNH_2026_💛';
  const paragraph =
    'Chúc Bảo Khang một mùa Giáng sinh thật ấm áp, bình an, mạnh khỏe và tràn ngập niềm vui bên gia đình cùng những người thương yêu. Mong năm mới mang đến thật nhiều cơ hội tốt đẹp và những kỷ niệm đáng nhớ! ';
  const body = `${startSentinel}\n\n${paragraph.repeat(20)}\n\n${endSentinel}`;
  return { body, startSentinel, endSentinel };
}

test.describe('Owner reads Wishes from Unlock time onward (Ticket 09)', () => {
  test('Owner opens long scrollable & anonymous wishes via keyboard after unlock; Guest still sees sealed toast and can submit a post-unlock wish', async ({
    browser,
    baseURL,
    request,
  }) => {
    test.setTimeout(120_000);
    await request.get('/api/trees/warmup-slug-0000');

    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;
    const ownerSession = await createIsolatedSession({
      browser,
      baseURL: appOrigin,
      reducedMotion: 'reduce',
    });
    let guestSession: Awaited<ReturnType<typeof createIsolatedSession>> | null = null;

    const ownerErrors: Error[] = [];
    const guestErrors: Error[] = [];
    ownerSession.page.on('pageerror', (err) => ownerErrors.push(err));

    try {
      await shiftServerClock(request, { targetIso: BEFORE_UNLOCK_ISO });

      // 1. Owner creates a Tree (unlocks 2026-12-25 00:00 UTC+7 = 2026-12-24T17:00:00.000Z)
      const createTreeRes = await ownerSession.context.request.post('/api/trees', {
        headers: { 'X-Forwarded-For': '198.51.100.191' },
        data: {
          ownerName: 'Bảo Khang',
          greeting: 'Viết cho mình những lời chúc ấm áp nhé!',
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
      });
      expect(createTreeRes.status()).toBe(201);
      const created = (await createTreeRes.json()) as CreateTreeResponse;
      const slug = created.tree.slug;

      // 2. Two Guests submit wishes before unlock (1 long named wish + 1 anonymous wish)
      const { body: longBody, startSentinel, endSentinel } = buildLongVietnameseWish();
      const anonBody = 'BÍ_MẬT_ẨN_DANH_Chúc Bảo Khang Giáng sinh rực rỡ niềm vui! 🎁';

      const w1Res = await request.post(`/api/trees/${slug}/wishes`, {
        headers: { 'X-Forwarded-For': '198.51.100.191' },
        data: {
          guestName: 'Minh Anh',
          anonymous: false,
          body: longBody,
          template: 'velvet-red',
        },
      });
      expect(w1Res.status()).toBe(201);

      const w2Res = await request.post(`/api/trees/${slug}/wishes`, {
        headers: { 'X-Forwarded-For': '198.51.100.191' },
        data: {
          guestName: null,
          anonymous: true,
          body: anonBody,
          template: 'snowfall',
        },
      });
      expect(w2Res.status()).toBe(201);

      // 3. Shift server clock past Unlock time
      await shiftServerClock(request, { targetIso: AFTER_UNLOCK_ISO });

      const ownerPage = ownerSession.page;
      await ownerPage.goto(`/cay/${slug}`);
      await expect(ownerPage.locator('canvas[role="img"]')).toBeVisible();

      // Owner sees unlocked pill & unread prompt
      await expect(ownerPage.getByTestId('tree-status-pill')).toHaveText('🎉 Cây đã mở');
      await expect(
        ownerPage.getByRole('heading', { level: 1, name: '2 lời chúc đang treo trên cây' }),
      ).toBeVisible();
      await expect(
        ownerPage.getByText('✨ 2 thư chưa đọc đang nhấp nháy. Chạm vào phong bì để đọc.'),
      ).toBeVisible();

      // Keyboard envelope controls list both as unread
      const kbdRegion = ownerPage.getByRole('region', { name: 'Các phong bì treo trên cây' });
      const slot0Btn = kbdRegion.locator('[data-envelope-slot="0"]');
      const slot1Btn = kbdRegion.locator('[data-envelope-slot="1"]');
      await expect(slot0Btn).toContainText('Minh Anh');
      await expect(slot0Btn).toContainText('Chưa đọc');
      await expect(slot1Btn).toContainText('Một người bí mật');
      await expect(slot1Btn).toContainText('Chưa đọc');

      // 4. Owner opens Wish #1 via keyboard Enter
      await slot0Btn.focus();
      await ownerPage.keyboard.press('Enter');

      const readerDialog = ownerPage.getByRole('dialog');
      await expect(readerDialog).toBeVisible({ timeout: 15_000 });
      await expect(readerDialog.getByText('Gửi Bảo Khang!')).toBeVisible();
      await expect(readerDialog.getByText('Từ: Minh Anh')).toBeVisible();
      await expect(readerDialog).toContainText(startSentinel);
      await expect(readerDialog).toContainText(endSentinel);

      // No reply or share buttons in WishReaderModal (spec §2.6, §8)
      await expect(readerDialog.getByRole('button', { name: /hồi đáp|trả lời/i })).toHaveCount(0);
      await expect(readerDialog.getByRole('button', { name: /chia sẻ|sao chép/i })).toHaveCount(0);

      // Round close button >= 44px touch target
      const closeBtn = readerDialog.getByRole('button', { name: 'Đóng lời chúc' });
      await expect(closeBtn).toBeVisible();
      const closeBox = await closeBtn.boundingBox();
      expect(closeBox).not.toBeNull();
      expect(closeBox!.width).toBeGreaterThanOrEqual(44);
      expect(closeBox!.height).toBeGreaterThanOrEqual(44);

      // Long wish body overflows and scrolls cleanly inside stationery card
      const scrollContainer = readerDialog.locator('.scroll-contain');
      const scrollMetrics = await scrollContainer.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
        return {
          scrollHeight: el.scrollHeight,
          clientHeight: el.clientHeight,
          scrollTop: el.scrollTop,
        };
      });
      expect(scrollMetrics.scrollHeight).toBeGreaterThan(scrollMetrics.clientHeight);
      expect(scrollMetrics.scrollTop).toBeGreaterThan(0);

      // Close modal -> returns to tree and decrements unread count immediately
      await closeBtn.click();
      await expect(readerDialog).toHaveCount(0);
      await expect(
        ownerPage.getByText('✨ 1 thư chưa đọc đang nhấp nháy. Chạm vào phong bì để đọc.'),
      ).toBeVisible();
      await expect(slot0Btn).not.toContainText('Chưa đọc');
      await expect(slot1Btn).toContainText('Chưa đọc');

      // 5. Owner opens anonymous Wish #2 via keyboard Enter, then closes via Escape
      await slot1Btn.focus();
      await ownerPage.keyboard.press('Enter');

      await expect(readerDialog).toBeVisible({ timeout: 15_000 });
      await expect(readerDialog.getByText('Gửi Bảo Khang!')).toBeVisible();
      await expect(readerDialog.getByText('Từ: Một người bí mật')).toBeVisible();
      await expect(readerDialog).toContainText(anonBody);

      await ownerPage.keyboard.press('Escape');
      await expect(readerDialog).toHaveCount(0);
      await expect(ownerPage.getByText('Bạn đã đọc hết rồi 💛')).toBeVisible();
      await expect(slot1Btn).not.toContainText('Chưa đọc');

      // Save Owner cookies before closing Owner page so we can reuse the single worker browser cleanly
      const savedOwnerCookies = await ownerSession.context.cookies();
      await ownerSession.close();

      // 6. Guest session AFTER Unlock time: tapping envelope STILL shows sealed toast, never wish body
      guestSession = await createIsolatedSession({
        browser,
        baseURL: appOrigin,
        reducedMotion: 'reduce',
      });
      guestSession.page.on('pageerror', (err) => guestErrors.push(err));
      const guestPage = guestSession.page;
      await guestPage.goto(`/cay/${slug}`);
      await expect(guestPage.locator('canvas[role="img"]')).toBeVisible();
      await expect(guestPage.getByTestId('tree-status-pill')).toHaveCount(0);

      const guestKbd = guestPage.getByRole('region', { name: 'Các phong bì treo trên cây' });
      const guestSlot0 = guestKbd.locator('[data-envelope-slot="0"]');
      await expect(guestSlot0).toContainText('Minh Anh');
      await expect(guestSlot0).not.toContainText('Chưa đọc');
      await guestSlot0.focus();
      await guestPage.keyboard.press('Enter');

      await expect(guestPage.getByRole('status')).toHaveText('Lời chúc này đã được niêm phong 🔒');
      await expect(guestPage.getByRole('dialog')).toHaveCount(0);
      await expect(guestPage.getByText(startSentinel)).toHaveCount(0);
      await expect(guestPage.getByText(anonBody)).toHaveCount(0);

      // Guest can still send a new wish after unlockAt
      const lateWishRes = await guestSession.context.request.post(`/api/trees/${slug}/wishes`, {
        headers: { 'X-Forwarded-For': '198.51.100.191' },
        data: {
          guestName: 'Hoàng Nam',
          anonymous: false,
          body: 'Lời chúc gửi sau giờ mở vẫn hiện Chưa đọc! 🎅',
          template: 'forest-green',
        },
      });
      expect(lateWishRes.status()).toBe(201);
      await guestSession.close();
      guestSession = null;

      // Owner checks again -> sees the late wish as unread (1 unread)
      const ownerVerifySession = await createIsolatedSession({
        browser,
        baseURL: appOrigin,
        reducedMotion: 'reduce',
      });
      try {
        await ownerVerifySession.context.addCookies(savedOwnerCookies);
        await ownerVerifySession.page.goto(`/cay/${slug}`);
        await expect(
          ownerVerifySession.page.getByRole('heading', {
            level: 1,
            name: '3 lời chúc đang treo trên cây',
          }),
        ).toBeVisible();
        await expect(
          ownerVerifySession.page.getByText(
            '✨ 1 thư chưa đọc đang nhấp nháy. Chạm vào phong bì để đọc.',
          ),
        ).toBeVisible();
      } finally {
        await ownerVerifySession.close();
      }

      expect(ownerErrors).toEqual([]);
      expect(guestErrors).toEqual([]);
    } finally {
      await Promise.all([
        ownerSession.close().catch(() => {}),
        guestSession ? guestSession.close().catch(() => {}) : Promise.resolve(),
        resetServerClock(request),
      ]);
    }
  });

  test('Owner page transitions automatically from countdown to "🎉 Cây đã mở" without reloading when Unlock time arrives', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    try {
      await shiftServerClock(request, { targetIso: BEFORE_UNLOCK_ISO });

      // Create tree via `page.context().request` so `page` receives the HttpOnly owner cookie
      const createRes = await page.context().request.post('/api/trees', {
        headers: { 'X-Forwarded-For': '198.51.100.192' },
        data: {
          ownerName: 'Thảo Vy',
          greeting: 'Chờ khoảnh khắc mở thư nhé!',
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
      });
      expect(createRes.status()).toBe(201);
      const created = (await createRes.json()) as CreateTreeResponse;
      expect(created.tree.unlockAt).toBe('2026-12-24T17:00:00.000Z');

      const wishRes = await request.post(`/api/trees/${created.tree.slug}/wishes`, {
        headers: { 'X-Forwarded-For': '198.51.100.192' },
        data: {
          guestName: 'Lan',
          anonymous: false,
          body: 'Đếm ngược tới đúng 00:00 ngày Giáng sinh! 🎄',
          template: 'ivory-gold',
        },
      });
      expect(wishRes.status()).toBe(201);

      // Shift server clock to 6 seconds before unlockAt
      await shiftServerClock(request, { targetIso: '2026-12-24T16:59:54.000Z' });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(`/cay/${created.tree.slug}`);

      // Verify pre-unlock countdown pill appears first
      const statusPill = page.getByTestId('tree-status-pill');
      await expect(statusPill).toBeVisible();
      await expect(statusPill).toHaveText(/^⏳ Mở sau 0 ngày 00:00:0[1-6]$/);
      await expect(page.getByText('Chờ tới Giáng sinh nhé!')).toBeVisible();

      // Tag the current window document to prove no full-page reload happens
      await page.evaluate(() => {
        (window as unknown as { __noReloadToken?: string }).__noReloadToken = 'same-document';
      });

      // Without reloading, countdown reaches 0 -> silently refetches & switches to unlocked state
      await expect(statusPill).toHaveText('🎉 Cây đã mở', { timeout: 15_000 });
      await expect(
        page.getByText('✨ 1 thư chưa đọc đang nhấp nháy. Chạm vào phong bì để đọc.'),
      ).toBeVisible();

      const tokenAfterUnlock = await page.evaluate(
        () => (window as unknown as { __noReloadToken?: string }).__noReloadToken,
      );
      expect(tokenAfterUnlock).toBe('same-document');
      expect(pageErrors).toEqual([]);
    } finally {
      await resetServerClock(request);
    }
  });

  test('reading a wish in Owner Session 1 persists on the server so Owner Session 2 with the same owner cookie sees it as already read', async ({
    browser,
    baseURL,
    request,
  }) => {
    test.setTimeout(120_000);
    await request.get('/api/trees/warmup-slug-0000');

    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;
    const ownerSession1 = await createIsolatedSession({
      browser,
      baseURL: appOrigin,
      reducedMotion: 'reduce',
    });
    let ownerSession2: Awaited<ReturnType<typeof createIsolatedSession>> | null = null;

    const errors1: Error[] = [];
    const errors2: Error[] = [];
    ownerSession1.page.on('pageerror', (err) => errors1.push(err));

    try {
      await shiftServerClock(request, { targetIso: BEFORE_UNLOCK_ISO });

      const createRes = await ownerSession1.context.request.post('/api/trees', {
        headers: { 'X-Forwarded-For': '198.51.100.193' },
        data: {
          ownerName: 'Quốc Bảo',
          greeting: '',
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
      });
      expect(createRes.status()).toBe(201);
      const created = (await createRes.json()) as CreateTreeResponse;
      const slug = created.tree.slug;

      const w1 = await request.post(`/api/trees/${slug}/wishes`, {
        headers: { 'X-Forwarded-For': '198.51.100.193' },
        data: {
          guestName: 'Ngọc Mai',
          anonymous: false,
          body: 'Lời chúc số 1 cho Quốc Bảo!',
          template: 'kraft',
        },
      });
      expect(w1.status()).toBe(201);

      const w2 = await request.post(`/api/trees/${slug}/wishes`, {
        headers: { 'X-Forwarded-For': '198.51.100.193' },
        data: {
          guestName: 'Hoàng Nam',
          anonymous: false,
          body: 'Lời chúc số 2 cho Quốc Bảo!',
          template: 'parchment',
        },
      });
      expect(w2.status()).toBe(201);

      await shiftServerClock(request, { targetIso: AFTER_UNLOCK_ISO });

      // Session 1 reads wish at slot 0
      const page1 = ownerSession1.page;
      await page1.goto(`/cay/${slug}`);
      await expect(page1.locator('canvas[role="img"]')).toBeVisible();
      await expect(
        page1.getByText('✨ 2 thư chưa đọc đang nhấp nháy. Chạm vào phong bì để đọc.'),
      ).toBeVisible();

      const slot0Session1 = page1
        .getByRole('region', { name: 'Các phong bì treo trên cây' })
        .locator('[data-envelope-slot="0"]');
      await slot0Session1.focus();
      await page1.keyboard.press('Enter');

      const dialog1 = page1.getByRole('dialog');
      await expect(dialog1).toBeVisible({ timeout: 15_000 });
      await expect(dialog1).toContainText('Lời chúc số 1 cho Quốc Bảo!');
      await dialog1.getByRole('button', { name: 'Đóng lời chúc' }).click();
      await expect(dialog1).toHaveCount(0);
      await expect(
        page1.getByText('✨ 1 thư chưa đọc đang nhấp nháy. Chạm vào phong bì để đọc.'),
      ).toBeVisible();

      // Copy the HttpOnly owner cookie to a completely separate Owner browser context (Session 2)
      const ownerCookies = await ownerSession1.context.cookies();
      expect(ownerCookies.some((c) => c.name === 'ct_owners')).toBe(true);
      await ownerSession1.close();

      ownerSession2 = await createIsolatedSession({
        browser,
        baseURL: appOrigin,
        reducedMotion: 'reduce',
      });
      ownerSession2.page.on('pageerror', (err) => errors2.push(err));
      await ownerSession2.context.addCookies(ownerCookies);

      const page2 = ownerSession2.page;
      await page2.goto(`/cay/${slug}`);
      await expect(page2.locator('canvas[role="img"]')).toBeVisible();
      await expect(page2.getByTestId('tree-status-pill')).toHaveText('🎉 Cây đã mở');

      // Session 2 immediately sees slot 0 is already read and only 1 wish remains unread
      await expect(
        page2.getByText('✨ 1 thư chưa đọc đang nhấp nháy. Chạm vào phong bì để đọc.'),
      ).toBeVisible();
      const kbdRegion2 = page2.getByRole('region', { name: 'Các phong bì treo trên cây' });
      const slot0Session2 = kbdRegion2.locator('[data-envelope-slot="0"]');
      const slot1Session2 = kbdRegion2.locator('[data-envelope-slot="1"]');
      await expect(slot0Session2).not.toContainText('Chưa đọc');
      await expect(slot1Session2).toContainText('Chưa đọc');

      // Session 2 reads the remaining wish -> all read, persists across reload
      await slot1Session2.focus();
      await page2.keyboard.press('Enter');
      const dialog2 = page2.getByRole('dialog');
      await expect(dialog2).toBeVisible({ timeout: 15_000 });
      await expect(dialog2).toContainText('Lời chúc số 2 cho Quốc Bảo!');
      await dialog2.getByRole('button', { name: 'Đóng lời chúc' }).click();
      await expect(dialog2).toHaveCount(0);
      await expect(page2.getByText('Bạn đã đọc hết rồi 💛')).toBeVisible();

      await page2.reload();
      await expect(page2.getByText('Bạn đã đọc hết rồi 💛')).toBeVisible();

      expect(errors1).toEqual([]);
      expect(errors2).toEqual([]);
    } finally {
      await Promise.all([
        ownerSession1.close().catch(() => {}),
        ownerSession2 ? ownerSession2.close().catch(() => {}) : Promise.resolve(),
        resetServerClock(request),
      ]);
    }
  });
});
