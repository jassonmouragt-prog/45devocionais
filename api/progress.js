// GET /api/progress — devolve os dias concluídos da compradora logada.
// Header: Authorization: Bearer <token>
// Sucesso: { "ok": true, "completed": [1, 2, 3] }
// Sem token ou sessão inválida/expirada: 401 { "ok": false, "error": "unauthorized" }

import {
  getSql, getToken, findSession, getCompleted, json, serverError,
} from '../lib/db.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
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

    const completed = await getCompleted(sql, session.buyer_phone);
    return json(res, 200, { ok: true, completed });
  } catch (err) {
    return serverError(res, err);
  }
}
