import { expect, test } from '@playwright/test';
import type { CreateTreeResponse } from '../../shared/treeValidation';
import { resetServerClock, shiftServerClock } from './helpers/clock';
import { createIsolatedSession, DEFAULT_E2E_BASE_URL } from './helpers/sessions';

test.describe('Tree page /cay/:slug — Owner & Guest views (Ticket 06)', () => {
  test('Session A creates a Tree and sees Owner view; Session B opens the same Link mời and sees Guest view with Greeting', async ({
    baseURL,
  }) => {
    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;
    const ownerSession = await createIsolatedSession({ baseURL: appOrigin });
    const guestSession = await createIsolatedSession({ baseURL: appOrigin });

    const ownerErrors: Error[] = [];
    const guestErrors: Error[] = [];
    ownerSession.page.on('pageerror', (err) => ownerErrors.push(err));
    guestSession.page.on('pageerror', (err) => guestErrors.push(err));

    try {
      const ownerPage = ownerSession.page;
      await ownerPage.goto('/');
      await expect(ownerPage.locator('canvas[role="img"]')).toBeVisible();

      // Session A creates a Tree with default 25/12 unlock date and a custom Greeting
      await ownerPage.getByRole('button', { name: 'Tạo cây thông của bạn' }).click();
      const formDialog = ownerPage.getByRole('dialog');
      await formDialog.getByLabel('Tên của bạn').fill('Bảo Khang');
      await formDialog
        .getByLabel(/Lời nhắn cho mọi người/)
        .fill('Viết cho mình vài lời thật ấm áp nhé!');
      await formDialog.getByRole('button', { name: 'Tạo link' }).click();

      const readyDialog = ownerPage.getByRole('dialog');
      await expect(readyDialog.getByText('Cây đã sẵn sàng')).toBeVisible();
      const inviteUrl = await readyDialog
        .getByLabel('Link mời · gửi cho mọi người')
        .inputValue();
      const slug = inviteUrl.split('/cay/')[1];
      expect(slug).toBeTruthy();

      // Navigate to /cay/<slug> as Owner
      await readyDialog.getByRole('button', { name: 'Xem cây của tôi' }).click();
      await expect(ownerPage).toHaveURL(new RegExp(`/cay/${slug}$`));
      await expect(ownerPage.locator('canvas[role="img"]')).toBeVisible();

      // Owner top countdown pill ("⏳ Mở sau {d} ngày {hh:mm:ss}")
      const countdownPill = ownerPage.getByTestId('tree-status-pill');
      await expect(countdownPill).toBeVisible();
      await expect(countdownPill).toHaveText(/^⏳ Mở sau \d+ ngày \d{2}:\d{2}:\d{2}$/);

      // Owner bottom card: eyebrow, count, waiting phrase (25/12), copy invite link, NO write button
      await expect(ownerPage.getByText('Cây của bạn', { exact: true })).toBeVisible();
      await expect(
        ownerPage.getByRole('heading', { level: 1, name: 'Chưa có lời chúc nào' }),
      ).toBeVisible();
      await expect(ownerPage.getByText('Chờ tới Giáng sinh nhé!')).toBeVisible();
      const copyBtn = ownerPage.getByRole('button', { name: 'Sao chép Link mời' });
      await expect(copyBtn).toBeVisible();
      await expect(ownerPage.getByRole('button', { name: /Viết thư/i })).toHaveCount(0);

      // Clicking "Sao chép Link mời" shows copied toast feedback
      await copyBtn.click();
      await expect(ownerPage.getByRole('status')).toContainText('Đã sao chép Link mời');

      // Reloading Session A still shows Owner UI (cookie persists)
      await ownerPage.reload();
      await expect(ownerPage.getByTestId('tree-status-pill')).toBeVisible();
      await expect(ownerPage.getByText('Cây của bạn', { exact: true })).toBeVisible();

      // Session B (separate cookie jar) opens the same Link mời -> sees Guest UI
      const guestPage = guestSession.page;
      await guestPage.goto(`/cay/${slug}`);
      await expect(guestPage.locator('canvas[role="img"]')).toBeVisible();

      await expect(
        guestPage.getByRole('heading', { level: 1, name: 'Cây thông của Bảo Khang' }),
      ).toBeVisible();
      await expect(
        guestPage.getByText('“Viết cho mình vài lời thật ấm áp nhé!”'),
      ).toBeVisible();
      await expect(guestPage.getByText('0 lời chúc · còn 14 chỗ')).toBeVisible();
      await expect(
        guestPage.getByRole('button', { name: 'Viết thư cho Bảo Khang' }),
      ).toBeVisible();

      // Guest must NOT see Owner countdown pill or Owner controls
      await expect(guestPage.getByTestId('tree-status-pill')).toHaveCount(0);
      await expect(guestPage.getByText('Cây của bạn', { exact: true })).toHaveCount(0);
      await expect(guestPage.getByRole('button', { name: 'Sao chép Link mời' })).toHaveCount(0);

      expect(ownerErrors).toEqual([]);
      expect(guestErrors).toEqual([]);
    } finally {
      await Promise.all([ownerSession.close(), guestSession.close()]);
    }
  });

  test('computes countdown strictly from server clock even when client clock is skewed forward by 5 days, and shows dd/mm waiting phrase for non-25/12 date', async ({
    page,
    request,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    try {
      // Pin server clock to 2026-12-20T05:00:00Z (11 days 12:00:00 before 2027-01-01 00:00 UTC+7 = 2026-12-31T17:00:00Z)
      await shiftServerClock(request, { targetIso: '2026-12-20T05:00:00.000Z' });

      // Create a Tree via this browser context so it receives the HttpOnly owner cookie
      const createRes = await page.context().request.post('/api/trees', {
        data: {
          ownerName: 'Minh Anh',
          greeting: 'Chúc mừng năm mới!',
          unlockDate: '2027-01-01',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
        // Dedicated IP so retries never hit the shared create-tree rate limit
        headers: { 'X-Forwarded-For': '198.51.100.231' },
      });
      expect(createRes.status()).toBe(201);
      const created = (await createRes.json()) as CreateTreeResponse;
      expect(created.tree.unlockAt).toBe('2026-12-31T17:00:00.000Z');

      // Skew the browser's Date clock forward by +5 days (and way past unlock if real Date is used)
      const fiveDaysMs = 5 * 24 * 60 * 60 * 1000;
      await page.addInitScript((offsetMs: number) => {
        const RealDate = Date;
        const baseRealNow = RealDate.now();
        const pinnedBaseMs = RealDate.parse('2026-12-20T05:00:00.000Z') + offsetMs;

        class SkewedDate extends RealDate {
          constructor(...args: unknown[]) {
            if (args.length === 0) {
              super(pinnedBaseMs + (RealDate.now() - baseRealNow));
            } else {
              // @ts-expect-error Forward arbitrary Date constructor overloads
              super(...args);
            }
          }

          static override now(): number {
            return pinnedBaseMs + (RealDate.now() - baseRealNow);
          }
        }

        // Preserve static methods explicitly
        SkewedDate.parse = RealDate.parse;
        SkewedDate.UTC = RealDate.UTC;
        globalThis.Date = SkewedDate as DateConstructor;
      }, fiveDaysMs);

      await page.goto(`/cay/${created.tree.slug}`);
      await expect(page.locator('canvas[role="img"]')).toBeVisible();

      // Confirm client Date really IS skewed to 2026-12-25 (5 days ahead of server's 2026-12-20)
      const skewedClientIso = await page.evaluate(() => new Date().toISOString());
      expect(skewedClientIso.startsWith('2026-12-25T05:')).toBe(true);

      // Countdown pill MUST still reflect server's ~11 days 11:59:xx remaining — NOT skewed client's 6 days!
      const countdownPill = page.getByTestId('tree-status-pill');
      await expect(countdownPill).toBeVisible();
      const firstText = (await countdownPill.textContent()) ?? '';
      expect(firstText).toMatch(/^⏳ Mở sau 11 ngày 11:5[89]:\d{2}$/);

      // Waiting phrase for 2027-01-01 uses dd/mm format
      await expect(page.getByText('Chờ tới ngày 01/01 nhé!')).toBeVisible();

      // Confirm the countdown ticks down live using monotonic elapsed time.
      // Poll instead of a fixed sleep: software-WebGL CI runners can delay 1s timers.
      await expect
        .poll(async () => (await countdownPill.textContent()) ?? '', { timeout: 10_000 })
        .not.toBe(firstText);
      const secondText = (await countdownPill.textContent()) ?? '';
      expect(secondText).toMatch(/^⏳ Mở sau 11 ngày 11:5[89]:\d{2}$/);

      expect(pageErrors).toEqual([]);
    } finally {
      await resetServerClock(request);
    }
  });

  test('renders Not Found card with "Tạo cây thông của bạn" button for missing or invalid slugs', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/cay/khong-ton-tai-123');
    await expect(page.locator('canvas[role="img"]')).toBeVisible();

    await expect(
      page.getByRole('heading', { level: 1, name: 'Cây thông này không tồn tại' }),
    ).toBeVisible();
    const createBtn = page.getByRole('button', { name: 'Tạo cây thông của bạn' });
    await expect(createBtn).toBeVisible();

    await createBtn.click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Merry Christmas' })).toBeVisible();

    // Invalid slug format also cleanly renders the Not Found card
    await page.goto('/cay/abc');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Cây thông này không tồn tại' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tạo cây thông của bạn' })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
