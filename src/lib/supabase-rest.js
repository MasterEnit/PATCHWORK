const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export function isSupabaseConfigured() {
  return Boolean(supabaseUrl && supabaseKey && !supabaseUrl.includes('YOUR_PROJECT'));
}

export function requireSupabaseConfig() {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to the local env and GitHub Actions variables.');
  return { url: supabaseUrl.replace(/\/$/, ''), key: supabaseKey };
}

export async function submitMintRequest(request) {
  const { url, key } = requireSupabaseConfig();
  const response = await fetch(`${url}/functions/v1/submit-mint-request`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(request),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Mint request upload failed (${response.status}).`);
  return data;
}

export async function checkPublicMintReady() {
  const { url, key } = requireSupabaseConfig();
  const response = await fetch(`${url}/functions/v1/submit-mint-request`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ready) throw new Error(data.error || 'Shadownet public mint is not ready. No burn will be sent.');
  return true;
}

export async function recordPublicMint(request) {
  const { url, key } = requireSupabaseConfig();
  const response = await fetch(`${url}/functions/v1/record-public-mint`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(request),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Mint history update failed (${response.status}).`);
  return data;
}

export async function adminAuth(path, options = {}) {
  const { url, key } = requireSupabaseConfig();
  const response = await fetch(`${url}${path}`, {
    ...options,
    headers: { apikey: key, 'content-type': 'application/json', ...(options.headers || {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.message || data.error_description || data.error || `Supabase request failed (${response.status}).`);
  return data;
}

export function supabaseConfig() {
  return requireSupabaseConfig();
}
