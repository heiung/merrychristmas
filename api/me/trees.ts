import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleVercelApiRequest } from '../../server/adapters/vercel.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  await handleVercelApiRequest(req, res, { routePath: '/api/me/trees' });
}
