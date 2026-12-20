export type AppRoute =
  | { kind: 'home' }
  | { kind: 'tree'; slug: string };

export interface ParsedAppRoute {
  route: AppRoute;
  shouldRedirectToHome: boolean;
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function isLegacyLetterPath(pathname: string): boolean {
  return pathname === '/thu' || pathname.startsWith('/thu/');
}

export function parseAppRoute(pathname: string): ParsedAppRoute {
  const treeMatch = /^\/cay\/([^/]+)\/?$/.exec(pathname);
  if (treeMatch) {
    return {
      route: { kind: 'tree', slug: decodePathSegment(treeMatch[1]) },
      shouldRedirectToHome: false,
    };
  }

  if (isLegacyLetterPath(pathname)) {
    return {
      route: { kind: 'home' },
      shouldRedirectToHome: true,
    };
  }

  return {
    route: { kind: 'home' },
    shouldRedirectToHome: false,
  };
}
