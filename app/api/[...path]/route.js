import login from '../../../api/login.js';
import progress from '../../../api/progress.js';
import complete from '../../../api/complete.js';
import restart from '../../../api/restart.js';
import adminLogin from '../../../api/admin/login.js';
import adminBuyers from '../../../api/admin/buyers.js';
import adminBuyerAction from '../../../api/admin/buyers/action.js';
import checkoutInfinitePay from '../../../api/checkout/infinitepay.js';
import webhookInfinitePay from '../../../api/webhook/infinitepay.js';
import webhookCakto from '../../../lib/cakto-webhook.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const handlers = new Map([
  ['login', login],
  ['progress', progress],
  ['complete', complete],
  ['restart', restart],
  ['admin/login', adminLogin],
  ['admin/buyers', adminBuyers],
  ['admin/buyers/action', adminBuyerAction],
  ['checkout/infinitepay', checkoutInfinitePay],
  ['webhook/infinitepay', webhookInfinitePay],
  ['webhook/cakto', webhookCakto],
]);

async function dispatch(request, context) {
  const { path } = await context.params;
  const handler = handlers.get(path.join('/'));

  if (!handler) {
    return Response.json({ ok: false, error: 'not_found' }, { status: 404 });
  }

  let body;
  let rawBody = '';
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    rawBody = await request.text().catch(() => '');
    if (rawBody) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = undefined;
      }
    }
  }

  const url = new URL(request.url);
  const query = Object.fromEntries(url.searchParams.entries());

  const req = {
    method: request.method,
    body,
    rawBody,
    headers: Object.fromEntries(request.headers.entries()),
    query,
    url: url.toString(),
    socket: { remoteAddress: null },
  };

  let status = 200;
  let payload;
  const res = {
    status(code) {
      status = code;
      return this;
    },
    json(value) {
      payload = value;
      return this;
    },
  };

  await handler(req, res);

  return Response.json(payload ?? { ok: false, error: 'internal_error' }, { status });
}

export const GET = dispatch;
export const POST = dispatch;
