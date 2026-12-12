// POST /api/checkout/infinitepay — cria um link de pagamento para a compradora.
// Body: { "phone": "11987654321" }
// Sucesso: { "ok": true, "url": "https://checkout.infinitepay.com.br/..." }
//
// O preço é definido aqui no servidor (R$27 = 2700 centavos), nunca aceito
// do navegador. O WhatsApp digitado vai no pedido e no customer.phone_number
// do checkout, para o webhook conseguir liberar o acesso automaticamente.

import { randomUUID } from 'node:crypto';
import {
  getSql, getClientIp, normalizePhone, isValidPhone, json, serverError,
} from '../../lib/db.js';
import {
  INFINITEPAY_LINKS_URL,
  INFINITEPAY_PRICE_CENTS,
  INFINITEPAY_PRODUCT,
  getInfinitePayConfig,
  getPublicBaseUrl,
  isInfinitePayUrl,
  postJson,
  toE164,
} from '../../lib/infinitepay.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return json(res, 405, { ok: false, error: 'method_not_allowed' });
  }

  const phone = normalizePhone(req.body?.phone);
  if (!isValidPhone(phone)) {
    return json(res, 400, { ok: false, error: 'invalid_phone' });
  }

  const { handle, apiKey, webhookSecret } = getInfinitePayConfig();
  if (!handle || !webhookSecret) {
    console.error('[infinitepay checkout] configuração ausente', {
      handle: Boolean(handle),
      webhookSecret: Boolean(webhookSecret),
    });
    return json(res, 503, {
      ok: false,
      error: 'checkout_not_configured',
      message: 'O pagamento está indisponível no momento. Tente novamente mais tarde.',
    });
  }

  let sql;
  try {
    sql = getSql();
  } catch (err) {
    return serverError(res, err);
  }

  const baseUrl = getPublicBaseUrl(req);
  const orderNsu = `dev45_${randomUUID()}`;
  const ip = getClientIp(req);

  try {
    // Freio simples contra abuso: o endpoint cria um link de pagamento a cada
    // chamada. Limita por número e por IP, sem afetar quem só tentou de novo.
    const phoneRecent = await sql`
      SELECT COUNT(*)::int AS count
      FROM orders
      WHERE phone = ${phone}
        AND created_at > now() - interval '15 minutes'
    `;
    if (phoneRecent[0].count >= 5) {
      return json(res, 429, {
        ok: false,
        error: 'too_many_attempts',
        message: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
      });
    }

    if (ip) {
      const ipRecent = await sql`
        SELECT COUNT(*)::int AS count
        FROM orders
        WHERE ip = ${ip}
          AND created_at > now() - interval '15 minutes'
      `;
      if (ipRecent[0].count >= 10) {
        return json(res, 429, {
          ok: false,
          error: 'too_many_attempts',
          message: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
        });
      }
    }

    // Grava o pedido como pendente ANTES de criar o link. Se a InfinitePay
    // responder e a compradora pagar, o webhook encontra este registro.
    await sql`
      INSERT INTO orders (order_nsu, phone, ip, amount_cents, status)
      VALUES (${orderNsu}, ${phone}, ${ip}, ${INFINITEPAY_PRICE_CENTS}, 'pending')
    `;

    const payload = {
      handle,
      order_nsu: orderNsu,
      redirect_url: `${baseUrl}/?pagamento=1`,
      webhook_url: `${baseUrl}/api/webhook/infinitepay?token=${encodeURIComponent(webhookSecret)}`,
      customer: { phone_number: toE164(phone) },
      items: [
        {
          quantity: 1,
          price: INFINITEPAY_PRICE_CENTS,
          description: INFINITEPAY_PRODUCT,
        },
      ],
    };

    // Opção que impede o mesmo link de ser pago mais de uma vez.
    // Só pode ser enviada junto com a API Key.
    if (apiKey) {
      payload.options = { single_payment: true };
    }

    const { response, text, data } = await postJson(
      INFINITEPAY_LINKS_URL,
      payload,
      { apiKey }
    );

    if (!response.ok || !data || typeof data.url !== 'string' || !isInfinitePayUrl(data.url)) {
      console.error(
        '[infinitepay checkout] falha ao criar link',
        response.status,
        text.slice(0, 500)
      );
      await sql`
        UPDATE orders
        SET status = 'checkout_failed',
            raw_checkout = ${JSON.stringify({
              status: response.status,
              body: text.slice(0, 2000),
            })}::jsonb,
            updated_at = now()
        WHERE order_nsu = ${orderNsu}
      `;
      return json(res, 502, { ok: false, error: 'checkout_failed' });
    }

    await sql`
      UPDATE orders
      SET checkout_url = ${data.url},
          raw_checkout = ${JSON.stringify(data)}::jsonb,
          updated_at = now()
      WHERE order_nsu = ${orderNsu}
    `;

    return json(res, 200, { ok: true, url: data.url });
  } catch (err) {
    return serverError(res, err);
  }
}
