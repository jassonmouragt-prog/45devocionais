// Helpers da integração com o Checkout Integrado da InfinitePay.
// Nenhum segredo fica neste arquivo: tudo vem de process.env.
//
// Variáveis usadas:
//   INFINITEPAY_HANDLE          InfiniteTag da conta, sem o "$" (obrigatória)
//   INFINITEPAY_API_KEY         chave inchk_... (opcional; só para opções do link)
//   INFINITEPAY_WEBHOOK_SECRET  segredo incluído na URL do webhook (obrigatório)
//   PUBLIC_BASE_URL             URL pública da plataforma (recomendado em produção)

export const INFINITEPAY_LINKS_URL =
  'https://api.checkout.infinitepay.io/links';
export const INFINITEPAY_PAYMENT_CHECK_URL =
  'https://api.checkout.infinitepay.io/payment_check';

// O preço é definido SEMPRE no servidor. O navegador nunca escolhe o valor.
export const INFINITEPAY_PRICE_CENTS = 2700; // R$ 27,00
export const INFINITEPAY_PRODUCT = '45 Devocionais em Áudio — acesso completo';

export function getInfinitePayConfig() {
  return {
    handle: String(process.env.INFINITEPAY_HANDLE ?? '').trim(),
    apiKey: String(process.env.INFINITEPAY_API_KEY ?? '').trim(),
    webhookSecret: String(process.env.INFINITEPAY_WEBHOOK_SECRET ?? '').trim(),
  };
}

function firstHeader(value) {
  if (typeof value !== 'string') return '';
  return value.split(',')[0].trim();
}

/** Descobre a URL pública usada no redirect_url e no webhook_url. */
export function getPublicBaseUrl(req, fallback = 'https://45devocionais.stayai.space') {
  const configured = String(process.env.PUBLIC_BASE_URL ?? '').trim();
  if (configured) return configured.replace(/\/+$/, '');

  const proto = firstHeader(req?.headers?.['x-forwarded-proto']) || 'https';
  const host =
    firstHeader(req?.headers?.['x-forwarded-host']) ||
    firstHeader(req?.headers?.host);

  if (!host) return fallback;
  return `${proto}://${host}`.replace(/\/+$/, '');
}

/** Converte o telefone brasileiro (só dígitos) para o formato E.164 usado no checkout. */
export function toE164(phone) {
  return `+55${phone}`;
}

/** Aceita apenas URLs HTTPS do domínio da InfinitePay (evita redirecionamento para outro site). */
export function isInfinitePayUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return (
      host === 'infinitepay.com.br' ||
      host.endsWith('.infinitepay.com.br') ||
      host === 'infinitepay.io' ||
      host.endsWith('.infinitepay.io')
    );
  } catch {
    return false;
  }
}

/** POST JSON com timeout, devolvendo a resposta bruta e o JSON já parseado (se houver). */
export async function postJson(url, body, { apiKey, timeoutMs = 12000 } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers['X-Api-Key'] = apiKey;

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Resposta não-JSON: quem chamou trata como falha.
  }

  return { response, text, data };
}
