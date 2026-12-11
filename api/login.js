// POST /api/login — login da compradora com o número de WhatsApp.
// Body: { "phone": "11987654321" }
// Sucesso:  { "ok": true, "token": "...", "phone": "11987654321", "completed": [1, 2] }
// Número não liberado ou pausado: 401 { "ok": false, "error": "not_released" }
//   (a mesma mensagem nos dois casos, para não revelar o motivo)
// 5 falhas em 15 min: 429 { "ok": false, "error": "too_many_attempts" }

import { randomBytes } from 'node:crypto';
import {
  getSql, getClientIp, isRateLimited, recordAttempt,
  normalizePhone, isValidPhone, getCompleted, sha256, json, serverError,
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
    const phone = normalizePhone(req.body?.phone);
    const ip = getClientIp(req);

    if (!isValidPhone(phone)) {
      return json(res, 400, { ok: false, error: 'invalid_phone' });
    }

    // Bloqueio por tentativas falhas (força bruta).
    if (await isRateLimited(sql, phone)) {
      return json(res, 429, { ok: false, error: 'too_many_attempts' });
    }

    const buyers = await sql`
      SELECT phone, paused FROM buyers WHERE phone = ${phone}
    `;
    const buyer = buyers[0];

    // Não liberada OU pausada: mesma resposta, sem revelar o motivo.
    if (!buyer || buyer.paused) {
      await recordAttempt(sql, phone, false, ip);
      return json(res, 401, { ok: false, error: 'not_released' });
    }

    // Cria a sessão: token aleatório de 32 bytes em hex, guardamos só o hash.
    const token = randomBytes(32).toString('hex');
    await sql`
      INSERT INTO sessions (token_hash, buyer_phone, is_admin, expires_at)
      VALUES (${sha256(token)}, ${phone}, false, now() + interval '30 days')
    `;
    await recordAttempt(sql, phone, true, ip);

    const completed = await getCompleted(sql, phone);
    return json(res, 200, { ok: true, token, phone, completed });
  } catch (err) {
    return serverError(res, err);
  }
}
