import { describe, expect, it } from 'vitest';
import { isLegacyLetterPath, parseAppRoute } from '../../src/lib/appRoute';

describe('src/lib/appRoute', () => {
  it('parses Home and Tree routes cleanly', () => {
    expect(parseAppRoute('/')).toEqual({
      route: { kind: 'home' },
      shouldRedirectToHome: false,
    });

    expect(parseAppRoute('/cay/aB12_cD34-eF5678')).toEqual({
      route: { kind: 'tree', slug: 'aB12_cD34-eF5678' },
      shouldRedirectToHome: false,
    });

    expect(parseAppRoute('/cay/aB12_cD34-eF5678/')).toEqual({
      route: { kind: 'tree', slug: 'aB12_cD34-eF5678' },
      shouldRedirectToHome: false,
    });
  });

  it('flags all legacy /thu and /thu/* paths to redirect to Home without matching unrelated prefixes', () => {
    for (const legacyPath of [
      '/thu',
      '/thu/',
      '/thu/bat-ky',
      '/thu/sample-velvet-01',
      '/thu/a/b/c',
    ]) {
      expect(isLegacyLetterPath(legacyPath)).toBe(true);
      expect(parseAppRoute(legacyPath)).toEqual({
        route: { kind: 'home' },
        shouldRedirectToHome: true,
      });
    }

    for (const nonLegacyPath of ['/', '/cay/thu-slug-1234', '/thuc-don', '/other']) {
      expect(isLegacyLetterPath(nonLegacyPath)).toBe(false);
    }
  });
});
