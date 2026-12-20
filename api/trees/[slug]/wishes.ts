import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleVercelApiRequest } from '../../../server/adapters/vercel.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const rawSlug = req.query.slug;
  const slug =
    typeof rawSlug === 'string'
      ? rawSlug
      : Array.isArray(rawSlug)
        ? (rawSlug[0] ?? '')
        : '';

  await handleVercelApiRequest(req, res, {
    routePath: slug ? `/api/trees/${encodeURIComponent(slug)}/wishes` : undefined,
  });
}
