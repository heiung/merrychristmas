import { expect, test } from '@playwright/test';
import {
  formatUnlockDateVi,
  getDefaultUnlockDate,
  getMinUnlockDate,
} from '../../shared/treeDates';
import { createIsolatedSession, DEFAULT_E2E_BASE_URL } from './helpers/sessions';

function pickTwoValidUnlockDates(now: Date, timeZone: string): [string, string] {
  const firstDate = getDefaultUnlockDate(now, timeZone);
  const minDate = getMinUnlockDate(now, timeZone);
  if (minDate !== firstDate) {
    return [firstDate, minDate];
  }
  const [year] = firstDate.split('-');
  return [firstDate, `${year}-12-26`];
}

test.describe('"Cây của tôi" on Home page (Ticket 12)', () => {
  test('lists Trees owned by Session A on /, opens each Tree as Owner on click, and stays hidden for isolated Session B', async ({
    baseURL,
  }) => {
    const appOrigin = baseURL ?? DEFAULT_E2E_BASE_URL;
    const sessionA = await createIsolatedSession({ baseURL: appOrigin });
    const sessionB = await createIsolatedSession({ baseURL: appOrigin });

    const errorsA: Error[] = [];
    const errorsB: Error[] = [];
    sessionA.page.on('pageerror', (err) => errorsA.push(err));
    sessionB.page.on('pageerror', (err) => errorsB.push(err));

    try {
      const pageA = sessionA.page;
      await pageA.goto('/');
      await expect(pageA.locator('canvas[role="img"]')).toBeVisible();
      await expect(pageA.getByRole('heading', { level: 1, name: 'Merry Christmas' })).toBeVisible();

      // First-time visitor sees NO "Cây của tôi" section
      await expect(pageA.getByRole('heading', { name: 'Cây của tôi' })).toHaveCount(0);

      const browserTimeZone = await pageA.evaluate(
        () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Ho_Chi_Minh',
      );
      const [date1, date2] = pickTwoValidUnlockDates(new Date(), browserTimeZone);

      // Session A creates Tree 1
      await pageA.getByRole('button', { name: 'Tạo cây thông của bạn' }).click();
      const form1 = pageA.getByRole('dialog');
      await form1.getByLabel('Tên của bạn').fill('Bảo Khang');
      await form1.getByLabel('Ngày mở thư').fill(date1);
      await form1.getByRole('button', { name: 'Tạo link' }).click();

      const ready1 = pageA.getByRole('dialog');
      await expect(ready1.getByText('Cây đã sẵn sàng')).toBeVisible();
      const inviteUrl1 = await ready1.getByLabel('Link mời · gửi cho mọi người').inputValue();
      const slug1 = inviteUrl1.split('/cay/')[1];
      expect(slug1).toBeTruthy();

      await ready1.getByRole('button', { name: 'Xem cây của tôi' }).click();
      await expect(pageA).toHaveURL(new RegExp(`/cay/${slug1}$`));
      await expect(pageA.getByText('Cây của bạn', { exact: true })).toBeVisible();

      // Return to Home -> create Tree 2 with a different name and unlock date
      await pageA.goto('/');
      await expect(pageA.getByRole('heading', { name: 'Cây của tôi' })).toBeVisible();
      await expect(pageA.getByRole('link', { name: /Bảo Khang/ })).toBeVisible();

      await pageA.getByRole('button', { name: 'Tạo cây thông của bạn' }).click();
      const form2 = pageA.getByRole('dialog');
      await form2.getByLabel('Tên của bạn').fill('Minh Anh');
      await form2.getByLabel('Ngày mở thư').fill(date2);
      await form2.getByRole('button', { name: 'Tạo link' }).click();

      const ready2 = pageA.getByRole('dialog');
      await expect(ready2.getByText('Cây đã sẵn sàng')).toBeVisible();
      const inviteUrl2 = await ready2.getByLabel('Link mời · gửi cho mọi người').inputValue();
      const slug2 = inviteUrl2.split('/cay/')[1];
      expect(slug2).toBeTruthy();
      expect(slug2).not.toBe(slug1);

      await ready2.getByRole('button', { name: 'Xem cây của tôi' }).click();
      await expect(pageA).toHaveURL(new RegExp(`/cay/${slug2}$`));
      await expect(pageA.getByText('Cây của bạn', { exact: true })).toBeVisible();

      // Return to Home -> "Cây của tôi" shows BOTH Trees with names & formatted unlock dates
      await pageA.goto('/');
      const myTreesHeading = pageA.getByRole('heading', { level: 2, name: 'Cây của tôi' });
      await expect(myTreesHeading).toBeVisible();

      const myTreesSection = pageA.getByRole('region', { name: 'Cây của tôi' });
      await expect(myTreesSection).toBeVisible();

      const link1 = myTreesSection.getByRole('link', { name: /Cây thông của Bảo Khang/ });
      const link2 = myTreesSection.getByRole('link', { name: /Cây thông của Minh Anh/ });
      await expect(link1).toBeVisible();
      await expect(link2).toBeVisible();
      await expect(link1).toHaveAttribute('href', `/cay/${slug1}`);
      await expect(link2).toHaveAttribute('href', `/cay/${slug2}`);
      await expect(link1).toContainText(`Mở ngày ${formatUnlockDateVi(date1)}`);
      await expect(link2).toContainText(`Mở ngày ${formatUnlockDateVi(date2)}`);

      // Variant A visual & accessibility checks: crimson heading, Fraunces/Nunito, >=16px text, >=44px touch targets
      const headingStyle = await myTreesHeading.evaluate((el) => {
        const s = window.getComputedStyle(el);
        return { color: s.color, fontFamily: s.fontFamily, fontSize: parseFloat(s.fontSize) };
      });
      expect(headingStyle.color).toBe('rgb(196, 30, 46)');
      expect(headingStyle.fontFamily.toLowerCase()).toContain('fraunces');
      expect(headingStyle.fontSize).toBeGreaterThanOrEqual(16);

      const link1Box = await link1.boundingBox();
      expect(link1Box).not.toBeNull();
      expect(link1Box!.height).toBeGreaterThanOrEqual(44);

      const minFontSizePx = await myTreesSection.evaluate((section) => {
        const texts = Array.from(section.querySelectorAll('h2, a, span, p'));
        return Math.min(
          ...texts
            .filter((el) => (el.textContent ?? '').trim().length > 0)
            .map((el) => parseFloat(window.getComputedStyle(el).fontSize)),
        );
      });
      expect(minFontSizePx).toBeGreaterThanOrEqual(16);

      // Must NOT rely on or write to localStorage
      const localStorageKeys = await pageA.evaluate(() => Object.keys(window.localStorage));
      expect(localStorageKeys).toEqual([]);

      // Clicking Tree 1 opens /cay/<slug1> in Owner view
      await link1.click();
      await expect(pageA).toHaveURL(new RegExp(`/cay/${slug1}$`));
      await expect(pageA.getByText('Cây của bạn', { exact: true })).toBeVisible();
      await expect(pageA.getByTestId('tree-status-pill')).toBeVisible();

      // Navigating back to Home via browser Back still lists both Trees; clicking Tree 2 opens /cay/<slug2>
      await pageA.goBack();
      await expect(pageA).toHaveURL(/\/$/);
      await expect(myTreesSection.getByRole('link', { name: /Cây thông của Minh Anh/ })).toBeVisible();
      await myTreesSection.getByRole('link', { name: /Cây thông của Minh Anh/ }).click();
      await expect(pageA).toHaveURL(new RegExp(`/cay/${slug2}$`));
      await expect(pageA.getByText('Cây của bạn', { exact: true })).toBeVisible();

      // Session B (separate isolated browser session) visits Home -> sees NO "Cây của tôi" and neither Tree
      const pageB = sessionB.page;
      await pageB.goto('/');
      await expect(pageB.locator('canvas[role="img"]')).toBeVisible();
      await expect(pageB.getByRole('heading', { level: 1, name: 'Merry Christmas' })).toBeVisible();
      await expect(pageB.getByRole('heading', { name: 'Cây của tôi' })).toHaveCount(0);
      await expect(pageB.getByText('Bảo Khang')).toHaveCount(0);
      await expect(pageB.getByText('Minh Anh')).toHaveCount(0);

      expect(errorsA).toEqual([]);
      expect(errorsB).toEqual([]);
    } finally {
      await Promise.all([sessionA.close(), sessionB.close()]);
    }
  });
});
