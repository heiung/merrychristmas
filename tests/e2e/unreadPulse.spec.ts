import { expect, test } from '@playwright/test';
import { TREE_LIMITS, type CreateTreeResponse } from '../../shared/treeValidation';
import { resetServerClock, shiftServerClock } from './helpers/clock';
import { createIsolatedSession, DEFAULT_E2E_BASE_URL } from './helpers/sessions';

const BEFORE_UNLOCK_ISO = '2026-12-20T05:00:00.000Z';
const AFTER_UNLOCK_ISO = '2026-12-25T00:10:00.000Z';

const ALL_TEMPLATES = [
  'kraft',
  'ivory-gold',
  'snowfall',
  'velvet-red',
  'forest-green',
  'parchment',
] as const;

async function seedWishNoCookieJar(
  appOrigin: string,
  slug: string,
  forwardedIp: string,
  payload: {
    guestName: string | null;
    anonymous: boolean;
    body: string;
    template: (typeof ALL_TEMPLATES)[number];
  },
): Promise<void> {
  const res = await fetch(`${appOrigin}/api/trees/${encodeURIComponent(slug)}/wishes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': forwardedIp,
    },
    body: JSON.stringify(payload),
  });
  expect(res.status).toBe(201);
}

test.describe('Unread envelope glow/pulse & keyboard unread labels (Ticket 10)', () => {
  test('keyboard envelope buttons show "chưa đọc" only for Owner after Unlock time and drop it immediately after reading', async ({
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

    const ownerPageErrors: Error[] = [];
    const ownerConsoleErrors: string[] = [];
    const guestPageErrors: Error[] = [];
    const guestConsoleErrors: string[] = [];

    ownerSession.page.on('pageerror', (err) => ownerPageErrors.push(err));
    ownerSession.page.on('console', (msg) => {
      if (msg.type() === 'error') ownerConsoleErrors.push(msg.text());
    });

    try {
      await shiftServerClock(request, { targetIso: BEFORE_UNLOCK_ISO });

      // 1. Owner creates a Tree and 2 Guests hang wishes before Unlock time
      const createRes = await ownerSession.context.request.post('/api/trees', {
        headers: { 'X-Forwarded-For': '198.51.100.210' },
        data: {
          ownerName: 'Khánh Linh',
          greeting: 'Treo lời chúc lên cây nhé!',
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
      });
      expect(createRes.status()).toBe(201);
      const created = (await createRes.json()) as CreateTreeResponse;
      const slug = created.tree.slug;

      await seedWishNoCookieJar(appOrigin, slug, '198.51.100.210', {
        guestName: 'Minh Thư',
        anonymous: false,
        body: 'Chúc Khánh Linh một mùa Giáng sinh an lành và rực rỡ! 🎄',
        template: 'velvet-red',
      });
      await seedWishNoCookieJar(appOrigin, slug, '198.51.100.210', {
        guestName: null,
        anonymous: true,
        body: 'Lời chúc bí mật ấm áp từ một người bạn phương xa ✨',
        template: 'ivory-gold',
      });

      // 2. Before Unlock time: Owner keyboard buttons MUST NOT announce "chưa đọc"
      const ownerPage = ownerSession.page;
      await ownerPage.goto(`/cay/${slug}`);
      await expect(ownerPage.locator('canvas[role="img"]')).toBeVisible();
      await expect(ownerPage.getByTestId('tree-status-pill')).toContainText('⏳ Mở sau');

      const kbdRegion = ownerPage.getByRole('region', { name: 'Các phong bì treo trên cây' });
      const slot0Btn = kbdRegion.locator('[data-envelope-slot="0"]');
      const slot1Btn = kbdRegion.locator('[data-envelope-slot="1"]');

      await expect(slot0Btn).toHaveAttribute('data-envelope-unread', 'false');
      await expect(slot1Btn).toHaveAttribute('data-envelope-unread', 'false');
      await expect(slot0Btn).not.toContainText(/chưa đọc/i);
      await expect(slot1Btn).not.toContainText(/chưa đọc/i);

      // 3. Shift clock past Unlock time & reload -> both buttons announce "chưa đọc"
      await shiftServerClock(request, { targetIso: AFTER_UNLOCK_ISO });
      await ownerPage.reload();
      await expect(ownerPage.locator('canvas[role="img"]')).toBeVisible();
      await expect(ownerPage.getByTestId('tree-status-pill')).toHaveText('🎉 Cây đã mở');

      await expect(
        kbdRegion.getByRole('button', { name: /Minh Thư.*chưa đọc/i }),
      ).toHaveAttribute('data-envelope-unread', 'true');
      await expect(
        kbdRegion.getByRole('button', { name: /Một người bí mật.*chưa đọc/i }),
      ).toHaveAttribute('data-envelope-unread', 'true');

      // 4. Open & read slot 0 via keyboard -> close reader -> slot 0 drops "chưa đọc", slot 1 keeps it
      await slot0Btn.focus();
      await ownerPage.keyboard.press('Enter');

      const readerDialog = ownerPage.getByRole('dialog');
      await expect(readerDialog).toBeVisible({ timeout: 15_000 });
      await expect(readerDialog).toContainText(
        'Chúc Khánh Linh một mùa Giáng sinh an lành và rực rỡ! 🎄',
      );
      await readerDialog.getByRole('button', { name: 'Đóng lời chúc' }).click();
      await expect(readerDialog).toHaveCount(0);

      await expect(slot0Btn).toHaveAttribute('data-envelope-unread', 'false');
      await expect(slot0Btn).not.toContainText(/chưa đọc/i);
      await expect(slot1Btn).toHaveAttribute('data-envelope-unread', 'true');
      await expect(slot1Btn).toContainText(/chưa đọc/i);

      await ownerSession.close();

      // 5. Guest after Unlock time MUST NEVER see "chưa đọc" on any envelope button
      guestSession = await createIsolatedSession({
        browser,
        baseURL: appOrigin,
        reducedMotion: 'reduce',
      });
      guestSession.page.on('pageerror', (err) => guestPageErrors.push(err));
      guestSession.page.on('console', (msg) => {
        if (msg.type() === 'error') guestConsoleErrors.push(msg.text());
      });

      const guestPage = guestSession.page;
      await guestPage.goto(`/cay/${slug}`);
      await expect(guestPage.locator('canvas[role="img"]')).toBeVisible();

      const guestKbd = guestPage.getByRole('region', { name: 'Các phong bì treo trên cây' });
      const guestSlot0 = guestKbd.locator('[data-envelope-slot="0"]');
      const guestSlot1 = guestKbd.locator('[data-envelope-slot="1"]');
      await expect(guestSlot0).toHaveAttribute('data-envelope-unread', 'false');
      await expect(guestSlot1).toHaveAttribute('data-envelope-unread', 'false');
      await expect(guestSlot0).not.toContainText(/chưa đọc/i);
      await expect(guestSlot1).not.toContainText(/chưa đọc/i);

      expect(ownerPageErrors).toEqual([]);
      expect(ownerConsoleErrors).toEqual([]);
      expect(guestPageErrors).toEqual([]);
      expect(guestConsoleErrors).toEqual([]);
    } finally {
      await Promise.all([
        ownerSession.close().catch(() => {}),
        guestSession ? guestSession.close().catch(() => {}) : Promise.resolve(),
        resetServerClock(request),
      ]);
    }
  });

  test('renders 14 simultaneous unread envelopes cleanly under both no-preference (pulsing) and reduce (static glow) motion modes', async ({
    browser,
    baseURL,
    request,
  }) => {
    test.setTimeout(120_000);
    await request.get('/api/trees/warmup-slug-0000');

    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;
    const motionSession = await createIsolatedSession({
      browser,
      baseURL: appOrigin,
      reducedMotion: 'no-preference',
    });
    let reducedSession: Awaited<ReturnType<typeof createIsolatedSession>> | null = null;

    const motionPageErrors: Error[] = [];
    const motionConsoleErrors: string[] = [];
    const reducedPageErrors: Error[] = [];
    const reducedConsoleErrors: string[] = [];

    motionSession.page.on('pageerror', (err) => motionPageErrors.push(err));
    motionSession.page.on('console', (msg) => {
      if (msg.type() === 'error') motionConsoleErrors.push(msg.text());
    });

    try {
      await shiftServerClock(request, { targetIso: BEFORE_UNLOCK_ISO });

      const createRes = await motionSession.context.request.post('/api/trees', {
        headers: { 'X-Forwarded-For': '198.51.100.211' },
        data: {
          ownerName: 'Hoàng Minh',
          greeting: '14 lời chúc lấp lánh trên cây!',
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
      });
      expect(createRes.status()).toBe(201);
      const created = (await createRes.json()) as CreateTreeResponse;
      const slug = created.tree.slug;

      for (let i = 0; i < TREE_LIMITS.capacity; i += 1) {
        await seedWishNoCookieJar(appOrigin, slug, '198.51.100.212', {
          guestName: `Bạn ${i + 1}`,
          anonymous: false,
          body: `Lời chúc Giáng sinh số ${i + 1} dành cho Hoàng Minh!`,
          template: ALL_TEMPLATES[i % ALL_TEMPLATES.length],
        });
      }

      await shiftServerClock(request, { targetIso: AFTER_UNLOCK_ISO });

      // 1. Full motion (`no-preference`): all 14 unread envelopes pulse smoothly across real frames
      const motionPage = motionSession.page;
      await motionPage.goto(`/cay/${slug}`);
      await expect(motionPage.locator('canvas[role="img"]')).toBeVisible();
      await expect(motionPage.getByTestId('tree-status-pill')).toHaveText('🎉 Cây đã mở');
      await expect(
        motionPage.getByText('✨ 14 thư chưa đọc đang nhấp nháy. Chạm vào phong bì để đọc.'),
      ).toBeVisible();

      const motionKbd = motionPage.getByRole('region', { name: 'Các phong bì treo trên cây' });
      await expect(motionKbd.locator('[data-envelope-unread="true"]')).toHaveCount(
        TREE_LIMITS.capacity,
      );

      // Step several real animation frames under WebGL so useFrame drives all 14 pulsing envelopes
      await motionPage.evaluate(
        () =>
          new Promise<void>((resolve) => {
            let frames = 0;
            const tick = () => {
              frames += 1;
              if (frames >= 4) resolve();
              else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          }),
      );

      const ownerCookies = await motionSession.context.cookies();
      await motionSession.close();

      // 2. Reduced motion (`reduce`): all 14 unread envelopes render static warm glow cleanly
      reducedSession = await createIsolatedSession({
        browser,
        baseURL: appOrigin,
        reducedMotion: 'reduce',
      });
      reducedSession.page.on('pageerror', (err) => reducedPageErrors.push(err));
      reducedSession.page.on('console', (msg) => {
        if (msg.type() === 'error') reducedConsoleErrors.push(msg.text());
      });
      await reducedSession.context.addCookies(ownerCookies);

      const reducedPage = reducedSession.page;
      await reducedPage.goto(`/cay/${slug}`);
      await expect(reducedPage.locator('canvas[role="img"]')).toBeVisible();
      await expect(reducedPage.getByTestId('tree-status-pill')).toHaveText('🎉 Cây đã mở');

      const reducedKbd = reducedPage.getByRole('region', { name: 'Các phong bì treo trên cây' });
      await expect(reducedKbd.locator('[data-envelope-unread="true"]')).toHaveCount(
        TREE_LIMITS.capacity,
      );

      await reducedPage.evaluate(
        () =>
          new Promise<void>((resolve) => {
            let frames = 0;
            const tick = () => {
              frames += 1;
              if (frames >= 4) resolve();
              else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          }),
      );

      expect(motionPageErrors).toEqual([]);
      expect(motionConsoleErrors).toEqual([]);
      expect(reducedPageErrors).toEqual([]);
      expect(reducedConsoleErrors).toEqual([]);
    } finally {
      await Promise.all([
        motionSession.close().catch(() => {}),
        reducedSession ? reducedSession.close().catch(() => {}) : Promise.resolve(),
        resetServerClock(request),
      ]);
    }
  });
});
