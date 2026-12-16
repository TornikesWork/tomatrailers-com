import { retryPending } from './ai.js';
import { backupToR2 } from './backup.js';

export async function handleScheduled(event, env, ctx) {
  if (event.cron === '*/15 * * * *') await retryPending(env);
  if (event.cron === '0 2 * * *') await backupToR2(env);
}
