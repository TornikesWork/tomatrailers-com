import { retryPending } from './ai.js';

export async function handleScheduled(event, env, ctx) {
  if (event.cron === '*/15 * * * *') await retryPending(env);
}
