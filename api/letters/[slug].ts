import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { SLUG_REGEX } from '../../shared/letterValidation';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(405).json({ error: 'Phương thức không được hỗ trợ.' });
  }

  const rawSlug = req.query.slug;
  const slug = typeof rawSlug === 'string' ? rawSlug.trim() : Array.isArray(rawSlug) ? rawSlug[0]?.trim() ?? '' : '';

  if (!SLUG_REGEX.test(slug)) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ error: 'Mã liên kết lá thư không hợp lệ.' });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({
      error:
        'Máy chủ chưa được cấu hình biến môi trường Supabase (SUPABASE_URL và SUPABASE_SERVICE_ROLE_KEY).',
    });
  }

  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await supabase
    .from('letters')
    .select('slug, sender, recipient, body, template, created_at')
    .eq('slug', slug)
    .maybeSingle();

  if (error) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(500).json({ error: 'Không thể tải lá thư lúc này. Vui lòng thử lại sau.' });
  }

  if (!data) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(404).json({ error: 'Không tìm thấy lá thư này.' });
  }

  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
  return res.status(200).json({ letter: data });
}
