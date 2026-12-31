// Zero-dependency Supabase PostgREST helper for Cloudflare Workers/Pages Functions
// Requires env.SUPABASE_URL and env.SUPABASE_SERVICE_ROLE_KEY (set via wrangler secret put)

export function isSupabaseConfigured(env) {
  return Boolean(env && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
}

export async function supabaseRequest(env, path, options = {}) {
  const baseUrl = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceKey = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!baseUrl || !serviceKey) {
    throw new Error('SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi pada environment.');
  }

  const headers = {
    apikey: serviceKey,
    ...(serviceKey.startsWith('eyJ') ? { Authorization: `Bearer ${serviceKey}` } : {}),
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  const res = await fetch(`${baseUrl}/rest/v1/${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!res.ok) {
    const msg = (data && (data.message || data.error_description || data.error)) || `Supabase HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}
