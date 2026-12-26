const crypto = require("node:crypto");
const {
  CAKTO_API_BASE,
  getPlan,
  getAccessToken,
  getBuyerIp,
  normalizeDigits,
  normalizeBrazilPhone,
  extractCaktoErrorMessage,
  parseJsonBody,
} = require("./_lib/cakto");

// Campos sensíveis que JAMAIS podem trafegar pelo backend do site.
const FORBIDDEN_CARD_KEYS = [
  "cardNumber",
  "card_number",
  "number",
  "cvv",
  "cvc",
  "securityCode",
  "expMonth",
  "expYear",
];

function containsForbiddenCardField(obj) {
  if (!obj || typeof obj !== "object") return false;
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_CARD_KEYS.includes(key) && obj[key] !== undefined && obj[key] !== "") {
      return true;
    }
    if (key === "card" && obj.card && typeof obj.card === "object") {
      if (containsForbiddenCardField(obj.card)) return true;
    }
  }
  return false;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método não permitido." });
  }

  const body = parseJsonBody(req);
  if (!body) {
    return res.status(400).json({ error: "Requisição inválida." });
  }

  // Bloqueio explícito PCI: número do cartão e CVV só podem passar no Cakto SDK no navegador.
  if (containsForbiddenCardField(body)) {
    return res.status(400).json({
      error: "Dados sensíveis do cartão não podem ser enviados ao servidor. Use o formulário seguro.",
    });
  }

  const planKey = String(body.plan || "").toLowerCase();
  const plan = getPlan(planKey);
  if (!plan) {
    return res.status(400).json({ error: "Plano inválido." });
  }

  const paymentMethod = String(body.paymentMethod || "").toLowerCase();
  if (paymentMethod !== "pix" && paymentMethod !== "credit_card") {
    return res.status(400).json({ error: "Método de pagamento inválido." });
  }

  const customerInput = body.customer || {};
  const name = String(customerInput.name || "").trim();
  const email = String(customerInput.email || "").trim().toLowerCase();
  const phone = normalizeBrazilPhone(customerInput.phone);
  const docNumber = normalizeDigits(customerInput.docNumber);
  const fingerprint = String(customerInput.fingerprint || "").trim();

  if (name.length < 3 || !name.includes(" ")) {
    return res.status(400).json({ error: "Informe seu nome completo." });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "Informe um e-mail válido." });
  }
  if (phone.length < 12 || phone.length > 15) {
    return res.status(400).json({ error: "Informe um WhatsApp válido com DDD." });
  }
  if (docNumber.length !== 11 && docNumber.length !== 14) {
    return res.status(400).json({ error: "Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido." });
  }

  const docType = docNumber.length === 14 ? "cnpj" : "cpf";
  const buyerIp = getBuyerIp(req);
  const safeFingerprint = fingerprint || `fp_${crypto.randomUUID()}`;

  const rawIdempotency = String(
    req.headers["x-idempotency-key"] || body.idempotencyKey || ""
  ).trim();
  const idempotencyKey =
    rawIdempotency && rawIdempotency.length <= 255
      ? rawIdempotency
      : crypto.randomUUID();

  // Metadados de rastreamento (UTMs / sck)
  const metaInput = body.metadata && typeof body.metadata === "object" ? body.metadata : {};
  const metadata = {};
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "sck"]) {
    const val = String(metaInput[key] || "").trim();
    if (val) metadata[key] = val.slice(0, 255);
  }

  const payload = {
    paymentMethod,
    customer: {
      name,
      email,
      phone,
      fingerprint: safeFingerprint,
      docType,
      docNumber,
    },
    items: [
      {
        offerId: plan.offerId,
        quantity: 1,
        offerType: "main",
      },
    ],
  };

  if (buyerIp) payload.customer.ip = buyerIp;
  if (Object.keys(metadata).length > 0) payload.metadata = metadata;

  if (paymentMethod === "credit_card") {
    const cardToken = String(body.cardToken || "").trim();
    const antifraudRef = String(body.antifraudReference || "").trim();
    const installmentsRaw = Number(body.installments);
    const installments =
      Number.isInteger(installmentsRaw) && installmentsRaw >= 1 && installmentsRaw <= 12
        ? installmentsRaw
        : 1;

    if (!cardToken) {
      return res.status(400).json({
        error: "Não foi possível validar o cartão de crédito com segurança. Tente novamente.",
      });
    }
    if (!antifraudRef) {
      return res.status(400).json({
        error: "Verificação de segurança do dispositivo incompleta. Recarregue a aba e tente novamente.",
      });
    }

    payload.card = { token: cardToken };
    payload.installments = installments;
    payload.antifraud_profiling_attempt_reference = antifraudRef;
  }

  try {
    const accessToken = await getAccessToken();

    const caktoRes = await fetch(`${CAKTO_API_BASE}/public_api/payments/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(payload),
    });

    let caktoData = null;
    try {
      caktoData = await caktoRes.json();
    } catch {
      caktoData = null;
    }

    if (!caktoRes.ok) {
      const message = extractCaktoErrorMessage(caktoData, caktoRes.status);
      return res.status(caktoRes.status).json({
        error: message,
        fallbackUrl: plan.fallbackCheckoutUrl,
      });
    }

    if (!caktoData || !caktoData.id) {
      return res.status(502).json({
        error: "A Cakto retornou uma resposta incompleta. Tente novamente ou use o checkout completo.",
        fallbackUrl: plan.fallbackCheckoutUrl,
      });
    }

    if (paymentMethod === "pix") {
      const qrCode = caktoData.pix && typeof caktoData.pix.qrCode === "string"
        ? caktoData.pix.qrCode.trim()
        : "";
      if (!qrCode) {
        return res.status(502).json({
          error: "A Cakto não retornou o código Pix copia e cola. Tente novamente em instantes.",
          fallbackUrl: plan.fallbackCheckoutUrl,
        });
      }

      return res.status(201).json({
        id: caktoData.id,
        refId: caktoData.refId || null,
        status: caktoData.status || "waiting_payment",
        paymentMethod: "pix",
        amount: caktoData.amount || plan.priceNumber.toFixed(2),
        pix: {
          qrCode,
          expirationDate: (caktoData.pix && caktoData.pix.expirationDate) || null,
        },
        checkoutUrl: caktoData.checkoutUrl || plan.fallbackCheckoutUrl,
      });
    }

    // Cartão de crédito
    return res.status(201).json({
      id: caktoData.id,
      refId: caktoData.refId || null,
      status: caktoData.status || "waiting_payment",
      paymentMethod: "credit_card",
      amount: caktoData.amount || plan.priceNumber.toFixed(2),
      checkoutUrl: caktoData.checkoutUrl || plan.fallbackCheckoutUrl,
    });
  } catch (err) {
    const status = err.status || 500;
    return res.status(status).json({
      error: err.message || "Erro interno ao conectar com a Cakto.",
      code: err.code || "INTERNAL_ERROR",
      fallbackUrl: plan.fallbackCheckoutUrl,
    });
  }
};
