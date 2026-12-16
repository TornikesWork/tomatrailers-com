import { bad } from './http.js';
import { requireUser, requireRole } from './auth.js';
import { routes as userRoutes } from './users.js';
import { routes as rateRoutes } from './rates.js';
import { routes as ledgerRoutes } from './ledger.js';
import { routes as documentRoutes } from './documents.js';
import { routes as aiRoutes } from './ai.js';
import { routes as reportRoutes } from './reports.js';
import { routes as purchaseRoutes } from './purchases.js';
import { routes as saleRoutes } from './sales.js';
import { routes as rentalRoutes } from './rentals.js';
import { routes as intakeRoutes } from './intake.js';
import { routes as payrollRoutes } from './payroll.js';
import { routes as recurringRoutes } from './recurring.js';
import { routes as searchRoutes } from './search.js';
import { routes as bankRoutes } from './bank.js';
import { routes as productionRoutes } from './production.js';
import { routes as confirmRoutes } from './confirm.js';
import { routes as listingRoutes } from './listing.js';
import { routes as backupRoutes } from './backup.js';
import { routes as insightRoutes } from './insights.js';
import { routes as reminderRoutes } from './reminders.js';

const ROUTES = [userRoutes, rateRoutes, ledgerRoutes, documentRoutes, aiRoutes, confirmRoutes, backupRoutes, insightRoutes, listingRoutes, reportRoutes, purchaseRoutes, saleRoutes, rentalRoutes, intakeRoutes, payrollRoutes, recurringRoutes, searchRoutes, bankRoutes, productionRoutes, reminderRoutes].flat().map((r) => ({
  ...r,
  re: new RegExp('^/api/fin' + r.path.replace(/:(\w+)/g, '(?<$1>[\\w-]+)') + '$'),
}));

export async function handleFinance(req, env, ctx) {
  const p = new URL(req.url).pathname;
  let pathMatched = false;
  for (const r of ROUTES) {
    const m = p.match(r.re);
    if (!m) continue;
    pathMatched = true;
    if (r.method !== req.method) continue;
    const c = { req, env, ctx, params: m.groups || {}, user: null };
    if (!r.public) {
      c.user = await requireUser(req, env);
      if (!c.user) return bad('Unauthorized', 401);
      if (r.roles && !requireRole(c.user, ...r.roles)) return bad('Forbidden', 403);
    }
    try {
      return await r.handler(c);
    } catch (e) {
      if (e && e.status) return bad(e.message, e.status, e.extra || {});
      console.error('finance error', e);
      return bad('Server error', 500);
    }
  }
  return bad(pathMatched ? 'Method not allowed' : 'Not found', pathMatched ? 405 : 404);
}
