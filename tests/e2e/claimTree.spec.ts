import { expect, test } from '@playwright/test';
import { getDefaultUnlockDate } from '../../shared/treeDates';
import type { CreateTreeResponse } from '../../shared/treeValidation';
import { createIsolatedSession, DEFAULT_E2E_BASE_URL } from './helpers/sessions';

interface CapturedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  postData: string | null;
}

test.describe('Owner claims Tree via Link chủ cây (Ticket 11)', () => {
  test('Session B claims ownership via Link chủ cây without leaking secret in any other request, clears URL hash, persists on plain Link mời, and lists claimed Tree in "Cây của tôi"', async ({
    browser,
    baseURL,
    request,
  }) => {
    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;

    // Warm up the dev server's lazy in-memory PGlite DB before UI 12s fetch timeouts under heavy CPU load
    await request.get('/api/trees/warmup-slug-0000');

    let slug = '';
    let inviteUrl = '';
    let ownerUrl = '';
    let ownerSecret = '';

    // 1. Session A creates a Tree and reads Link mời + Link chủ cây from "Cây đã sẵn sàng"
    const sessionA = await createIsolatedSession({ browser, baseURL: appOrigin });
    const sessionAErrors: Error[] = [];
    sessionA.page.on('pageerror', (err) => sessionAErrors.push(err));

    try {
      const pageA = sessionA.page;
      await pageA.goto('/');
      await expect(pageA.locator('canvas[role="img"]')).toBeVisible();

      await pageA.getByRole('button', { name: 'Tạo cây thông của bạn' }).click();
      const formDialog = pageA.getByRole('dialog');
      await formDialog.getByLabel('Tên của bạn').fill('Bảo Khang');
      await formDialog
        .getByLabel(/Lời nhắn cho mọi người/)
        .fill('Gửi cho mình vài lời chúc ấm áp nhé!');
      await formDialog.getByRole('button', { name: 'Tạo link' }).click();

      const readyDialog = pageA.getByRole('dialog');
      await expect(readyDialog.getByText('Cây đã sẵn sàng')).toBeVisible();

      inviteUrl = await readyDialog
        .getByLabel('Link mời · gửi cho mọi người')
        .inputValue();
      slug = inviteUrl.split('/cay/')[1] ?? '';
      expect(slug).toBeTruthy();

      await readyDialog
        .getByRole('button', { name: /Link chủ cây \(giữ riêng, phòng khi đổi máy\)/ })
        .click();
      ownerUrl = await readyDialog
        .getByLabel('Link chủ cây · KHÔNG gửi cho ai')
        .inputValue();
      const hashParts = ownerUrl.split('#chu-cay=');
      ownerSecret = hashParts[1] ?? '';
      expect(ownerSecret.length).toBeGreaterThanOrEqual(22);

      expect(sessionAErrors).toEqual([]);
    } finally {
      await sessionA.close();
    }

    // 2. Session B (fresh browser context & cookie jar) opens Link chủ cây and records ALL HTTP requests
    const sessionB = await createIsolatedSession({ browser, baseURL: appOrigin });
    const sessionBErrors: Error[] = [];
    const capturedRequests: CapturedRequest[] = [];
    sessionB.page.on('pageerror', (err) => sessionBErrors.push(err));
    sessionB.page.on('request', (req) => {
      capturedRequests.push({
        method: req.method(),
        url: req.url(),
        headers: req.headers(),
        postData: req.postData(),
      });
    });

    try {
      const pageB = sessionB.page;
      await pageB.goto(ownerUrl);
      await expect(pageB.locator('canvas[role="img"]')).toBeVisible();

      // Sees Owner view immediately
      await expect(pageB.getByTestId('tree-status-pill')).toBeVisible();
      await expect(pageB.getByText('Cây của bạn', { exact: true })).toBeVisible();
      await expect(pageB.getByRole('button', { name: 'Sao chép Link mời' })).toBeVisible();
      await expect(pageB.getByRole('button', { name: /Viết thư/i })).toHaveCount(0);

      // Secret fragment #chu-cay=... is immediately removed from address bar
      expect(pageB.url()).not.toContain('#chu-cay=');
      expect(pageB.url()).not.toContain(ownerSecret);
      expect(pageB.url()).toMatch(new RegExp(`/cay/${slug}$`));

      // HttpOnly owner cookie is stored by server and unreadable by JS
      const cookiesB = await sessionB.context.cookies(appOrigin);
      const ownerCookieB = cookiesB.find((c) => c.name === 'ct_owners');
      expect(ownerCookieB).toBeDefined();
      expect(ownerCookieB?.httpOnly).toBe(true);
      expect(ownerCookieB?.value).toContain(`${slug}.`);
      expect(await pageB.evaluate(() => document.cookie)).not.toContain('ct_owners');

      // Opening plain Link mời (without hash) again in Session B STILL shows Owner view
      await pageB.goto(inviteUrl);
      await expect(pageB.getByTestId('tree-status-pill')).toBeVisible();
      await expect(pageB.getByText('Cây của bạn', { exact: true })).toBeVisible();
      await expect(pageB.getByRole('button', { name: /Viết thư/i })).toHaveCount(0);

      // Security invariant: ZERO requests contained ownerSecret anywhere EXCEPT the single POST /api/trees/<slug>/claim body
      const requestsWithSecret = capturedRequests.filter((req) => {
        const inUrl = req.url.includes(ownerSecret);
        const inHeaders = Object.entries(req.headers).some(
          ([k, v]) => k.includes(ownerSecret) || v.includes(ownerSecret),
        );
        const inPostData = (req.postData ?? '').includes(ownerSecret);
        return inUrl || inHeaders || inPostData;
      });

      expect(requestsWithSecret).toHaveLength(1);
      const claimReq = requestsWithSecret[0];
      expect(claimReq.method).toBe('POST');
      expect(new URL(claimReq.url).pathname).toBe(`/api/trees/${slug}/claim`);
      expect(claimReq.url).not.toContain(ownerSecret);
      for (const value of Object.values(claimReq.headers)) {
        expect(value).not.toContain(ownerSecret);
      }
      expect(JSON.parse(claimReq.postData ?? '{}')).toEqual({ ownerSecret });

      // Cross-ticket check (Tickets 11 & 12): claimed Tree appears in "Cây của tôi" on Home
      await pageB.goto('/');
      const myTreesSectionB = pageB.getByRole('region', { name: 'Cây của tôi' });
      await expect(myTreesSectionB).toBeVisible();
      const claimedTreeLink = myTreesSectionB.getByRole('link', {
        name: /Cây thông của Bảo Khang/,
      });
      await expect(claimedTreeLink).toBeVisible();
      await expect(claimedTreeLink).toHaveAttribute('href', `/cay/${slug}`);
      await claimedTreeLink.click();
      await expect(pageB).toHaveURL(new RegExp(`/cay/${slug}$`));
      await expect(pageB.getByText('Cây của bạn', { exact: true })).toBeVisible();

      expect(sessionBErrors).toEqual([]);
    } finally {
      await sessionB.close();
    }
  });

  test('Session C opens a wrong Link chủ cây and sees Guest view with notice and no owner cookie', async ({
    browser,
    baseURL,
    request,
  }) => {
    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;
    const createRes = await request.post('/api/trees', {
      data: {
        ownerName: 'Bảo Khang',
        greeting: 'Gửi cho mình vài lời chúc ấm áp nhé!',
        unlockDate: getDefaultUnlockDate(new Date(), 'Asia/Ho_Chi_Minh'),
        timeZone: 'Asia/Ho_Chi_Minh',
      },
    });
    expect(createRes.status()).toBe(201);
    const created = (await createRes.json()) as CreateTreeResponse;
    const slug = created.tree.slug;

    // Session C (fresh browser context & cookie jar) opens a WRONG Link chủ cây
    const sessionC = await createIsolatedSession({ browser, baseURL: appOrigin });
    const sessionCErrors: Error[] = [];
    sessionC.page.on('pageerror', (err) => sessionCErrors.push(err));

    try {
      const pageC = sessionC.page;
      const wrongSecret = 'sai-bi-mat-1234567890';
      await pageC.goto(`/cay/${slug}#chu-cay=${wrongSecret}`);

      // Sees Guest view AND subtle toast "Link chủ cây không đúng"
      await expect(
        pageC.getByRole('heading', { level: 1, name: 'Cây thông của Bảo Khang' }),
      ).toBeVisible();
      await expect(pageC.getByText('Link chủ cây không đúng')).toBeVisible();
      await expect(
        pageC.getByRole('button', { name: 'Viết thư cho Bảo Khang' }),
      ).toBeVisible();
      await expect(pageC.getByTestId('tree-status-pill')).toHaveCount(0);
      await expect(pageC.getByText('Cây của bạn', { exact: true })).toHaveCount(0);

      // Secret fragment is cleared from URL even when invalid
      expect(pageC.url()).not.toContain('#chu-cay=');
      expect(pageC.url()).not.toContain(wrongSecret);
      expect(pageC.url()).toMatch(new RegExp(`/cay/${slug}$`));

      // NO owner cookie was set
      const cookiesC = await sessionC.context.cookies(appOrigin);
      expect(cookiesC.find((c) => c.name === 'ct_owners')).toBeUndefined();

      expect(sessionCErrors).toEqual([]);
    } finally {
      await sessionC.close();
    }
  });

  test('Session D opens an empty Link chủ cây (#chu-cay=) and sees Guest view with notice, without calling claim', async ({
    browser,
    baseURL,
    request,
  }) => {
    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;
    const createRes = await request.post('/api/trees', {
      data: {
        ownerName: 'Bảo Khang',
        greeting: '',
        unlockDate: getDefaultUnlockDate(new Date(), 'Asia/Ho_Chi_Minh'),
        timeZone: 'Asia/Ho_Chi_Minh',
      },
      // Dedicated IP so this extra Tree doesn't eat the shared create-tree rate limit
      headers: { 'X-Forwarded-For': '198.51.100.230' },
    });
    expect(createRes.status()).toBe(201);
    const created = (await createRes.json()) as CreateTreeResponse;
    const slug = created.tree.slug;

    const sessionD = await createIsolatedSession({ browser, baseURL: appOrigin });
    const claimCalls: string[] = [];
    sessionD.page.on('request', (req) => {
      if (req.url().includes('/claim')) claimCalls.push(req.url());
    });

    try {
      const pageD = sessionD.page;
      await pageD.goto(`/cay/${slug}#chu-cay=`);

      await expect(
        pageD.getByRole('heading', { level: 1, name: 'Cây thông của Bảo Khang' }),
      ).toBeVisible();
      await expect(pageD.getByText('Link chủ cây không đúng')).toBeVisible();
      await expect(pageD.getByText('Cây của bạn', { exact: true })).toHaveCount(0);
      expect(pageD.url()).toMatch(new RegExp(`/cay/${slug}$`));
      expect(claimCalls).toEqual([]);
    } finally {
      await sessionD.close();
    }
  });
});
