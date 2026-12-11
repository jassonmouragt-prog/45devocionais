// /api/admin/buyers — gestão de compradoras (somente admin).
//
// GET  — lista todas as compradoras com completed_count (quantos dias
//        cada uma concluiu), ordenadas por data de cadastro.
//        Resposta: { "ok": true, "buyers": [ { "phone", "name", "paused",
//        "created_at", "released_at", "completed_count" }, ... ] }
//
// POST — libera (ou reativa) uma compradora.
//        Body: { "phone": "11987654321", "name": "Maria" }
//        Normaliza o telefone, valida 10–11 dígitos e insere ou reativa
//        (paused=false, released_at=agora).
//        Resposta: { "ok": true, "buyer": { "phone", "name", "paused",
//        "created_at", "released_at" } }
//
// Ambas exigem: Authorization: Bearer <adminToken>

import {
  getSql, getToken, findSession,
  normalizePhone, isValidPhone, json, serverError,
} from '../../lib/db.js';

async function requireAdmin(sql, req) {
  const session = await findSession(sql, getToken(req));
  if (!session || !session.is_admin) return null;
  return session;
}

export default async function handler(req, res) {
  let sql;
  try {
    sql = getSql();
  } catch (err) {
    return serverError(res, err);
  }

  try {
    const admin = await requireAdmin(sql, req);
    if (!admin) {
      return json(res, 401, { ok: false, error: 'unauthorized' });
    }

    if (req.method === 'GET') {
      const buyers = await sql`
        SELECT b.phone, b.name, b.paused, b.created_at, b.released_at,
               COUNT(p.day)::int AS completed_count
        FROM buyers b
        LEFT JOIN progress p ON p.buyer_phone = b.phone
        GROUP BY b.phone, b.name, b.paused, b.created_at, b.released_at
        ORDER BY b.created_at ASC
      `;
      return json(res, 200, { ok: true, buyers });
    }

    if (req.method === 'POST') {
      const phone = normalizePhone(req.body?.phone);
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : null;

      if (!isValidPhone(phone)) {
        return json(res, 400, { ok: false, error: 'invalid_phone' });
      }

      const rows = await sql`
        INSERT INTO buyers (phone, name, paused, released_at)
        VALUES (${phone}, ${name || null}, false, now())
        ON CONFLICT (phone) DO UPDATE
          SET name = COALESCE(EXCLUDED.name, buyers.name),
              paused = false,
              released_at = now()
        RETURNING phone, name, paused, created_at, released_at
      `;
      return json(res, 200, { ok: true, buyer: rows[0] });
    }

    return json(res, 405, { ok: false, error: 'method_not_allowed' });
  } catch (err) {
    return serverError(res, err);
  }
}
