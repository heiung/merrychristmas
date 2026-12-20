import { describe, expect, it } from 'vitest';
import {
  countUnicodeChars,
  TREE_LIMITS,
  validateCreateWishInput,
} from '../../shared/treeValidation';

describe('shared/treeValidation — wish validation', () => {
  it('accepts a valid named wish, normalizes NFC Vietnamese, and strips control chars & angle brackets', () => {
    const decomposedName = 'Minh A\u0301nh';
    const result = validateCreateWishInput({
      guestName: `  <b>${decomposedName}</b>  `,
      anonymous: false,
      body: 'Chúc Giáng sinh\r\nữ ỡ ặ ẫ <script>an lành</script>!\u0000 🎄',
      template: 'velvet-red',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        guestName: 'bMinh Ánh/b',
        body: 'Chúc Giáng sinh\nữ ỡ ặ ẫ scriptan lành/script! 🎄',
        template: 'velvet-red',
      });
    }
  });

  it('clears guestName to null when anonymous is true even if a name was supplied', () => {
    const withTypedName = validateCreateWishInput({
      guestName: 'Minh Anh',
      anonymous: true,
      body: 'Gửi tặng bạn chút ấm áp mùa đông.',
      template: 'snowfall',
    });

    expect(withTypedName.success).toBe(true);
    if (withTypedName.success) {
      expect(withTypedName.data.guestName).toBeNull();
    }

    // Direct API call sending guestName: null without explicit anonymous flag is also anonymous
    const withNullName = validateCreateWishInput({
      guestName: null,
      body: 'Một lời chúc bí mật.',
      template: 'kraft',
    });

    expect(withNullName.success).toBe(true);
    if (withNullName.success) {
      expect(withNullName.data.guestName).toBeNull();
    }
  });

  it('rejects missing or blank guestName when not anonymous with exact spec copy', () => {
    const emptyName = validateCreateWishInput({
      guestName: '   ',
      anonymous: false,
      body: 'Chúc Giáng sinh vui vẻ!',
      template: 'ivory-gold',
    });
    expect(emptyName.success).toBe(false);
    if (!emptyName.success) {
      expect(emptyName.error).toBe('Nhập tên hoặc chọn ẩn danh nhé.');
      expect(emptyName.fieldErrors.guestName).toEqual(['Nhập tên hoặc chọn ẩn danh nhé.']);
    }

    const nullWhenExplicitlyNotAnon = validateCreateWishInput({
      guestName: null,
      anonymous: false,
      body: 'Chúc Giáng sinh vui vẻ!',
      template: 'ivory-gold',
    });
    expect(nullWhenExplicitlyNotAnon.success).toBe(false);
    if (!nullWhenExplicitlyNotAnon.success) {
      expect(nullWhenExplicitlyNotAnon.error).toBe('Nhập tên hoặc chọn ẩn danh nhé.');
    }

    const omittedNameWithoutAnon = validateCreateWishInput({
      body: 'Chúc Giáng sinh vui vẻ!',
      template: 'ivory-gold',
    });
    expect(omittedNameWithoutAnon.success).toBe(false);
    if (!omittedNameWithoutAnon.success) {
      expect(omittedNameWithoutAnon.error).toBe('Nhập tên hoặc chọn ẩn danh nhé.');
    }

    const bracketsOnlyName = validateCreateWishInput({
      guestName: '<><>',
      anonymous: false,
      body: 'Chúc Giáng sinh vui vẻ!',
      template: 'ivory-gold',
    });
    expect(bracketsOnlyName.success).toBe(false);
    if (!bracketsOnlyName.success) {
      expect(bracketsOnlyName.error).toBe('Nhập tên hoặc chọn ẩn danh nhé.');
    }
  });

  it('rejects guestName exceeding 60 Unicode characters while accepting exactly 60 with emoji', () => {
    const exact60 = 'ữ'.repeat(58) + '🎄✨';
    expect(countUnicodeChars(exact60)).toBe(60);
    const ok = validateCreateWishInput({
      guestName: exact60,
      anonymous: false,
      body: 'Chúc bạn vui vẻ!',
      template: 'forest-green',
    });
    expect(ok.success).toBe(true);

    const over60 = 'ữ'.repeat(59) + '🎄✨';
    expect(countUnicodeChars(over60)).toBe(61);
    const bad = validateCreateWishInput({
      guestName: over60,
      anonymous: false,
      body: 'Chúc bạn vui vẻ!',
      template: 'forest-green',
    });
    expect(bad.success).toBe(false);
    if (!bad.success) {
      expect(bad.fieldErrors.guestName?.[0]).toContain(String(TREE_LIMITS.guestNameMax));
    }
  });

  it('rejects empty wish body with exact spec copy', () => {
    const emptyBody = validateCreateWishInput({
      guestName: 'Lan',
      anonymous: false,
      body: '   \n\t  ',
      template: 'parchment',
    });
    expect(emptyBody.success).toBe(false);
    if (!emptyBody.success) {
      expect(emptyBody.error).toBe('Viết đôi dòng lời chúc trước đã.');
      expect(emptyBody.fieldErrors.body).toEqual(['Viết đôi dòng lời chúc trước đã.']);
    }

    const bracketsOnlyBody = validateCreateWishInput({
      guestName: 'Lan',
      anonymous: false,
      body: '<<<>>>',
      template: 'parchment',
    });
    expect(bracketsOnlyBody.success).toBe(false);
    if (!bracketsOnlyBody.success) {
      expect(bracketsOnlyBody.error).toBe('Viết đôi dòng lời chúc trước đã.');
    }
  });

  it('accepts exactly 5000 Unicode characters of Vietnamese with diacritics and emoji, and rejects 5001', () => {
    // Mix Vietnamese diacritics (ữ ỡ ặ ẫ) and surrogate-pair astral emoji (🎄 🎉 ❄️ -> 🎄🎉 are 1 code point each)
    const unit = 'Chúc Giáng sinh ữ ỡ ặ ẫ 🎄🎉 ';
    const unitLen = countUnicodeChars(unit);
    const repeats = Math.floor(5000 / unitLen);
    const remainder = 5000 - repeats * unitLen;
    const exact5000 = `${unit.repeat(repeats)}${'ữ'.repeat(remainder)}`;

    expect(countUnicodeChars(exact5000)).toBe(5000);
    // Notice UTF-16 .length is > 5000 because astral emoji take 2 UTF-16 code units each!
    expect(exact5000.length).toBeGreaterThan(5000);

    const accepted = validateCreateWishInput({
      guestName: 'Bảo Khang',
      anonymous: false,
      body: exact5000,
      template: 'kraft',
    });
    expect(accepted.success).toBe(true);
    if (accepted.success) {
      expect(countUnicodeChars(accepted.data.body)).toBe(5000);
    }

    const tooLong5001 = `${exact5000}🎄`;
    expect(countUnicodeChars(tooLong5001)).toBe(5001);
    const rejected = validateCreateWishInput({
      guestName: 'Bảo Khang',
      anonymous: false,
      body: tooLong5001,
      template: 'kraft',
    });
    expect(rejected.success).toBe(false);
    if (!rejected.success) {
      expect(rejected.fieldErrors.body?.[0]).toContain(String(TREE_LIMITS.wishBodyMax));
    }
  });

  it('rejects invalid template IDs', () => {
    const result = validateCreateWishInput({
      guestName: 'An',
      anonymous: false,
      body: 'Chúc Giáng sinh!',
      template: 'neon-pink',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.fieldErrors.template?.[0]).toContain('Mẫu giấy');
    }
  });
});
