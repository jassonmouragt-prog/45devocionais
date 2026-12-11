// POST /api/complete — marca um dia como concluído.
// Header: Authorization: Bearer <token>
// Body: { "day": 3 }
// Regra: só é possível concluir o próximo dia em ordem —
// day deve ser igual a max(completed) + 1 (ou 1, se nenhum dia concluído).
// Fora de ordem: 403 { "ok": false, "error": "out_of_order" }
// Sucesso: { "ok": true, "completed": [1, 2, 3] }

import {
  getSql, getToken, findSession, getCompleted, json, serverError,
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

    const day = req.body?.day;
    if (!Number.isInteger(day) || day < 1 || day > 45) {
      return json(res, 400, { ok: false, error: 'invalid_day' });
    }

    const completed = await getCompleted(sql, session.buyer_phone);
    const nextDay = completed.length === 0 ? 1 : Math.max(...completed) + 1;

    if (day !== nextDay) {
      return json(res, 403, { ok: false, error: 'out_of_order' });
    }

    await sql`
      INSERT INTO progress (buyer_phone, day)
      VALUES (${session.buyer_phone}, ${day})
      ON CONFLICT DO NOTHING
    `;

    const updated = await getCompleted(sql, session.buyer_phone);
    return json(res, 200, { ok: true, completed: updated });
  } catch (err) {
    return serverError(res, err);
  }
}
