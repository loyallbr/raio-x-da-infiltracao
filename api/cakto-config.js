const { hasServerCredentials, getSdkClientId, getPlan } = require("./_lib/cakto");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Método não permitido." });
  }

  const configured = hasServerCredentials();
  const sdkClientId = getSdkClientId();
  const basico = getPlan("basico");
  const completo = getPlan("completo");

  return res.status(200).json({
    configured,
    pixReady: configured,
    cardReady: configured && Boolean(sdkClientId),
    sdkClientId: sdkClientId || null,
    plans: {
      basico: {
        label: basico.label,
        priceLabel: basico.priceLabel,
        priceNumber: basico.priceNumber,
        fallbackUrl: basico.fallbackCheckoutUrl,
      },
      completo: {
        label: completo.label,
        priceLabel: completo.priceLabel,
        priceNumber: completo.priceNumber,
        fallbackUrl: completo.fallbackCheckoutUrl,
      },
    },
  });
};
