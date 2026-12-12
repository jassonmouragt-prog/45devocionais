// POST /api/webhook/infinitepay — confirma o pagamento e libera o acesso.
//
// A InfinitePay NÃO assina criptograficamente o webhook. Para não liberar
// acesso com base em uma requisição falsa, usamos duas verificações:
//   1. o segredo da URL (?token=...), configurado em INFINITEPAY_WEBHOOK_SECRET;
//   2. a confirmação em POST /payment_check, exigindo success:true e paid:true,
//      com valor igual ao pedido gravado no banco.
//
// O webhook pode ser reenviado: o log usa transaction_nsu único e o cadastro
// da compradora usa ON CONFLICT, então nada é duplicado.

import { timingSafeEqual } from 'node:crypto';
import { getSql, json, serverError } from '../../lib/db.js';
import {
  INFINITEPAY_PAYMENT_CHECK_URL,
  getInfinitePayConfig,
  postJson,
} from '../../lib/infinitepay.js';

// Eventos que não representam um pagamento aprovado. Se a InfinitePay mandar
// um deles, respondemos 200 para não ficar reenviando.
// "paid" e "settled" NÃO entram aqui: os dois significam pagamento aprovado
// e seguem para a confirmação no /payment_check.
const IGNORED_EVENTS = new Set([
  'created',
  'canceled',
  'refunded',
  'payment_failed',
]);

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function getEventName(body) {
  const candidates = [body?.event, body?.type, body?.status];
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim().toLowerCase();
    }
  }
  return '';
}

function integerOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return json(res, 405, { success: false, error: 'method_not_allowed' });
  }

  const { handle, apiKey, webhookSecret } = getInfinitePayConfig();
  if (!handle || !webhookSecret) {
    console.error('[infinitepay webhook] configuração ausente', {
      handle: Boolean(handle),
      webhookSecret: Boolean(webhookSecret),
    });
    return json(res, 503, { success: false, error: 'webhook_not_configured' });
  }

  if (!safeEqual(req.query?.token ?? '', webhookSecret)) {
    console.warn('[infinitepay webhook] token da URL inválido');
    return json(res, 401, { success: false, error: 'unauthorized' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};

  const event = getEventName(body);
  if (event && IGNORED_EVENTS.has(event)) {
    return json(res, 200, { success: true, ignored: event });
  }

  const orderNsu = String(body.order_nsu ?? '').trim();
  const transactionNsu = String(body.transaction_nsu ?? '').trim();
  const invoiceSlug = String(body.invoice_slug ?? body.slug ?? '').trim();

  if (!orderNsu || !transactionNsu || !invoiceSlug) {
    return json(res, 400, { success: false, error: 'missing_fields' });
  }

  let sql;
  try {
    sql = getSql();
  } catch (err) {
    return serverError(res, err);
  }

  try {
    const orders = await sql`
      SELECT order_nsu, phone, amount_cents, status, transaction_nsu
      FROM orders
      WHERE order_nsu = ${orderNsu}
    `;
    const order = orders[0];

    if (!order) {
      console.warn('[infinitepay webhook] pedido desconhecido', orderNsu);
      return json(res, 400, { success: false, error: 'unknown_order' });
    }

    if (order.transaction_nsu && order.transaction_nsu !== transactionNsu) {
      // Mesmo link pago duas vezes (a InfinitePay aceita isso sem a opção
      // single_payment). O acesso já foi liberado pela primeira transação;
      // respondemos 200 para parar as retentativas e deixamos o aviso no log
      // para o dono estornar o segundo pagamento no app.
      if (order.status === 'paid') {
        console.warn('[infinitepay webhook] segundo pagamento no mesmo pedido', {
          orderNsu,
          firstTransaction: order.transaction_nsu,
          newTransaction: transactionNsu,
        });
        return json(res, 200, { success: true, duplicate_payment: true });
      }
      console.warn('[infinitepay webhook] transação divergente', orderNsu);
      return json(res, 400, { success: false, error: 'transaction_mismatch' });
    }

    const webhookAmount = integerOrNull(body.amount);
    if (webhookAmount !== null && webhookAmount !== order.amount_cents) {
      console.warn('[infinitepay webhook] valor do aviso divergente', {
        orderNsu,
        webhookAmount,
        expected: order.amount_cents,
      });
      return json(res, 400, { success: false, error: 'amount_mismatch' });
    }

    // A confirmação oficial: só libera com paid:true vindo da InfinitePay.
    const { response, text, data } = await postJson(
      INFINITEPAY_PAYMENT_CHECK_URL,
      {
        handle,
        order_nsu: orderNsu,
        transaction_nsu: transactionNsu,
        slug: invoiceSlug,
      },
      { apiKey, timeoutMs: 8000 }
    );

    if (!response.ok || !data) {
      console.error(
        '[infinitepay webhook] payment_check falhou',
        response.status,
        text.slice(0, 500)
      );
      return json(res, 502, { success: false, error: 'payment_check_failed' });
    }

    if (data.success !== true || data.paid !== true) {
      console.warn('[infinitepay webhook] pagamento não confirmado', {
        orderNsu,
        transactionNsu,
      });
      return json(res, 400, { success: false, error: 'payment_not_confirmed' });
    }

    const confirmedAmount = integerOrNull(data.amount);
    if (confirmedAmount === null || confirmedAmount !== order.amount_cents) {
      console.error('[infinitepay webhook] valor confirmado divergente', {
        orderNsu,
        confirmedAmount,
        expected: order.amount_cents,
      });
      return json(res, 400, { success: false, error: 'amount_mismatch' });
    }

    const paidAmount =
      integerOrNull(data.paid_amount) ??
      integerOrNull(body.paid_amount) ??
      confirmedAmount;
    const captureMethod =
      String(data.capture_method ?? body.capture_method ?? '').trim() || null;
    const receiptUrl = String(body.receipt_url ?? '').trim() || null;

    // Cadastra ou reativa a compradora. Se o número já existir, NÃO duplica:
    // apenas garante paused=false.
    await sql`
      INSERT INTO buyers (phone, paused, created_at, released_at)
      VALUES (${order.phone}, false, now(), now())
      ON CONFLICT (phone) DO UPDATE
      SET paused = false,
          released_at = COALESCE(buyers.released_at, now())
    `;

    // Registra a liberação automática (data, número e ID do pagamento).
    const release = await sql`
      INSERT INTO access_releases (
        phone, order_nsu, transaction_nsu, invoice_slug,
        amount_cents, paid_amount_cents, capture_method
      )
      VALUES (
        ${order.phone}, ${orderNsu}, ${transactionNsu}, ${invoiceSlug},
        ${order.amount_cents}, ${paidAmount}, ${captureMethod}
      )
      ON CONFLICT (transaction_nsu) DO NOTHING
      RETURNING id
    `;

    await sql`
      UPDATE orders
      SET status = 'paid',
          transaction_nsu = ${transactionNsu},
          invoice_slug = ${invoiceSlug},
          receipt_url = ${receiptUrl},
          capture_method = ${captureMethod},
          paid_amount_cents = ${paidAmount},
          raw_webhook = ${JSON.stringify(body)}::jsonb,
          paid_at = COALESCE(paid_at, now()),
          updated_at = now()
      WHERE order_nsu = ${orderNsu}
    `;

    console.log('[infinitepay webhook] acesso liberado', {
      orderNsu,
      transactionNsu,
      duplicate: release.length === 0,
    });

    return json(res, 200, { success: true });
  } catch (err) {
    return serverError(res, err);
  }
}
