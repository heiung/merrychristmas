import { describe, expect, it } from 'vitest';
import {
  OWNER_SECRET_REGEX,
  sanitizeTreeMultiline,
  sanitizeTreeSingleLine,
  TREE_LIMITS,
  TREE_SLUG_REGEX,
  validateCreateTreeInput,
} from '../../shared/treeValidation';

describe('shared/treeValidation', () => {
  const fixedNow = new Date('2026-12-20T05:00:00.000Z'); // 2026-12-20 12:00 Asia/Ho_Chi_Minh

  it('accepts valid input, normalizes NFC Vietnamese, strips control chars & angle brackets, and computes unlockAt', () => {
    const decomposedName = 'Ba\u0309o Kha\u0301ng';
    const result = validateCreateTreeInput(
      {
        ownerName: `  <b>${decomposedName}</b>  `,
        greeting: 'Chúc mọi người\r\nGiáng sinh ữ ỡ ặ ẫ <script>vui vẻ</script>!\u0000',
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
      },
      fixedNow,
    );

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        ownerName: 'bBảo Kháng/b',
        greeting: 'Chúc mọi người\nGiáng sinh ữ ỡ ặ ẫ scriptvui vẻ/script!',
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
        unlockAt: '2026-12-24T17:00:00.000Z',
      });
    }
  });

  it('allows omitted or empty greeting', () => {
    const omitted = validateCreateTreeInput(
      {
        ownerName: 'Duy',
        unlockDate: '2026-12-25',
        timeZone: 'America/New_York',
      },
      fixedNow,
    );

    expect(omitted.success).toBe(true);
    if (omitted.success) {
      expect(omitted.data.greeting).toBe('');
      expect(omitted.data.unlockAt).toBe('2026-12-25T05:00:00.000Z');
    }
  });

  it('rejects empty, whitespace-only, angle-bracket-only, or >60 char ownerName with Vietnamese messages', () => {
    const empty = validateCreateTreeInput(
      { ownerName: '   ', unlockDate: '2026-12-25', timeZone: 'Asia/Ho_Chi_Minh' },
      fixedNow,
    );
    expect(empty.success).toBe(false);
    if (!empty.success) {
      expect(empty.error).toBe('Vui lòng nhập tên của bạn.');
      expect(empty.fieldErrors.ownerName).toEqual(['Vui lòng nhập tên của bạn.']);
    }

    const bracketsOnly = validateCreateTreeInput(
      { ownerName: '<><>', unlockDate: '2026-12-25', timeZone: 'Asia/Ho_Chi_Minh' },
      fixedNow,
    );
    expect(bracketsOnly.success).toBe(false);

    const tooLong = validateCreateTreeInput(
      {
        ownerName: 'A'.repeat(TREE_LIMITS.ownerNameMax + 1),
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
      },
      fixedNow,
    );
    expect(tooLong.success).toBe(false);
    if (!tooLong.success) {
      expect(tooLong.fieldErrors.ownerName?.[0]).toContain('60');
    }
  });

  it('rejects greeting longer than 300 characters', () => {
    const res = validateCreateTreeInput(
      {
        ownerName: 'Duy',
        greeting: 'x'.repeat(TREE_LIMITS.greetingMax + 1),
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
      },
      fixedNow,
    );
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.fieldErrors.greeting?.[0]).toContain('300');
    }
  });

  it('rejects invalid timezone and past/today/>1yr/nonexistent unlockDate with Vietnamese messages', () => {
    const badTz = validateCreateTreeInput(
      { ownerName: 'Duy', unlockDate: '2026-12-25', timeZone: 'Nowhere/Bogus' },
      fixedNow,
    );
    expect(badTz.success).toBe(false);
    if (!badTz.success) {
      expect(badTz.fieldErrors.timeZone?.[0]).toBe('Múi giờ không hợp lệ.');
    }

    const today = validateCreateTreeInput(
      { ownerName: 'Duy', unlockDate: '2026-12-20', timeZone: 'Asia/Ho_Chi_Minh' },
      fixedNow,
    );
    expect(today.success).toBe(false);
    if (!today.success) {
      expect(today.fieldErrors.unlockDate?.[0]).toBe('Ngày mở phải ở tương lai.');
    }

    const tooFar = validateCreateTreeInput(
      { ownerName: 'Duy', unlockDate: '2027-12-21', timeZone: 'Asia/Ho_Chi_Minh' },
      fixedNow,
    );
    expect(tooFar.success).toBe(false);
    if (!tooFar.success) {
      expect(tooFar.fieldErrors.unlockDate?.[0]).toBe('Ngày mở tối đa trong vòng 1 năm.');
    }

    const feb30 = validateCreateTreeInput(
      { ownerName: 'Duy', unlockDate: '2027-02-30', timeZone: 'Asia/Ho_Chi_Minh' },
      fixedNow,
    );
    expect(feb30.success).toBe(false);
    if (!feb30.success) {
      expect(feb30.fieldErrors.unlockDate?.[0]).toBe('Ngày mở không hợp lệ.');
    }
  });

  it('exposes clean sanitizers and slug/secret regex invariants', () => {
    expect(sanitizeTreeSingleLine('  A\u0007\nB  <C>  ')).toBe('A B C');
    expect(sanitizeTreeMultiline('Dòng 1  \r\n\r\n\r\n\r\nDòng 2\u0000<>')).toBe(
      'Dòng 1\n\n\nDòng 2',
    );
    expect(TREE_SLUG_REGEX.test('Ab12_cd34-EF5678')).toBe(true);
    expect(TREE_SLUG_REGEX.test('short')).toBe(false);
    expect(OWNER_SECRET_REGEX.test('A'.repeat(27))).toBe(true);
    expect(OWNER_SECRET_REGEX.test('too-short')).toBe(false);
  });
});
