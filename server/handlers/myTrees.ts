import type { GetMyTreesResponse } from '../../shared/treeValidation.js';
import type { ApiStore, StoredTreeRecord } from '../db/store.js';
import { jsonResponse, type ApiRequest, type ApiResponse } from '../http.js';
import { getOwnerSecretsFromRequest, isValidOwnerSecret } from '../ownerCookies.js';
import { toPublicTreeSummary } from './trees.js';

const MISSING_STORE_MESSAGE =
  'Máy chủ chưa được cấu hình biến môi trường Supabase (SUPABASE_URL và SUPABASE_SERVICE_ROLE_KEY).';

export interface MyTreesHandlerContext {
  getStore: () => Promise<ApiStore | null> | ApiStore | null;
}

export async function handleGetMyTrees(
  req: ApiRequest,
  ctx: MyTreesHandlerContext,
): Promise<ApiResponse> {
  if (req.method !== 'GET') {
    return jsonResponse(
      405,
      { error: 'Phương thức không được hỗ trợ.' },
      { headers: { Allow: 'GET' } },
    );
  }

  const ownerSecrets = getOwnerSecretsFromRequest(req);
  if (ownerSecrets.size === 0) {
    const emptyBody: GetMyTreesResponse = { trees: [] };
    return jsonResponse(200, emptyBody, {
      cacheControl: 'no-store',
      headers: { Vary: 'Cookie' },
    });
  }

  const store = await ctx.getStore();
  if (!store) {
    return jsonResponse(
      503,
      { error: MISSING_STORE_MESSAGE },
      {
        cacheControl: 'no-store',
        headers: { Vary: 'Cookie' },
      },
    );
  }

  const slugs = Array.from(ownerSecrets.keys());
  const cookieOrder = new Map<string, number>();
  slugs.forEach((slug, index) => cookieOrder.set(slug, index));

  let records: StoredTreeRecord[];
  try {
    records = await store.getTreesBySlugs(slugs);
  } catch {
    return jsonResponse(
      500,
      { error: 'Không thể tải danh sách cây thông lúc này. Vui lòng thử lại sau.' },
      {
        cacheControl: 'no-store',
        headers: { Vary: 'Cookie' },
      },
    );
  }

  const verified = records.filter((record) =>
    isValidOwnerSecret(ownerSecrets.get(record.slug), record.ownerSecretHash),
  );

  verified.sort((a, b) => {
    const createdDiff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
    if (Number.isFinite(createdDiff) && createdDiff !== 0) {
      return createdDiff;
    }
    return (cookieOrder.get(a.slug) ?? 0) - (cookieOrder.get(b.slug) ?? 0);
  });

  const body: GetMyTreesResponse = {
    trees: verified.map(toPublicTreeSummary),
  };

  return jsonResponse(200, body, {
    cacheControl: 'no-store',
    headers: { Vary: 'Cookie' },
  });
}
