import { describe, expect, it } from 'vitest';
import {
  createLetterSchema,
  isValidTemplateId,
  sanitizeBody,
  sanitizeSingleLine,
  SLUG_REGEX,
} from '../../shared/letterValidation';

describe('letterValidation', () => {
  describe('createLetterSchema', () => {
    it('accepts a valid Vietnamese letter and trims whitespace', () => {
      const result = createLetterSchema.safeParse({
        recipient: '  Minh   Anh  ',
        sender: ' Bảo Khang ',
        body: 'Chúc Giáng sinh an lành, ữ ỡ ặ ẫ!',
        template: 'velvet-red',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toEqual({
          recipient: 'Minh Anh',
          sender: 'Bảo Khang',
          body: 'Chúc Giáng sinh an lành, ữ ỡ ặ ẫ!',
          template: 'velvet-red',
        });
      }
    });

    it('normalizes NFD Vietnamese text to NFC and strips HTML angle brackets', () => {
      const decomposedName = 'Ba\u0309o Kha\u0301ng';
      const result = createLetterSchema.safeParse({
        recipient: '<b>Minh Anh</b>',
        sender: decomposedName,
        body: '<script>alert(1)</script>Chúc mừng Giáng sinh!\r\n\r\n\r\n\r\nHẹn gặp lại.',
        template: 'kraft',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.recipient).toBe('bMinh Anh/b');
        expect(result.data.sender).toBe('Bảo Kháng');
        expect(result.data.body).toBe('scriptalert(1)/scriptChúc mừng Giáng sinh!\n\n\nHẹn gặp lại.');
      }
    });

    it('rejects empty or angle-bracket-only required fields', () => {
      const result = createLetterSchema.safeParse({
        recipient: '   ',
        sender: '<><>',
        body: '\u0000\u0007   ',
        template: 'snowfall',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        const fieldErrors = result.error.flatten().fieldErrors;
        expect(fieldErrors.recipient?.length).toBeGreaterThan(0);
        expect(fieldErrors.sender?.length).toBeGreaterThan(0);
        expect(fieldErrors.body?.length).toBeGreaterThan(0);
      }
    });

    it('rejects an unsupported template id', () => {
      const result = createLetterSchema.safeParse({
        recipient: 'Lan',
        sender: 'Hùng',
        body: 'Giáng sinh vui vẻ!',
        template: 'neon-purple',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.flatten().fieldErrors.template?.length).toBeGreaterThan(0);
      }
    });

    it('accepts all 6 supported stationery templates', () => {
      const expectedTemplates = [
        'kraft',
        'ivory-gold',
        'snowfall',
        'velvet-red',
        'forest-green',
        'parchment',
      ];

      for (const template of expectedTemplates) {
        expect(isValidTemplateId(template)).toBe(true);
        const parsed = createLetterSchema.safeParse({
          recipient: 'An',
          sender: 'Bình',
          body: 'Chúc an lành.',
          template,
        });
        expect(parsed.success).toBe(true);
      }

      expect(isValidTemplateId('unknown')).toBe(false);
      expect(isValidTemplateId(123)).toBe(false);
    });
  });

  describe('sanitizers', () => {
    it('strips ASCII control chars and truncates single-line input to maxLen', () => {
      const raw = '  A\u0000B\t\nC  ' + 'x'.repeat(80);
      const sanitized = sanitizeSingleLine(raw, 60);

      expect(sanitized).toHaveLength(60);
      expect(sanitized.startsWith('A B C x')).toBe(true);
    });

    it('preserves line breaks in body while removing trailing spaces and control chars', () => {
      const raw = 'Dòng 1   \r\nDòng 2\u0000\rDòng 3\n\n\n\n\nDòng 4';
      expect(sanitizeBody(raw, 1000)).toBe('Dòng 1\nDòng 2\nDòng 3\n\n\nDòng 4');
    });

    it('truncates body at the 1000-character limit', () => {
      const longText = 'a'.repeat(1200);
      expect(sanitizeBody(longText, 1000)).toHaveLength(1000);
    });
  });

  describe('SLUG_REGEX', () => {
    it('matches valid 12-32 character base64url slugs and rejects malformed ones', () => {
      expect(SLUG_REGEX.test('sample-velvet-01')).toBe(true);
      expect(SLUG_REGEX.test('aB12_cD34-eF')).toBe(true);
      expect(SLUG_REGEX.test('a'.repeat(32))).toBe(true);

      expect(SLUG_REGEX.test('too-short')).toBe(false);
      expect(SLUG_REGEX.test('a'.repeat(33))).toBe(false);
      expect(SLUG_REGEX.test('bad/slug/path123')).toBe(false);
      expect(SLUG_REGEX.test('has spaces 12345')).toBe(false);
    });
  });
});
