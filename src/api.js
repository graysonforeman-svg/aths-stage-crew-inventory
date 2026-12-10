const TOKEN_KEY = 'atsc-token';
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
export const setToken = (t) => { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch {} };

export class ApiError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

export async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const t = getToken();
  if (t) headers.Authorization = `Bearer ${t}`;
  let res;
  try { res = await fetch(`/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError(0, 'You’re offline — check your connection and try again.'); }
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) throw new ApiError(res.status, (data && data.error) || 'Something went wrong.');
  return data;
}
