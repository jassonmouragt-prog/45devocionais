// POST /api/restart — recomeça o propósito do zero.
// Header: Authorization: Bearer <token>
// Apaga todo o progresso da compradora logada.
// Sucesso: { "ok": true, "completed": [] }

import {
  getSql, getToken, findSession, json, serverError,
} from '../lib/db.js';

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
    if (!session || session.is_admin || !session.buyer_phone) {
      return json(res, 401, { ok: false, error: 'unauthorized' });
    }

    await sql`
      DELETE FROM progress WHERE buyer_phone = ${session.buyer_phone}
    `;

    return json(res, 200, { ok: true, completed: [] });
  } catch (err) {
    return serverError(res, err);
  }
}
