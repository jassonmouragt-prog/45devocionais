// Helper compartilhado pelas funções da API.
// Nenhum segredo fica neste arquivo: a conexão usa process.env.DATABASE_URL
// e o PIN do admin usa process.env.ADMIN_PIN (configurados na StayCloud).

import { neon } from '@neondatabase/serverless';
import { createHash } from 'node:crypto';

let _sql = null;

/** Retorna o cliente SQL do Neon. Lança erro se DATABASE_URL não estiver configurada. */
export function getSql() {
  if (!_sql) {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL não configurada. Configure-a nas variáveis de ambiente da StayCloud.');
    }
    _sql = neon(process.env.DATABASE_URL);
  }
  return _sql;
}

/** Lê o token do header Authorization: Bearer <token>. Retorna null se ausente. */
export function getToken(req) {
  const auth = req.headers?.authorization || req.headers?.Authorization || '';
  if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice('Bearer '.length).trim();
  return token || null;
}

/** SHA-256 em hex. Usado para guardar apenas o hash dos tokens de sessão. */
export function sha256(str) {
  return createHash('sha256').update(str, 'utf8').digest('hex');
}

/** Normaliza um telefone para só dígitos (remove +, espaços, traços, parênteses). */
export function normalizePhone(phone) {
  return String(phone ?? '').replace(/\D/g, '');
}

/** Telefone válido: 10 ou 11 dígitos (DDD + número, com ou sem o 9). */
export function isValidPhone(phone) {
  const digits = normalizePhone(phone);
  return digits.length === 10 || digits.length === 11;
}

/** Resposta JSON padrão. */
export function json(res, status, body) {
  res.status(status).json(body);
}

/** Resposta de erro genérica, sem vazar detalhes internos ou segredos. */
export function serverError(res, err) {
  console.error(err);
  return json(res, 500, { ok: false, error: 'internal_error' });
}

/** Verifica se há 5+ tentativas falhas nos últimos 15 minutos para um identificador. */
export async function isRateLimited(sql, identifier) {
  const rows = await sql`
    SELECT COUNT(*)::int AS count
    FROM login_attempts
    WHERE identifier = ${identifier}
      AND success = false
      AND attempted_at > now() - interval '15 minutes'
  `;
  return rows[0].count >= 5;
}

/** Registra uma tentativa de login (sucesso ou falha) para rate limiting e auditoria. */
export async function recordAttempt(sql, identifier, success, ip) {
  await sql`
    INSERT INTO login_attempts (identifier, success, ip)
    VALUES (${identifier}, ${success}, ${ip ?? null})
  `;
}

/** Lê o IP do cliente a partir dos headers do proxy (ou do socket). */
export function getClientIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0].trim();
  return req.socket?.remoteAddress || null;
}

/** Busca uma sessão válida pelo token. Retorna a linha da sessão ou null. */
export async function findSession(sql, token) {
  if (!token) return null;
  const rows = await sql`
    SELECT token_hash, buyer_phone, is_admin, expires_at
    FROM sessions
    WHERE token_hash = ${sha256(token)}
      AND expires_at > now()
  `;
  return rows[0] || null;
}

/** Busca os dias concluídos de uma compradora, em ordem crescente. */
export async function getCompleted(sql, phone) {
  const rows = await sql`
    SELECT day FROM progress
    WHERE buyer_phone = ${phone}
    ORDER BY day ASC
  `;
  return rows.map((r) => r.day);
}
