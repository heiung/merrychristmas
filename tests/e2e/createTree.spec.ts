import { expect, test } from '@playwright/test';
import { getDefaultUnlockDate } from '../../shared/treeDates';
import { createIsolatedSession, DEFAULT_E2E_BASE_URL } from './helpers/sessions';

test.describe('Owner creates a Tree from Home (Ticket 05)', () => {
  test('renders clean Variant A home without legacy tab bar, peeks tree, validates, creates a Tree with Link mời & Link chủ cây, and navigates to /cay/:slug', async ({
    page,
    baseURL,
  }) => {
    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/');

    // 3D tree mounts cleanly with 0 envelopes on /
    await expect(page.locator('canvas[role="img"]')).toBeVisible();
    await expect(page.locator('[data-testid="envelope-keyboard-controls"]')).toHaveCount(0);

    // Legacy 4-tab bar and "Viết thư ngay" button are removed from Home
    await expect(page.getByRole('tablist')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Viết thư ngay/i })).toHaveCount(0);

    // Minimal header keeps only auto-rotate & sound toggle buttons
    await expect(
      page.getByRole('button', { name: /Tạm dừng tự động xoay cây|Bật tự động xoay cây/i }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Bật âm thanh Giáng sinh|Tắt âm thanh Giáng sinh/i }),
    ).toBeVisible();

    // Spec §2.1 exact welcome card copy
    await expect(page.getByRole('heading', { level: 1, name: 'Merry Christmas' })).toBeVisible();
    await expect(
      page.getByText(
        'Tạo một cây thông, gửi link cho bạn bè. Họ treo lời chúc lên cây, và bạn chỉ được mở vào đúng ngày.',
      ),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Tạo cây thông của bạn' }).click();

    // Spec §2.1 create form modal
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole('heading', { level: 2, name: 'Tạo cây thông của bạn' }),
    ).toBeVisible();
    await expect(dialog.getByText('Cây phía sau chính là cây bạn sẽ nhận.')).toBeVisible();
    await expect(
      dialog.getByText('Mở lúc 00:00 ngày này. Không đổi được sau khi tạo.'),
    ).toBeVisible();

    // Default unlock date is upcoming 25/12 in the browser's timezone
    const browserTimeZone = await page.evaluate(
      () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Ho_Chi_Minh',
    );
    const expectedDefaultDate = getDefaultUnlockDate(new Date(), browserTimeZone);
    const dateInput = dialog.getByLabel('Ngày mở thư');
    await expect(dateInput).toHaveValue(expectedDefaultDate);

    // Client-side validation rejects empty name with Vietnamese message
    await dialog.getByRole('button', { name: 'Tạo link' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Vui lòng nhập tên của bạn.');

    // Fill inputs, then test "Xem cây" peek hides modal and "Quay lại form" preserves inputs
    await dialog.getByLabel('Tên của bạn').fill('Duy');
    await dialog.getByLabel(/Lời nhắn cho mọi người/).fill('Viết cho mình vài dòng nhé!');
    await expect(dialog.getByText('(27/300)')).toBeVisible();

    await dialog.getByRole('button', { name: 'Xem cây' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Quay lại form' })).toBeVisible();

    await page.getByRole('button', { name: 'Quay lại form' }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Tên của bạn')).toHaveValue('Duy');
    await expect(dialog.getByLabel(/Lời nhắn cho mọi người/)).toHaveValue(
      'Viết cho mình vài dòng nhé!',
    );

    // Submit valid form -> calls real POST /api/trees
    await dialog.getByRole('button', { name: 'Tạo link' }).click();

    // Spec §2.2 "Cây đã sẵn sàng" modal
    const readyDialog = page.getByRole('dialog');
    await expect(readyDialog.getByText('Cây đã sẵn sàng')).toBeVisible();
    await expect(
      readyDialog.getByRole('heading', { level: 2, name: 'Cây thông của Duy' }),
    ).toBeVisible();
    const [year, month, day] = expectedDefaultDate.split('-');
    await expect(
      readyDialog.getByText(`Mở vào 00:00 ngày ${day}/${month}/${year}`),
    ).toBeVisible();

    // Invite link visible & properly formatted
    const inviteInput = readyDialog.getByLabel('Link mời · gửi cho mọi người');
    await expect(inviteInput).toBeVisible();
    const inviteUrl = await inviteInput.inputValue();
    expect(inviteUrl).toMatch(/^https?:\/\/[^/]+\/cay\/[A-Za-z0-9_-]{12,32}$/);
    const createdSlug = inviteUrl.split('/cay/')[1];

    // Normal Chromium UA does NOT show the in-app browser warning
    await expect(readyDialog.getByText(/Bạn đang mở trong/i)).toHaveCount(0);

    // Owner link starts collapsed
    const ownerToggle = readyDialog.getByRole('button', {
      name: /Link chủ cây \(giữ riêng, phòng khi đổi máy\)/,
    });
    await expect(ownerToggle).toBeVisible();
    await expect(ownerToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(readyDialog.getByLabel('Link chủ cây · KHÔNG gửi cho ai')).toHaveCount(0);

    // Expand Owner link -> reveals #chu-cay=<ownerSecret> & warning helper
    await ownerToggle.click();
    await expect(ownerToggle).toHaveAttribute('aria-expanded', 'true');
    const ownerInput = readyDialog.getByLabel('Link chủ cây · KHÔNG gửi cho ai');
    await expect(ownerInput).toBeVisible();
    const ownerUrl = await ownerInput.inputValue();
    expect(ownerUrl).toMatch(
      new RegExp(`^https?://[^/]+/cay/${createdSlug}#chu-cay=[A-Za-z0-9_-]{22,128}$`),
    );
    await expect(
      readyDialog.getByText(
        'Ai có link này đều đọc được thư của bạn. Hãy tự gửi vào tin nhắn của chính mình.',
      ),
    ).toBeVisible();

    // HttpOnly owner cookie was set by the server (not readable from document.cookie)
    const cookies = await page.context().cookies(appOrigin);
    const ownerCookie = cookies.find((c) => c.name === 'ct_owners');
    expect(ownerCookie).toBeDefined();
    expect(ownerCookie?.httpOnly).toBe(true);
    expect(ownerCookie?.sameSite).toBe('Lax');
    expect(ownerCookie?.value).toContain(`${createdSlug}.`);

    const docCookie = await page.evaluate(() => document.cookie);
    expect(docCookie).not.toContain('ct_owners');

    // Clicking "Xem cây của tôi" navigates to /cay/<slug> in Owner view
    await readyDialog.getByRole('button', { name: 'Xem cây của tôi' }).click();
    await expect(page).toHaveURL(new RegExp(`/cay/${createdSlug}$`));
    await expect(page.getByText('Cây của bạn', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Chưa có lời chúc nào' }),
    ).toBeVisible();
    await expect(page.getByTestId('tree-status-pill')).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('shows the Zalo in-app browser warning on "Cây đã sẵn sàng" when opened with Zalo User-Agent', async ({
    browser,
    baseURL,
  }) => {
    const zaloSession = await createIsolatedSession({
      browser,
      baseURL,
      preset: 'zalo-mobile',
    });

    try {
      const { page } = zaloSession;
      await page.goto('/');

      await expect(page.locator('canvas[role="img"]')).toBeVisible();
      await page.getByRole('button', { name: 'Tạo cây thông của bạn' }).click();

      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Tên của bạn').fill('Minh Anh');
      await dialog.getByRole('button', { name: 'Tạo link' }).click();

      const readyDialog = page.getByRole('dialog');
      await expect(readyDialog.getByText('Cây đã sẵn sàng')).toBeVisible();

      const warning = readyDialog.getByRole('alert');
      await expect(warning).toBeVisible();
      await expect(warning).toContainText(
        'Bạn đang mở trong Zalo. Hãy luôn mở cây bằng chính Zalo này, hoặc lưu Link chủ cây bên dưới.',
      );
    } finally {
      await zaloSession.close();
    }
  });

  test('shows error message, preserves draft, and never writes to localStorage when POST /api/trees fails', async ({
    page,
  }) => {
    await page.route('**/api/trees', async (route) => {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Máy chủ đang bảo trì. Vui lòng thử lại sau.' }),
      });
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Tạo cây thông của bạn' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Tên của bạn').fill('Lan');
    await dialog.getByLabel(/Lời nhắn cho mọi người/).fill('Đừng làm mất lời nhắn này!');
    await dialog.getByRole('button', { name: 'Tạo link' }).click();

    await expect(dialog.getByRole('alert')).toHaveText(
      'Máy chủ đang bảo trì. Vui lòng thử lại sau.',
    );
    await expect(dialog.getByLabel('Tên của bạn')).toHaveValue('Lan');
    await expect(dialog.getByLabel(/Lời nhắn cho mọi người/)).toHaveValue(
      'Đừng làm mất lời nhắn này!',
    );

    const localStorageKeys = await page.evaluate(() => Object.keys(window.localStorage));
    expect(localStorageKeys).toEqual([]);
  });
});
