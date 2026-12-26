const { CAKTO_API_BASE, getAccessToken } = require("./_lib/cakto");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Método não permitido." });
  }

  const orderId = String(req.query && req.query.id ? req.query.id : "").trim();
  if (!orderId || !/^[a-zA-Z0-9-]{8,64}$/.test(orderId)) {
    return res.status(400).json({ error: "ID do pedido inválido." });
  }

  try {
    const accessToken = await getAccessToken();
    const caktoRes = await fetch(
      `${CAKTO_API_BASE}/public_api/orders/${encodeURIComponent(orderId)}/`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      }
    );

    if (!caktoRes.ok) {
      return res.status(caktoRes.status).json({
        error: "Não foi possível consultar o status do pagamento agora.",
      });
    }

    const data = await caktoRes.json();
    // Retorna apenas o mínimo necessário (sem expor dados pessoais do comprador).
    return res.status(200).json({
      id: data.id || orderId,
      status: data.status || "waiting_payment",
      paymentMethod: data.paymentMethod || null,
    });
  } catch (err) {
    return res.status(err.status || 500).json({
      error: err.message || "Erro ao consultar o status do pagamento.",
    });
  }
};
