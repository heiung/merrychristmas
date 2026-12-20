import { expect, test } from '@playwright/test';
import { getDefaultUnlockDate } from '../../shared/treeDates';
import type { CreateTreeResponse } from '../../shared/treeValidation';
import { createIsolatedSession, DEFAULT_E2E_BASE_URL } from './helpers/sessions';

test.describe('Guest sends Wishes onto a Tree (Ticket 07)', () => {
  test('Guest sends 1 named wish and 1 anonymous wish; Owner reloads and sees both at slots 0 & 1; keyboard activation shows role-specific messages', async ({
    baseURL,
    request,
  }) => {
    // Two isolated SwiftShader Chromium sessions + 3D envelope shader compilation + reload
    test.setTimeout(120_000);

    // Warm up the local PGlite database & migrations before launching browser flows
    await request.get('/api/trees/warmup-slug-0000');

    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;
    const ownerSession = await createIsolatedSession({
      baseURL: appOrigin,
      reducedMotion: 'reduce',
    });
    let guestSession: Awaited<ReturnType<typeof createIsolatedSession>> | null = null;

    const ownerErrors: Error[] = [];
    const guestErrors: Error[] = [];
    ownerSession.page.on('pageerror', (err) => ownerErrors.push(err));

    try {
      // 1. Session A (Owner) creates a Tree in its own cookie jar and opens /cay/<slug>
      const ownerCreateRes = await ownerSession.context.request.post('/api/trees', {
        data: {
          ownerName: 'Bảo Khang',
          greeting: 'Gửi cho mình thật nhiều lời chúc ấm áp nhé!',
          unlockDate: getDefaultUnlockDate(new Date(), 'Asia/Ho_Chi_Minh'),
          timeZone: 'Asia/Ho_Chi_Minh',
        },
      });
      expect(ownerCreateRes.status()).toBe(201);
      const createdTree = (await ownerCreateRes.json()) as CreateTreeResponse;
      const slug = createdTree.tree.slug;
      expect(slug).toBeTruthy();

      const ownerPage = ownerSession.page;
      await ownerPage.goto(`/cay/${slug}`);
      await expect(ownerPage.locator('canvas[role="img"]')).toBeVisible();
      await expect(
        ownerPage.getByRole('heading', { level: 1, name: 'Chưa có lời chúc nào' }),
      ).toBeVisible();

      // Park Owner tab in background while Guest uses WebGL so two SwiftShader loops don't fight for CPU
      const ownerPauseTab = await ownerSession.context.newPage();

      // 2. Session B (Guest) opens the Invite link in an isolated browser & cookie jar
      guestSession = await createIsolatedSession({
        baseURL: appOrigin,
        reducedMotion: 'reduce',
      });
      guestSession.page.on('pageerror', (err) => guestErrors.push(err));
      const guestPage = guestSession.page;
      await guestPage.goto(`/cay/${slug}`);
      await expect(guestPage.locator('canvas[role="img"]')).toBeVisible();
      await expect(guestPage.getByText('0 lời chúc · còn 14 chỗ')).toBeVisible();

      // Open 2-step Wish composer
      await guestPage.getByRole('button', { name: 'Viết thư cho Bảo Khang' }).click();
      const composerDialog = guestPage.getByRole('dialog');
      await expect(
        composerDialog.getByRole('heading', { name: 'Bước 1 · Chọn mẫu thư' }),
      ).toBeVisible();

      // Step 1 -> select "Nhung Đỏ"
      await composerDialog.getByRole('button', { name: /Nhung Đỏ/ }).click();
      await expect(
        composerDialog.getByRole('heading', { name: 'Viết cho Bảo Khang' }),
      ).toBeVisible();
      await expect(composerDialog.getByRole('button', { name: '← Đổi mẫu' })).toBeVisible();

      // Desktop live preview shows recipient greeting and placeholder sender before typing
      await expect(composerDialog.getByText('Gửi Bảo Khang!')).toBeVisible();
      await expect(composerDialog.getByText('Từ: …')).toBeVisible();

      // Client validation preserves input and shows exact spec messages
      await composerDialog.getByRole('button', { name: 'Niêm phong & treo lên cây' }).click();
      await expect(composerDialog.getByRole('alert')).toHaveText(
        'Nhập tên hoặc chọn ẩn danh nhé.',
      );

      await composerDialog.getByLabel('Tên của bạn').fill('Minh Anh');
      await composerDialog.getByRole('button', { name: 'Niêm phong & treo lên cây' }).click();
      await expect(composerDialog.getByRole('alert')).toHaveText(
        'Viết đôi dòng lời chúc trước đã.',
      );
      await expect(composerDialog.getByLabel('Tên của bạn')).toHaveValue('Minh Anh');

      // Submit Wish #1 (named)
      const wishBody1 = 'Chúc Bảo Khang một mùa Giáng sinh thật ấm áp và an lành! 🎄';
      await composerDialog.getByLabel(/Lời chúc Giáng sinh/).fill(wishBody1);
      await expect(composerDialog.getByText('Từ: Minh Anh')).toBeVisible();
      await composerDialog.getByRole('button', { name: 'Niêm phong & treo lên cây' }).click();

      // Modal closes, envelope flies and lands -> success card appears
      await expect(composerDialog).toHaveCount(0);
      await expect(
        guestPage.getByRole('heading', {
          level: 1,
          name: 'Đã treo lời chúc lên cây của Bảo Khang 🎉',
        }),
      ).toBeVisible({ timeout: 15_000 });
      await expect(guestPage.getByText(/Bảo Khang sẽ mở vào ngày \d{2}\/\d{2}\/\d{4}\./)).toBeVisible();
      await expect(guestPage.getByRole('button', { name: 'Viết thêm' })).toBeVisible();
      await expect(guestPage.getByRole('button', { name: 'Tạo cây của bạn' })).toBeVisible();

      // 3. Guest clicks "Viết thêm" and sends Wish #2 (anonymous)
      await guestPage.getByRole('button', { name: 'Viết thêm' }).click();
      const composer2 = guestPage.getByRole('dialog');
      await expect(
        composer2.getByRole('heading', { name: 'Bước 1 · Chọn mẫu thư' }),
      ).toBeVisible();
      await composer2.getByRole('button', { name: /Họa Tiết Tuyết/ }).click();

      // Check anonymous checkbox -> disables name field & preview shows "Từ: Một người bí mật"
      const anonCheckbox = composer2.getByRole('checkbox', {
        name: 'Gửi ẩn danh (cả Bảo Khang cũng không biết là ai)',
      });
      await anonCheckbox.check();
      await expect(composer2.getByLabel('Tên của bạn')).toBeDisabled();
      await expect(composer2.getByText('Từ: Một người bí mật')).toBeVisible();

      const wishBody2 = 'Một lời chúc bí mật gửi tới Bảo Khang mùa Giáng sinh!';
      await composer2.getByLabel(/Lời chúc Giáng sinh/).fill(wishBody2);
      await composer2.getByRole('button', { name: 'Niêm phong & treo lên cây' }).click();

      await expect(composer2).toHaveCount(0);
      await expect(
        guestPage.getByRole('heading', {
          level: 1,
          name: 'Đã treo lời chúc lên cây của Bảo Khang 🎉',
        }),
      ).toBeVisible({ timeout: 15_000 });

      // Guest keyboard envelope controls show slot 0 (Minh Anh) and slot 1 (Một người bí mật)
      const guestKbdRegion = guestPage.getByRole('region', { name: 'Các phong bì treo trên cây' });
      const guestSlot0 = guestKbdRegion.locator('[data-envelope-slot="0"]');
      const guestSlot1 = guestKbdRegion.locator('[data-envelope-slot="1"]');
      await expect(guestSlot0).toContainText('Minh Anh');
      await expect(guestSlot1).toContainText('Một người bí mật');

      // Guest activates envelope via keyboard -> sealed toast, never wish body
      await guestSlot0.focus();
      await guestPage.keyboard.press('Enter');
      await expect(guestPage.getByRole('status')).toHaveText('Lời chúc này đã được niêm phong 🔒');
      await expect(guestPage.getByText(wishBody1)).toHaveCount(0);
      await expect(guestPage.getByText(wishBody2)).toHaveCount(0);

      // Guest clicks "Tạo cây của bạn" -> returns to home, then close Guest session before Owner reloads
      await guestPage.getByRole('button', { name: 'Tạo cây của bạn' }).click();
      await expect(guestPage).toHaveURL(/\/$/);
      await expect(guestPage.getByRole('heading', { level: 1, name: 'Merry Christmas' })).toBeVisible();
      await guestSession.close();
      guestSession = null;

      // 4. Session A (Owner) returns to /cay/<slug>, reloads, and sees both envelopes at exact slots 0 & 1
      await ownerPauseTab.close();
      await ownerPage.bringToFront();
      await ownerPage.reload();
      await expect(ownerPage.locator('canvas[role="img"]')).toBeVisible();
      await expect(
        ownerPage.getByRole('heading', { level: 1, name: '2 lời chúc đang treo trên cây' }),
      ).toBeVisible();

      const ownerKbdRegion = ownerPage.getByRole('region', { name: 'Các phong bì treo trên cây' });
      const ownerSlot0 = ownerKbdRegion.locator('[data-envelope-slot="0"]');
      const ownerSlot1 = ownerKbdRegion.locator('[data-envelope-slot="1"]');
      await expect(ownerSlot0).toContainText('Minh Anh');
      await expect(ownerSlot1).toContainText('Một người bí mật');

      // Owner activates envelope via keyboard before unlock -> sees waiting phrase, never wish body
      await ownerSlot1.focus();
      await ownerPage.keyboard.press('Enter');
      await expect(ownerPage.getByRole('status')).toHaveText('Chờ tới Giáng sinh nhé!');
      await expect(ownerPage.getByText(wishBody1)).toHaveCount(0);
      await expect(ownerPage.getByText(wishBody2)).toHaveCount(0);

      expect(ownerErrors).toEqual([]);
      expect(guestErrors).toEqual([]);
    } finally {
      await Promise.all([
        ownerSession.close(),
        guestSession ? guestSession.close() : Promise.resolve(),
      ]);
    }
  });

  test('shows error, preserves typed wish text, and writes zero wishes to localStorage when server returns 500', async ({
    page,
    request,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    // Create a tree using the separate fixture API context so `page` visits as Guest
    const createRes = await request.post('/api/trees', {
      data: {
        ownerName: 'Minh Thư',
        greeting: 'Chúc Giáng sinh vui vẻ!',
        unlockDate: getDefaultUnlockDate(new Date(), 'Asia/Ho_Chi_Minh'),
        timeZone: 'Asia/Ho_Chi_Minh',
      },
    });
    expect(createRes.status()).toBe(201);
    const created = (await createRes.json()) as CreateTreeResponse;

    await page.emulateMedia({ reducedMotion: 'reduce' });

    // Simulate a server 500 error when submitting a wish
    await page.route(`**/api/trees/${created.tree.slug}/wishes`, async (route) => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          error: 'Máy chủ đang gặp sự cố tạm thời. Vui lòng thử lại nhé.',
        }),
      });
    });

    await page.goto(`/cay/${created.tree.slug}`);
    await page.evaluate(() => window.localStorage.clear());
    await expect(page.locator('canvas[role="img"]')).toBeVisible();

    await page.getByRole('button', { name: 'Viết thư cho Minh Thư' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /Kraft Vintage/ }).click();

    const typedName = 'Hoàng Nam';
    const typedBody = 'Lời chúc tâm huyết này phải còn nguyên vẹn kể cả khi máy chủ lỗi 500! 🎄';
    await dialog.getByLabel('Tên của bạn').fill(typedName);
    await dialog.getByLabel(/Lời chúc Giáng sinh/).fill(typedBody);
    await dialog.getByRole('button', { name: 'Niêm phong & treo lên cây' }).click();

    // Error alert visible, modal stays open, and typed text is preserved verbatim
    await expect(dialog.getByRole('alert')).toHaveText(
      'Máy chủ đang gặp sự cố tạm thời. Vui lòng thử lại nhé.',
    );
    await expect(dialog.getByLabel('Tên của bạn')).toHaveValue(typedName);
    await expect(dialog.getByLabel(/Lời chúc Giáng sinh/)).toHaveValue(typedBody);

    // Zero wishes saved to localStorage
    const storageSnapshot = await page.evaluate(() => {
      const entries: Array<[string, string]> = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key !== null) {
          entries.push([key, window.localStorage.getItem(key) ?? '']);
        }
      }
      return entries;
    });
    expect(storageSnapshot).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
