import { chromium, devices, expect, test } from '@playwright/test';
import type { CreateTreeResponse } from '../../shared/treeValidation';
import { resetServerClock, shiftServerClock } from './helpers/clock';
import { DEFAULT_E2E_BASE_URL } from './helpers/sessions';

const BEFORE_UNLOCK_ISO = '2026-12-20T05:00:00.000Z';
const AFTER_UNLOCK_ISO = '2026-12-25T00:10:00.000Z';

const NO_WEBGL_LAUNCH_ARGS = [
  '--disable-webgl',
  '--disable-webgl2',
  '--disable-3d-apis',
] as const;

const LEGACY_FALLBACK_TEXT =
  /Cây Thông Thư Giáng Sinh|Những lá thư đang treo trên cây|Viết thư Giáng sinh/i;

test.describe('2D Fallback when WebGL is disabled or lost (Ticket 13)', () => {
  test('walks the full Tree Wishes flow with WebGL completely disabled (create Tree -> Guest sends wishes -> Owner reads after Unlock time)', async ({
    baseURL,
    request,
  }) => {
    test.setTimeout(120_000);
    await request.get('/api/trees/warmup-slug-0000');

    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;
    const noWebglBrowser = await chromium.launch({
      args: [...NO_WEBGL_LAUNCH_ARGS],
    });

    const ownerContext = await noWebglBrowser.newContext({
      ...devices['Desktop Chrome'],
      baseURL: appOrigin,
      extraHTTPHeaders: { 'X-Forwarded-For': '198.51.100.220' },
    });
    const guestContext = await noWebglBrowser.newContext({
      ...devices['Desktop Chrome'],
      baseURL: appOrigin,
      extraHTTPHeaders: { 'X-Forwarded-For': '198.51.100.221' },
    });

    const ownerPage = await ownerContext.newPage();
    const guestPage = await guestContext.newPage();

    const ownerErrors: Error[] = [];
    const guestErrors: Error[] = [];
    ownerPage.on('pageerror', (err) => ownerErrors.push(err));
    guestPage.on('pageerror', (err) => guestErrors.push(err));

    try {
      await shiftServerClock(request, { targetIso: BEFORE_UNLOCK_ISO });

      // 1. Owner opens Home (/) with WebGL disabled -> 2D fallback stage + Variant A welcome card
      await ownerPage.goto('/');

      const hasWebGL = await ownerPage.evaluate(() => {
        const c = document.createElement('canvas');
        return Boolean(
          c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'),
        );
      });
      expect(hasWebGL).toBe(false);

      await expect(ownerPage.getByTestId('no-webgl-fallback')).toBeVisible();
      await expect(ownerPage.getByTestId('no-webgl-fallback')).toHaveAttribute(
        'data-fallback-reason',
        'unsupported',
      );
      await expect(ownerPage.locator('canvas')).toHaveCount(0);
      await expect(ownerPage.getByText(LEGACY_FALLBACK_TEXT)).toHaveCount(0);

      // Owner creates a Tree via Variant A flow
      await expect(ownerPage.getByRole('heading', { level: 1, name: 'Merry Christmas' })).toBeVisible();
      await ownerPage.getByRole('button', { name: 'Tạo cây thông của bạn' }).click();

      const createDialog = ownerPage.getByRole('dialog');
      await expect(createDialog).toBeVisible();
      await createDialog.getByLabel('Tên của bạn').fill('Minh Khôi');
      await createDialog.getByLabel(/Lời nhắn cho mọi người/).fill('Gửi cho mình vài dòng ấm áp nhé!');
      await createDialog.getByLabel('Ngày mở thư').fill('2026-12-25');
      await createDialog.getByRole('button', { name: 'Tạo link' }).click();

      const readyDialog = ownerPage.getByRole('dialog');
      await expect(readyDialog.getByText('Cây đã sẵn sàng')).toBeVisible();
      await expect(readyDialog.getByRole('heading', { name: 'Cây thông của Minh Khôi' })).toBeVisible();
      await readyDialog.getByRole('button', { name: 'Xem cây của tôi' }).click();

      // Owner arrives at /cay/<slug> before unlock
      await expect(ownerPage).toHaveURL(/\/cay\/[^/]+$/);
      const treePath = new URL(ownerPage.url()).pathname;

      await expect(ownerPage.locator('canvas')).toHaveCount(0);
      await expect(ownerPage.getByTestId('no-webgl-fallback')).toBeVisible();
      await expect(ownerPage.getByTestId('tree-status-pill')).toHaveText(/^⏳ Mở sau /);
      await expect(
        ownerPage.getByRole('heading', { level: 1, name: 'Chưa có lời chúc nào' }),
      ).toBeVisible();
      await expect(ownerPage.getByText('Chờ tới Giáng sinh nhé!')).toBeVisible();

      // 2. Guest opens Invite link with WebGL disabled -> hangs 1 named wish + 1 anonymous wish
      await guestPage.goto(treePath);
      await expect(guestPage.locator('canvas')).toHaveCount(0);
      await expect(guestPage.getByTestId('no-webgl-fallback')).toBeVisible();
      await expect(guestPage.getByText('Cây thông của Minh Khôi')).toBeVisible();
      await expect(guestPage.getByText('“Gửi cho mình vài dòng ấm áp nhé!”')).toBeVisible();
      await expect(guestPage.getByText('0 lời chúc · còn 14 chỗ')).toBeVisible();

      const namedWishBody = 'Chúc Minh Khôi Giáng sinh 2D vẫn lung linh và ấm áp hết nấc! 🎄';
      await guestPage.getByRole('button', { name: 'Viết thư cho Minh Khôi' }).click();
      const composer1 = guestPage.getByRole('dialog');
      await composer1.getByRole('button', { name: /Nhung Đỏ/ }).click();
      await composer1.getByLabel('Tên của bạn').fill('Lan Phương');
      await composer1.getByLabel(/Lời chúc Giáng sinh/).fill(namedWishBody);
      await composer1.getByRole('button', { name: 'Niêm phong & treo lên cây' }).click();

      // Completes immediately without 3D animation hang -> landed card + 2D flat envelope list
      await expect(composer1).toHaveCount(0);
      await expect(
        guestPage.getByRole('heading', {
          level: 1,
          name: 'Đã treo lời chúc lên cây của Minh Khôi 🎉',
        }),
      ).toBeVisible();

      const guestList = guestPage.getByTestId('no-webgl-envelope-list');
      await expect(guestList).toBeVisible();
      const guestSlot0 = guestList.locator('[data-envelope-slot="0"]');
      await expect(guestSlot0).toContainText('Lan Phương');
      await expect(guestSlot0).toContainText('Nhung Đỏ');
      await expect(guestSlot0).not.toContainText('Chưa đọc');

      // Verify Variant A touch target (>= 44px) and readable font sizes (>= 16px)
      const slot0Box = await guestSlot0.boundingBox();
      expect(slot0Box).not.toBeNull();
      expect(slot0Box!.height).toBeGreaterThanOrEqual(44);
      const minFontPx = await guestSlot0.evaluate((el) => {
        const spans = Array.from(el.querySelectorAll('span')).filter(
          (s) => s.textContent && s.textContent.trim().length > 0 && s.children.length === 0,
        );
        return Math.min(...spans.map((s) => Number.parseFloat(getComputedStyle(s).fontSize)));
      });
      expect(minFontPx).toBeGreaterThanOrEqual(16);

      // Guest sends Wish #2 anonymously
      const anonWishBody = 'Một lời chúc bí mật từ bạn thân gửi Minh Khôi mùa Noel! 🎁';
      await guestPage.getByRole('button', { name: 'Viết thêm' }).click();
      const composer2 = guestPage.getByRole('dialog');
      await composer2.getByRole('button', { name: /Họa Tiết Tuyết/ }).click();
      await composer2
        .getByRole('checkbox', { name: 'Gửi ẩn danh (cả Minh Khôi cũng không biết là ai)' })
        .check();
      await composer2.getByLabel(/Lời chúc Giáng sinh/).fill(anonWishBody);
      await composer2.getByRole('button', { name: 'Niêm phong & treo lên cây' }).click();

      await expect(composer2).toHaveCount(0);
      const guestSlot1 = guestList.locator('[data-envelope-slot="1"]');
      await expect(guestSlot1).toContainText('Một người bí mật');
      await expect(guestSlot1).toContainText('Họa Tiết Tuyết');
      await expect(guestSlot1).not.toContainText('Chưa đọc');

      // Guest taps envelope in 2D flat list -> sees sealed message, never wish body
      await guestSlot0.click();
      await expect(guestPage.getByRole('status')).toHaveText('Lời chúc này đã được niêm phong 🔒');
      await expect(guestPage.getByRole('dialog')).toHaveCount(0);
      await expect(guestPage.getByText(namedWishBody)).toHaveCount(0);
      await expect(guestPage.getByText(anonWishBody)).toHaveCount(0);

      // 3. Owner reloads before Unlock time -> sees both envelopes in 2D flat list, tapping shows waiting phrase
      await ownerPage.reload();
      await expect(ownerPage.locator('canvas')).toHaveCount(0);
      await expect(
        ownerPage.getByRole('heading', { level: 1, name: '2 lời chúc đang treo trên cây' }),
      ).toBeVisible();

      const ownerListPre = ownerPage.getByTestId('no-webgl-envelope-list');
      const ownerPreSlot0 = ownerListPre.locator('[data-envelope-slot="0"]');
      const ownerPreSlot1 = ownerListPre.locator('[data-envelope-slot="1"]');
      await expect(ownerPreSlot0).toContainText('Lan Phương');
      await expect(ownerPreSlot0).toContainText('Nhung Đỏ');
      await expect(ownerPreSlot0).not.toContainText('Chưa đọc');
      await expect(ownerPreSlot1).toContainText('Một người bí mật');
      await expect(ownerPreSlot1).toContainText('Họa Tiết Tuyết');
      await expect(ownerPreSlot1).not.toContainText('Chưa đọc');

      await ownerPreSlot0.click();
      await expect(ownerPage.getByRole('status')).toHaveText('Chờ tới Giáng sinh nhé!');
      await expect(ownerPage.getByRole('dialog')).toHaveCount(0);
      await expect(ownerPage.getByText(namedWishBody)).toHaveCount(0);

      // 4. Shift server clock past Unlock time -> Owner reloads, sees unread badges, opens & reads both wishes
      await shiftServerClock(request, { targetIso: AFTER_UNLOCK_ISO });

      await ownerPage.reload();
      await expect(ownerPage.locator('canvas')).toHaveCount(0);
      await expect(ownerPage.getByTestId('tree-status-pill')).toHaveText('🎉 Cây đã mở');
      await expect(
        ownerPage.getByText('✨ 2 thư chưa đọc đang nhấp nháy. Chạm vào phong bì để đọc.'),
      ).toBeVisible();

      const ownerListPost = ownerPage.getByTestId('no-webgl-envelope-list');
      const ownerPostSlot0 = ownerListPost.locator('[data-envelope-slot="0"]');
      const ownerPostSlot1 = ownerListPost.locator('[data-envelope-slot="1"]');
      await expect(ownerPostSlot0).toHaveAttribute('data-unread', 'true');
      await expect(ownerPostSlot0).toContainText('Chưa đọc');
      await expect(ownerPostSlot1).toHaveAttribute('data-unread', 'true');
      await expect(ownerPostSlot1).toContainText('Chưa đọc');

      // Open Wish #1 (named)
      await ownerPostSlot0.click();
      const readerDialog = ownerPage.getByRole('dialog');
      await expect(readerDialog).toBeVisible();
      await expect(readerDialog.getByText('Gửi Minh Khôi!')).toBeVisible();
      await expect(readerDialog.getByText('Từ: Lan Phương')).toBeVisible();
      await expect(readerDialog).toContainText(namedWishBody);

      await readerDialog.getByRole('button', { name: 'Đóng lời chúc' }).click();
      await expect(readerDialog).toHaveCount(0);
      await expect(ownerPostSlot0).toHaveAttribute('data-unread', 'false');
      await expect(ownerPostSlot0).not.toContainText('Chưa đọc');
      await expect(ownerPostSlot1).toHaveAttribute('data-unread', 'true');
      await expect(ownerPostSlot1).toContainText('Chưa đọc');
      await expect(
        ownerPage.getByText('✨ 1 thư chưa đọc đang nhấp nháy. Chạm vào phong bì để đọc.'),
      ).toBeVisible();

      // Open Wish #2 (anonymous)
      await ownerPostSlot1.click();
      await expect(readerDialog).toBeVisible();
      await expect(readerDialog.getByText('Từ: Một người bí mật')).toBeVisible();
      await expect(readerDialog).toContainText(anonWishBody);

      await readerDialog.getByRole('button', { name: 'Đóng lời chúc' }).click();
      await expect(readerDialog).toHaveCount(0);
      await expect(ownerPostSlot1).toHaveAttribute('data-unread', 'false');
      await expect(ownerPostSlot1).not.toContainText('Chưa đọc');
      await expect(ownerPage.getByText('Bạn đã đọc hết rồi 💛')).toBeVisible();

      // 5. Guest after Unlock time STILL sees sealed toast in 2D list and never wish content
      await guestPage.reload();
      const guestPostSlot0 = guestPage
        .getByTestId('no-webgl-envelope-list')
        .locator('[data-envelope-slot="0"]');
      await expect(guestPostSlot0).not.toContainText('Chưa đọc');
      await guestPostSlot0.click();
      await expect(guestPage.getByRole('status')).toHaveText('Lời chúc này đã được niêm phong 🔒');
      await expect(guestPage.getByRole('dialog')).toHaveCount(0);
      await expect(guestPage.getByText(namedWishBody)).toHaveCount(0);

      expect(ownerErrors).toEqual([]);
      expect(guestErrors).toEqual([]);
    } finally {
      await Promise.all([
        ownerContext.close().catch(() => {}),
        guestContext.close().catch(() => {}),
        noWebglBrowser.close().catch(() => {}),
        resetServerClock(request),
      ]);
    }
  });

  test('switches seamlessly to the 2D flat envelope list on mid-session WebGL context loss while preserving in-progress modal draft text', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await request.get('/api/trees/warmup-slug-0000');

    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    try {
      await shiftServerClock(request, { targetIso: BEFORE_UNLOCK_ISO });

      // Create Tree + 1 existing wish via API fixture so `page` visits as Guest
      const createRes = await request.post('/api/trees', {
        headers: { 'X-Forwarded-For': '198.51.100.222' },
        data: {
          ownerName: 'Gia Hân',
          greeting: 'Viết lời chúc cho mình nhé!',
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
      });
      expect(createRes.status()).toBe(201);
      const created = (await createRes.json()) as CreateTreeResponse;
      const slug = created.tree.slug;

      const seedWishRes = await request.post(`/api/trees/${slug}/wishes`, {
        headers: { 'X-Forwarded-For': '198.51.100.222' },
        data: {
          guestName: 'Thanh Thảo',
          anonymous: false,
          body: 'Chúc Gia Hân mùa Giáng sinh thật nhiều niềm vui!',
          template: 'ivory-gold',
        },
      });
      expect(seedWishRes.status()).toBe(201);

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(`/cay/${slug}`);

      // Verify 3D canvas starts active and aria-label does not reference legacy "danh sách thư"
      const canvas = page.locator('canvas[role="img"]');
      await expect(canvas).toBeVisible();
      const canvasLabel = await canvas.getAttribute('aria-label');
      expect(canvasLabel).toContain('Tab');
      expect(canvasLabel).not.toContain('danh sách thư');
      await expect(page.getByTestId('no-webgl-fallback')).toHaveCount(0);

      // Guest opens WishComposerModal, picks template, and types a draft
      await page.getByRole('button', { name: 'Viết thư cho Gia Hân' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: /Kraft Vintage/ }).click();

      const draftName = 'Hoàng Nam';
      const draftBody =
        'Dù cảnh 3D bị mất kết nối WebGL giữa chừng thì từng chữ trong lời chúc này vẫn còn nguyên vẹn! 🎄✨';
      await dialog.getByLabel('Tên của bạn').fill(draftName);
      await dialog.getByLabel(/Lời chúc Giáng sinh/).fill(draftBody);

      // Simulate mid-session WebGL context loss directly on the mounted <canvas>
      await canvas.evaluate((el) => {
        el.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
      });

      // Stage swaps cleanly from 3D <canvas> to 2D fallback flat list behind the open modal
      await expect(page.locator('canvas')).toHaveCount(0);
      const fallbackStage = page.getByTestId('no-webgl-fallback');
      await expect(fallbackStage).toBeVisible();
      await expect(fallbackStage).toHaveAttribute('data-fallback-reason', 'context-lost');
      await expect(page.getByText(LEGACY_FALLBACK_TEXT)).toHaveCount(0);

      const fallbackList = page.getByTestId('no-webgl-envelope-list');
      await expect(fallbackList.locator('[data-envelope-slot="0"]')).toContainText('Thanh Thảo');
      await expect(fallbackList.locator('[data-envelope-slot="0"]')).toContainText(
        'Trắng Viền Vàng',
      );

      // Open modal and 100% of the typed draft text remain preserved verbatim
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('heading', { name: 'Viết cho Gia Hân' })).toBeVisible();
      await expect(dialog.getByLabel('Tên của bạn')).toHaveValue(draftName);
      await expect(dialog.getByLabel(/Lời chúc Giáng sinh/)).toHaveValue(draftBody);

      // Submitting the preserved draft succeeds cleanly in 2D mode
      await dialog.getByRole('button', { name: 'Niêm phong & treo lên cây' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: 'Đã treo lời chúc lên cây của Gia Hân 🎉',
        }),
      ).toBeVisible();

      const newSlot1 = fallbackList.locator('[data-envelope-slot="1"]');
      await expect(newSlot1).toContainText(draftName);
      await expect(newSlot1).toContainText('Kraft Vintage');
      await newSlot1.click();
      await expect(page.getByRole('status')).toHaveText('Lời chúc này đã được niêm phong 🔒');

      expect(pageErrors).toEqual([]);
    } finally {
      await resetServerClock(request);
    }
  });
});
