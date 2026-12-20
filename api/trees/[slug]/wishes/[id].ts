import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleVercelApiRequest } from '../../../../server/adapters/vercel.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const rawSlug = req.query.slug;
  const slug =
    typeof rawSlug === 'string'
      ? rawSlug
      : Array.isArray(rawSlug)
        ? (rawSlug[0] ?? '')
        : '';

  const rawId = req.query.id;
  const id =
    typeof rawId === 'string'
      ? rawId
      : Array.isArray(rawId)
        ? (rawId[0] ?? '')
        : '';

  await handleVercelApiRequest(req, res, {
    routePath:
      slug && id
        ? `/api/trees/${encodeURIComponent(slug)}/wishes/${encodeURIComponent(id)}`
        : undefined,
  });
}
