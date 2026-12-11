// POST /api/admin/login — login do administrador com PIN.
// Body: { "pin": "123456" }
// Sucesso: { "ok": true, "adminToken": "..." } (sessão admin, 12h)
// PIN errado: 401 { "ok": false, "error": "invalid_pin" }
// 5 falhas em 15 min: 429 { "ok": false, "error": "too_many_attempts" }
// Se ADMIN_PIN não estiver configurada na StayCloud: 500 com orientação.

import { randomBytes } from 'node:crypto';
import {
  getSql, getClientIp, isRateLimited, recordAttempt, sha256, json, serverError,
} from '../../lib/db.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return json(res, 405, { ok: false, error: 'method_not_allowed' });
  }

  const adminPin = process.env.ADMIN_PIN;
  if (!adminPin) {
    return json(res, 500, {
      ok: false,
      error: 'admin_pin_not_configured',
      message: 'Configure a variável de ambiente ADMIN_PIN no painel da StayCloud e faça um novo deploy.',
    });
  }

  let sql;
  try {
    sql = getSql();
  } catch (err) {
    return serverError(res, err);
  }

  try {
    const ip = getClientIp(req);

    if (await isRateLimited(sql, 'admin')) {
      return json(res, 429, { ok: false, error: 'too_many_attempts' });
    }

    if (String(req.body?.pin ?? '') !== adminPin) {
      await recordAttempt(sql, 'admin', false, ip);
      return json(res, 401, { ok: false, error: 'invalid_pin' });
    }

    const adminToken = randomBytes(32).toString('hex');
    await sql`
      INSERT INTO sessions (token_hash, buyer_phone, is_admin, expires_at)
      VALUES (${sha256(adminToken)}, NULL, true, now() + interval '12 hours')
    `;
    await recordAttempt(sql, 'admin', true, ip);

    return json(res, 200, { ok: true, adminToken });
  } catch (err) {
    return serverError(res, err);
  }
}
