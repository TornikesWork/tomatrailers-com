import { it, expect } from 'vitest';
import { SELF } from 'cloudflare:test';

it('a "null" Origin on the main site is refused, not a server error', async () => {
  const r = await SELF.fetch('https://tomatrailers.com/api/anything', { method: 'POST', headers: { origin: 'null' } });
  expect(r.status).toBe(403);
});
