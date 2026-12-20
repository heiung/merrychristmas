import { expect, test } from '@playwright/test';
import { getDefaultUnlockDate } from '../../shared/treeDates';
import { TREE_LIMITS, type CreateTreeResponse } from '../../shared/treeValidation';
import { createIsolatedSession, DEFAULT_E2E_BASE_URL } from './helpers/sessions';

async function seedTree(
  appOrigin: string,
  ownerName: string,
  forwardedIp: string,
): Promise<CreateTreeResponse['tree']> {
  const res = await fetch(`${appOrigin}/api/trees`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': forwardedIp,
    },
    body: JSON.stringify({
      ownerName,
      greeting: 'Viết cho mình đôi dòng lời chúc ấm áp nhé!',
      unlockDate: getDefaultUnlockDate(new Date(), 'Asia/Ho_Chi_Minh'),
      timeZone: 'Asia/Ho_Chi_Minh',
    }),
  });
  expect(res.status).toBe(201);
  const data = (await res.json()) as CreateTreeResponse;
  return data.tree;
}

/**
 * Seeds `count` wishes via raw HTTP requests without a shared cookie jar so each
 * request receives its own server-minted `ct_device` cookie and stays isolated
 * from browser session cookies and the 127.0.0.1 rate-limit bucket.
 */
async function seedWishes(
  appOrigin: string,
  slug: string,
  count: number,
  forwardedIp: string,
): Promise<void> {
  const templates = [
    'kraft',
    'ivory-gold',
    'snowfall',
    'velvet-red',
    'forest-green',
    'parchment',
  ] as const;

  for (let i = 0; i < count; i += 1) {
    const res = await fetch(`${appOrigin}/api/trees/${encodeURIComponent(slug)}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': forwardedIp,
      },
      body: JSON.stringify({
        guestName: `Bạn số ${i + 1}`,
        anonymous: false,
        body: `Lời chúc hạt giống số ${i + 1} gửi tới cây thông!`,
        template: templates[i % templates.length],
      }),
    });
    expect(res.status).toBe(201);
  }
}

test.describe('Full Tree & 2-Wish Per-Device Limits (Ticket 08)', () => {
  test('Full Tree (14 wishes): Guest sees "Cây đã đầy" and NO write button', async ({
    browser,
    baseURL,
    request,
  }) => {
    await request.get('/api/trees/warmup-slug-0000');

    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;
    const tree = await seedTree(appOrigin, 'Ngọc Hà', '198.51.100.80');
    await seedWishes(appOrigin, tree.slug, TREE_LIMITS.capacity, '198.51.100.81');

    const guestSession = await createIsolatedSession({
      browser,
      baseURL: appOrigin,
      reducedMotion: 'reduce',
    });
    const pageErrors: Error[] = [];
    guestSession.page.on('pageerror', (err) => pageErrors.push(err));

    try {
      const page = guestSession.page;
      await page.goto(`/cay/${tree.slug}`);
      await expect(page.locator('canvas[role="img"]')).toBeVisible();

      await expect(page.getByText('Cây đã đầy')).toBeVisible();
      await expect(page.getByRole('button', { name: /Viết thư cho/ })).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: 'Bạn đã gửi đủ 2 lời chúc' }),
      ).toHaveCount(0);

      const kbdRegion = page.getByRole('region', { name: 'Các phong bì treo trên cây' });
      await expect(kbdRegion.locator('[data-envelope-slot]')).toHaveCount(14);
      expect(pageErrors).toEqual([]);
    } finally {
      await guestSession.close();
    }
  });

  test('One Guest session hits the 2-wish limit (disabled CTA & hidden "Viết thêm"); a fresh session still succeeds and 409 device_limit preserves typed text', async ({
    browser,
    baseURL,
    request,
  }) => {
    test.setTimeout(120_000);
    await request.get('/api/trees/warmup-slug-0000');

    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;
    const tree = await seedTree(appOrigin, 'Gia Huy', '198.51.100.80');

    // Session A: submit 2 wishes via UI
    const guestA = await createIsolatedSession({
      browser,
      baseURL: appOrigin,
      reducedMotion: 'reduce',
    });
    const errorsA: Error[] = [];
    guestA.page.on('pageerror', (err) => errorsA.push(err));

    try {
      const pageA = guestA.page;
      await pageA.goto(`/cay/${tree.slug}`);
      await expect(pageA.locator('canvas[role="img"]')).toBeVisible();
      await expect(pageA.getByText('0 lời chúc · còn 14 chỗ')).toBeVisible();

      // Wish #1 via UI
      await pageA.getByRole('button', { name: 'Viết thư cho Gia Huy' }).click();
      const dialog1 = pageA.getByRole('dialog');
      await dialog1.getByRole('button', { name: /Nhung Đỏ/ }).click();
      await dialog1.getByLabel('Tên của bạn').fill('Thanh Thảo');
      await dialog1.getByLabel(/Lời chúc Giáng sinh/).fill('Chúc Gia Huy Giáng sinh thật vui!');
      await dialog1.getByRole('button', { name: 'Niêm phong & treo lên cây' }).click();

      await expect(dialog1).toHaveCount(0);
      await expect(
        pageA.getByRole('heading', {
          level: 1,
          name: 'Đã treo lời chúc lên cây của Gia Huy 🎉',
        }),
      ).toBeVisible({ timeout: 15_000 });
      // After 1st wish, "Viết thêm" is visible
      await expect(pageA.getByRole('button', { name: 'Viết thêm' })).toBeVisible();

      // Wish #2 via UI
      await pageA.getByRole('button', { name: 'Viết thêm' }).click();
      const dialog2 = pageA.getByRole('dialog');
      await dialog2.getByRole('button', { name: /Họa Tiết Tuyết/ }).click();
      await dialog2.getByLabel('Tên của bạn').fill('Thanh Thảo');
      await dialog2.getByLabel(/Lời chúc Giáng sinh/).fill('Chúc thêm lần 2 thật nhiều sức khỏe!');
      await dialog2.getByRole('button', { name: 'Niêm phong & treo lên cây' }).click();

      await expect(dialog2).toHaveCount(0);
      await expect(
        pageA.getByRole('heading', {
          level: 1,
          name: 'Đã treo lời chúc lên cây của Gia Huy 🎉',
        }),
      ).toBeVisible({ timeout: 15_000 });
      // After 2nd wish, "Viết thêm" is hidden while "Tạo cây của bạn" stays visible
      await expect(pageA.getByRole('button', { name: 'Viết thêm' })).toHaveCount(0);
      await expect(pageA.getByRole('button', { name: 'Tạo cây của bạn' })).toBeVisible();

      // Reloading shows disabled button with exact copy "Bạn đã gửi đủ 2 lời chúc"
      await pageA.reload();
      await expect(pageA.locator('canvas[role="img"]')).toBeVisible();
      await expect(pageA.getByText('2 lời chúc · còn 12 chỗ')).toBeVisible();
      const exhaustedBtn = pageA.getByRole('button', { name: 'Bạn đã gửi đủ 2 lời chúc' });
      await expect(exhaustedBtn).toBeVisible();
      await expect(exhaustedBtn).toBeDisabled();
      expect(errorsA).toEqual([]);
    } finally {
      await guestA.close();
    }

    // Session B (fresh isolated cookie jar): CAN still submit a wish, and hitting 409 device_limit
    // from a stale open modal preserves typed text and refreshes to the disabled CTA on close
    const guestB = await createIsolatedSession({
      browser,
      baseURL: appOrigin,
      reducedMotion: 'reduce',
    });
    const errorsB: Error[] = [];
    guestB.page.on('pageerror', (err) => errorsB.push(err));

    try {
      const pageB = guestB.page;
      await pageB.goto(`/cay/${tree.slug}`);
      await expect(pageB.locator('canvas[role="img"]')).toBeVisible();
      await expect(pageB.getByText('2 lời chúc · còn 12 chỗ')).toBeVisible();

      const writeBtnB = pageB.getByRole('button', { name: 'Viết thư cho Gia Huy' });
      await expect(writeBtnB).toBeEnabled();

      // Fresh session submits Wish #1 successfully
      await writeBtnB.click();
      const dialogB1 = pageB.getByRole('dialog');
      await dialogB1.getByRole('button', { name: /Kraft Vintage/ }).click();
      await dialogB1.getByLabel('Tên của bạn').fill('Tuấn Kiệt');
      await dialogB1.getByLabel(/Lời chúc Giáng sinh/).fill('Phiên mới vẫn gửi được lời chúc!');
      await dialogB1.getByRole('button', { name: 'Niêm phong & treo lên cây' }).click();

      await expect(dialogB1).toHaveCount(0);
      await expect(
        pageB.getByRole('heading', {
          level: 1,
          name: 'Đã treo lời chúc lên cây của Gia Huy 🎉',
        }),
      ).toBeVisible({ timeout: 15_000 });

      // Open composer for another wish, then simulate another tab on the SAME device consuming the 2nd slot
      await pageB.getByRole('button', { name: 'Viết thêm' }).click();
      const dialogB2 = pageB.getByRole('dialog');
      await dialogB2.getByRole('button', { name: /Xanh Rừng/ }).click();

      const preservedName = 'Tuấn Kiệt';
      const preservedBody = 'Lời chúc thứ 3 từ tab mở sẵn phải giữ nguyên từng chữ!';
      await dialogB2.getByLabel('Tên của bạn').fill(preservedName);
      await dialogB2.getByLabel(/Lời chúc Giáng sinh/).fill(preservedBody);

      // Same cookie jar consumes Wish #2
      const secondTabRes = await guestB.context.request.post(`/api/trees/${tree.slug}/wishes`, {
        data: {
          guestName: 'Tuấn Kiệt',
          anonymous: false,
          body: 'Lời chúc thứ 2 từ tab khác cùng thiết bị',
          template: 'parchment',
        },
      });
      expect(secondTabRes.status()).toBe(201);

      // Submitting from the stale modal gets 409 device_limit
      await dialogB2.getByRole('button', { name: 'Niêm phong & treo lên cây' }).click();
      await expect(dialogB2.getByRole('alert')).toHaveText(
        'Bạn đã gửi 2 lời chúc cho cây này rồi.',
      );
      await expect(dialogB2.getByLabel('Tên của bạn')).toHaveValue(preservedName);
      await expect(dialogB2.getByLabel(/Lời chúc Giáng sinh/)).toHaveValue(preservedBody);

      // Closing the modal refreshes tree state cleanly -> shows disabled button
      await pageB.keyboard.press('Escape');
      await expect(dialogB2).toHaveCount(0);
      const disabledAfterClose = pageB.getByRole('button', { name: 'Bạn đã gửi đủ 2 lời chúc' });
      await expect(disabledAfterClose).toBeVisible();
      await expect(disabledAfterClose).toBeDisabled();
      expect(errorsB).toEqual([]);
    } finally {
      await guestB.close();
    }
  });

  test('1 slot left: two Guest sessions both open the modal and submit sequentially; the second sees "Cây vừa đầy…" with typed text intact, and sees "Cây đã đầy" after closing', async ({
    browser,
    baseURL,
    request,
  }) => {
    test.setTimeout(120_000);
    await request.get('/api/trees/warmup-slug-0000');

    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;
    const tree = await seedTree(appOrigin, 'Khánh Linh', '198.51.100.80');
    await seedWishes(appOrigin, tree.slug, TREE_LIMITS.capacity - 1, '198.51.100.83');

    // Reuse worker browser for Guest 1 and spawn a dedicated Chromium process for Guest 2
    // so both simultaneous 3D scenes render cleanly without SwiftShader GPU starvation.
    const guest1 = await createIsolatedSession({
      browser,
      baseURL: appOrigin,
      reducedMotion: 'reduce',
    });
    let guest2: Awaited<ReturnType<typeof createIsolatedSession>> | null = null;

    const errors1: Error[] = [];
    const errors2: Error[] = [];
    guest1.page.on('pageerror', (err) => errors1.push(err));

    try {
      const page1 = guest1.page;
      await page1.goto(`/cay/${tree.slug}`);
      await expect(page1.locator('canvas[role="img"]')).toBeVisible();
      await expect(page1.getByText('13 lời chúc · còn 1 chỗ')).toBeVisible();

      guest2 = await createIsolatedSession({
        baseURL: appOrigin,
        reducedMotion: 'reduce',
      });
      guest2.page.on('pageerror', (err) => errors2.push(err));
      const page2 = guest2.page;
      await page2.goto(`/cay/${tree.slug}`);
      await expect(page2.locator('canvas[role="img"]')).toBeVisible();
      await expect(page2.getByText('13 lời chúc · còn 1 chỗ')).toBeVisible();

      // Both Guests open the composer modal and compose their wishes before either submits
      await page1.getByRole('button', { name: 'Viết thư cho Khánh Linh' }).click();
      const dialog1 = page1.getByRole('dialog');
      await dialog1.getByRole('button', { name: /Nhung Đỏ/ }).click();
      await dialog1.getByLabel('Tên của bạn').fill('Quang Minh');
      await dialog1.getByLabel(/Lời chúc Giáng sinh/).fill('Mình kịp treo lời chúc cuối cùng!');

      await page2.getByRole('button', { name: 'Viết thư cho Khánh Linh' }).click();
      const dialog2 = page2.getByRole('dialog');
      await dialog2.getByRole('button', { name: /Giấy Giả Da Cổ/ }).click();
      const loserName = 'Minh Tâm';
      const loserBody = 'Chữ viết tay rất tâm huyết gửi Khánh Linh mùa Giáng sinh ữ ỡ ặ ẫ 🎄';
      await dialog2.getByLabel('Tên của bạn').fill(loserName);
      await dialog2.getByLabel(/Lời chúc Giáng sinh/).fill(loserBody);

      // Guest 1 submits first -> claims slot 13 (14th wish) and succeeds; "Viết thêm" is hidden (tree full)
      await dialog1.getByRole('button', { name: 'Niêm phong & treo lên cây' }).click();
      await expect(dialog1).toHaveCount(0);
      await expect(
        page1.getByRole('heading', {
          level: 1,
          name: 'Đã treo lời chúc lên cây của Khánh Linh 🎉',
        }),
      ).toBeVisible({ timeout: 15_000 });
      await expect(page1.getByRole('button', { name: 'Viết thêm' })).toHaveCount(0);

      // Guest 2 submits second -> 409 tree_full, modal stays open with exact copy & typed text intact
      await dialog2.getByRole('button', { name: 'Niêm phong & treo lên cây' }).click();
      await expect(dialog2.getByRole('alert')).toHaveText(
        'Cây vừa đầy mất rồi. Chữ của bạn vẫn còn ở đây để sao chép lại nhé.',
      );
      await expect(dialog2.getByLabel('Tên của bạn')).toHaveValue(loserName);
      await expect(dialog2.getByLabel(/Lời chúc Giáng sinh/)).toHaveValue(loserBody);

      // When Guest 2 closes the modal, TreePage refreshes cleanly so Guest 2 sees "Cây đã đầy" and NO write button
      await page2.keyboard.press('Escape');
      await expect(dialog2).toHaveCount(0);
      await expect(page2.getByText('Cây đã đầy')).toBeVisible();
      await expect(page2.getByRole('button', { name: /Viết thư cho/ })).toHaveCount(0);

      expect(errors1).toEqual([]);
      expect(errors2).toEqual([]);
    } finally {
      await Promise.all([
        guest1.close(),
        guest2 ? guest2.close() : Promise.resolve(),
      ]);
    }
  });
});
