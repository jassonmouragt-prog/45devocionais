import login from '../../../api/login.js';
import progress from '../../../api/progress.js';
import complete from '../../../api/complete.js';
import restart from '../../../api/restart.js';
import adminLogin from '../../../api/admin/login.js';
import adminBuyers from '../../../api/admin/buyers.js';
import adminBuyerAction from '../../../api/admin/buyers/action.js';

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
]);

async function dispatch(request, context) {
  const { path } = await context.params;
  const handler = handlers.get(path.join('/'));

  if (!handler) {
    return Response.json({ ok: false, error: 'not_found' }, { status: 404 });
  }

  let body;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    body = await request.json().catch(() => undefined);
  }

  const req = {
    method: request.method,
    body,
    headers: Object.fromEntries(request.headers.entries()),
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
