// POST /api/webhook/cakto — confirma uma compra aprovada e libera o WhatsApp.
// A assinatura HMAC usa o corpo cru; não reserializar o JSON antes de validar.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { getSql, isValidPhone, json, normalizePhone, serverError } from './db.js';

// A oferta está em R$26 e o checkout exibe R$0,99 de taxa ao comprador.
// Dependendo da representação usada pela Cakto no evento, `amount` pode trazer
// o valor da oferta ou o total cobrado. Aceitamos somente esses dois valores.
const EXPECTED_AMOUNT_CENTS = new Set([2600, 2699]);
const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

function safeEqual(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  return left.length === right.length && timingSafeEqual(left, right);
}

function hasValidSignature(rawBody, timestamp, signature, secret) {
  const sentAt = Number(timestamp);
  if (!rawBody || !Number.isFinite(sentAt)) return false;
  if (Math.abs(Date.now() / 1000 - sentAt) > SIGNATURE_TOLERANCE_SECONDS) return false;

  const expected = `v1=${createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest('hex')}`;

  return String(signature ?? '')
    .split(',')
    .map((value) => value.trim())
    .some((value) => safeEqual(value, expected));
}

function normalizeBrazilianPhone(value) {
  let phone = normalizePhone(value);
  if ((phone.length === 12 || phone.length === 13) && phone.startsWith('55')) {
    phone = phone.slice(2);
  }
  return phone;
}

function toCents(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return json(res, 405, { success: false, error: 'method_not_allowed' });
  }

  const secret = process.env.CAKTO_WEBHOOK_SECRET?.trim();
  if (!secret) {
    console.error('[cakto webhook] CAKTO_WEBHOOK_SECRET ausente');
    return json(res, 503, { success: false, error: 'webhook_not_configured' });
  }

  const timestamp = req.headers?.['x-cakto-timestamp'];
  const signature = req.headers?.['x-cakto-signature'];
  if (!hasValidSignature(req.rawBody, timestamp, signature, secret)) {
    console.warn('[cakto webhook] assinatura inválida');
    return json(res, 401, { success: false, error: 'invalid_signature' });
  }

  const payload = req.body && typeof req.body === 'object' ? req.body : {};
  if (!safeEqual(payload.secret, secret)) {
    console.warn('[cakto webhook] secret do corpo inválido');
    return json(res, 401, { success: false, error: 'invalid_secret' });
  }

  if (payload.event !== 'purchase_approved') {
    return json(res, 200, { success: true, ignored: 'event' });
  }

  const purchases = Array.isArray(payload.data) ? payload.data : [payload.data];
  let sql;
  try {
    sql = getSql();
  } catch (err) {
    return serverError(res, err);
  }

  let released = 0;
  let ignored = 0;

  try {
    for (const purchase of purchases) {
      if (!purchase || typeof purchase !== 'object') {
        ignored += 1;
        continue;
      }

      const orderId = String(purchase.id ?? '').trim();
      const reference = String(purchase.refId ?? orderId).trim();
      const amountCents = toCents(purchase.amount);
      const currency = String(purchase.currency ?? '').toUpperCase();
      const status = String(purchase.status ?? '').toLowerCase();
      const phone = normalizeBrazilianPhone(purchase.customer?.phone);

      // O teste oficial da Cakto usa R$5. Ignorá-lo evita criar cliente de teste
      // no banco de produção e também bloqueia qualquer produto de outro valor.
      if (
        !orderId ||
        status !== 'paid' ||
        currency !== 'BRL' ||
        !EXPECTED_AMOUNT_CENTS.has(amountCents) ||
        !isValidPhone(phone)
      ) {
        ignored += 1;
        continue;
      }

      const transactionId = `cakto:${orderId}`;
      const name = String(purchase.customer?.name ?? '').trim() || null;
      const paymentMethod = String(purchase.paymentMethod ?? '').trim() || null;

      await sql`
        INSERT INTO buyers (phone, name, paused, created_at, released_at)
        VALUES (${phone}, ${name}, false, now(), now())
        ON CONFLICT (phone) DO UPDATE
        SET paused = false,
            name = COALESCE(NULLIF(EXCLUDED.name, ''), buyers.name),
            released_at = COALESCE(buyers.released_at, now())
      `;

      const result = await sql`
        INSERT INTO access_releases (
          phone, order_nsu, transaction_nsu, invoice_slug,
          amount_cents, paid_amount_cents, capture_method, source
        )
        VALUES (
          ${phone}, ${reference}, ${transactionId}, ${orderId},
          ${amountCents}, ${amountCents}, ${paymentMethod}, 'cakto_webhook'
        )
        ON CONFLICT (transaction_nsu) DO NOTHING
        RETURNING id
      `;

      if (result.length) released += 1;
    }

    console.log('[cakto webhook] processamento concluído', { released, ignored });
    return json(res, 200, { success: true, released, ignored });
  } catch (err) {
    return serverError(res, err);
  }
}
