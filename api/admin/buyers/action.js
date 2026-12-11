// POST /api/admin/buyers/action — ações sobre uma compradora (somente admin).
// Header: Authorization: Bearer <adminToken>
// Body: { "phone": "11987654321", "action": "pause" | "unpause" | "reset" }
//
// - "pause":   pausa o acesso (paused=true) e apaga as sessões dela,
//              para ela perder o acesso imediatamente.
// - "unpause": libera o acesso novamente (paused=false).
// - "reset":   apaga todo o progresso dela (ela recomeça do Dia 1).
//
// Sucesso: { "ok": true }

import {
  getSql, getToken, findSession,
  normalizePhone, isValidPhone, json, serverError,
} from '../../../lib/db.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return json(res, 405, { ok: false, error: 'method_not_allowed' });
  }

  let sql;
  try {
    sql = getSql();
  } catch (err) {
    return serverError(res, err);
  }

  try {
    const session = await findSession(sql, getToken(req));
    if (!session || !session.is_admin) {
      return json(res, 401, { ok: false, error: 'unauthorized' });
    }

    const phone = normalizePhone(req.body?.phone);
    const action = req.body?.action;

    if (!isValidPhone(phone)) {
      return json(res, 400, { ok: false, error: 'invalid_phone' });
    }
    if (!['pause', 'unpause', 'reset'].includes(action)) {
      return json(res, 400, { ok: false, error: 'invalid_action' });
    }

    const buyers = await sql`SELECT phone FROM buyers WHERE phone = ${phone}`;
    if (!buyers[0]) {
      return json(res, 404, { ok: false, error: 'buyer_not_found' });
    }

    if (action === 'pause') {
      await sql`UPDATE buyers SET paused = true WHERE phone = ${phone}`;
      // Apaga as sessões dela: perde o acesso imediatamente.
      await sql`DELETE FROM sessions WHERE buyer_phone = ${phone}`;
    } else if (action === 'unpause') {
      await sql`UPDATE buyers SET paused = false WHERE phone = ${phone}`;
    } else if (action === 'reset') {
      await sql`DELETE FROM progress WHERE buyer_phone = ${phone}`;
    }

    return json(res, 200, { ok: true });
  } catch (err) {
    return serverError(res, err);
  }
}
