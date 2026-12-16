import { retryPending } from './ai.js';
import { backupToR2 } from './backup.js';

// Expired sessions and old login attempts are never read again; drop them daily.
export async function cleanup(env, now = Date.now()) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM fin_sessions WHERE expires < ?').bind(now),
    env.DB.prepare('DELETE FROM fin_login_attempts WHERE at < ?').bind(now - 24 * 3600e3),
  ]);
}

export async function handleScheduled(event, env, ctx) {
  if (event.cron === '*/15 * * * *') await retryPending(env);
  if (event.cron === '0 2 * * *') {
    await backupToR2(env);
    await cleanup(env);
  }
}
