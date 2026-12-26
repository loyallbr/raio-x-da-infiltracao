// Helper server-side para a API pública da Cakto.
// Nunca importe este arquivo no navegador: usa CAKTO_CLIENT_ID e CAKTO_CLIENT_SECRET.

const CAKTO_API_BASE = "https://api.cakto.com.br";

// Cache simples em memória (reaproveitado em invocações quentes da Vercel Function)
// para evitar bater no rate limit de emissão de token (padrão expires_in = 36000s / 10h).
let cachedToken = null;
let cachedTokenExpiresAt = 0;

const PLAN_CONFIG = {
  basico: {
    label: "Plano Básico — Raio-X da Infiltração",
    priceLabel: "R$ 17,90",
    priceNumber: 17.9,
    defaultOfferId: "ng8p9u7",
    fallbackCheckoutUrl: "https://pay.cakto.com.br/ng8p9u7_1552718",
    envKey: "CAKTO_OFFER_BASICO",
  },
  completo: {
    label: "Plano Completo — Raio-X da Infiltração + 4 Bônus",
    priceLabel: "R$ 27,90",
    priceNumber: 27.9,
    defaultOfferId: "45epj58",
    fallbackCheckoutUrl: "https://pay.cakto.com.br/45epj58_1552753",
    envKey: "CAKTO_OFFER_COMPLETO",
  },
};

function getPlan(planKey) {
  const plan = PLAN_CONFIG[planKey];
  if (!plan) return null;
  const rawOfferId = (process.env[plan.envKey] || plan.defaultOfferId || "").trim();
  const offerId = rawOfferId.split("_")[0].trim();
  return {
    key: planKey,
    label: plan.label,
    priceLabel: plan.priceLabel,
    priceNumber: plan.priceNumber,
    offerId,
    fallbackCheckoutUrl: plan.fallbackCheckoutUrl,
  };
}

function hasServerCredentials() {
  return Boolean(
    (process.env.CAKTO_CLIENT_ID || "").trim() &&
      (process.env.CAKTO_CLIENT_SECRET || "").trim()
  );
}

function getSdkClientId() {
  // O Cakto SDK precisa apenas do client_id (escopo card_tokens) no navegador.
  // Se houver uma chave dedicada CAKTO_SDK_CLIENT_ID, ela tem prioridade;
  // caso contrário, usa CAKTO_CLIENT_ID. CAKTO_CLIENT_SECRET nunca sai do servidor.
  return (process.env.CAKTO_SDK_CLIENT_ID || process.env.CAKTO_CLIENT_ID || "").trim();
}

async function getAccessToken() {
  const clientId = (process.env.CAKTO_CLIENT_ID || "").trim();
  const clientSecret = (process.env.CAKTO_CLIENT_SECRET || "").trim();

  if (!clientId || !clientSecret) {
    const err = new Error("Credenciais da Cakto não configuradas no ambiente.");
    err.status = 503;
    err.code = "CAKTO_NOT_CONFIGURED";
    throw err;
  }

  // Reutiliza token enquanto faltar mais de 5 minutos para expirar.
  if (cachedToken && Date.now() < cachedTokenExpiresAt - 5 * 60 * 1000) {
    return cachedToken;
  }

  const res = await fetch(`${CAKTO_API_BASE}/public_api/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok || !data || !data.access_token) {
    const err = new Error(
      "Não foi possível autenticar com a Cakto no momento. Tente novamente em instantes."
    );
    err.status = res.status >= 400 && res.status < 600 ? res.status : 502;
    err.code = "CAKTO_AUTH_FAILED";
    err.upstream = data;
    throw err;
  }

  const expiresInSec = Number(data.expires_in) > 0 ? Number(data.expires_in) : 3600;
  cachedToken = data.access_token;
  cachedTokenExpiresAt = Date.now() + expiresInSec * 1000;
  return cachedToken;
}

function getBuyerIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  const realIp = req.headers["x-real-ip"];
  if (typeof realIp === "string" && realIp.trim()) {
    return realIp.trim();
  }
  return "";
}

function normalizeDigits(value) {
  return String(value || "").replace(/\D+/g, "");
}

function normalizeBrazilPhone(value) {
  const digits = normalizeDigits(value);
  if (!digits) return "";
  if (digits.startsWith("55") && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

function extractCaktoErrorMessage(data, status) {
  if (!data) {
    if (status === 429) return "Muitas tentativas em sequência. Aguarde alguns segundos e tente novamente.";
    if (status === 409) return "Já existe uma cobrança em processamento para esta tentativa. Aguarde um instante.";
    if (status === 403) return "A integração de pagamentos está sem permissão (escopo payments) no painel da Cakto.";
    if (status === 401) return "Credenciais da Cakto inválidas ou expiradas.";
    return "Não foi possível processar o pagamento agora. Tente novamente.";
  }

  if (typeof data.detail === "string" && data.detail.trim()) {
    return data.detail;
  }

  if (typeof data === "object") {
    for (const key of Object.keys(data)) {
      const val = data[key];
      if (Array.isArray(val) && typeof val[0] === "string") {
        return val[0];
      }
      if (typeof val === "string" && val.trim()) {
        return val;
      }
    }
  }

  return "Não foi possível concluir o pagamento. Confira os dados e tente novamente.";
}

function parseJsonBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return null;
}

module.exports = {
  CAKTO_API_BASE,
  getPlan,
  hasServerCredentials,
  getSdkClientId,
  getAccessToken,
  getBuyerIp,
  normalizeDigits,
  normalizeBrazilPhone,
  extractCaktoErrorMessage,
  parseJsonBody,
};
