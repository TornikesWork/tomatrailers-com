export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
export const bad = (msg, status = 400, extra = {}) => json({ error: msg, ...extra }, status);
export async function readJson(req) {
  try {
    const b = await req.json();
    return b && typeof b === 'object' ? b : null;
  } catch {
    return null;
  }
}
