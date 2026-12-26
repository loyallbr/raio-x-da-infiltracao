// Checkout direto Cakto (modal nativo na Página B /obra)
// - Pix e Cartão de crédito (Pix selecionado inicialmente)
// - QR Code Pix gerado 100% no navegador via assets/vendor/qrcode.js (zero serviço externo)
// - Cartão tokenizado exclusivamente no navegador via Cakto SDK oficial
// - Chamadas à API Cakto passam apenas pelas funções serverless /api/cakto-*
(function () {
  var CAKTO_SDK_URL = "https://cakto-sdk.pages.dev/cakto-sdk.min.js";

  var state = {
    config: null,
    configLoaded: false,
    configError: "",
    plan: "completo",
    fallbackUrl: "https://pay.cakto.com.br/45epj58_1552753",
    method: "pix",
    sdkPromise: null,
    sdkInstance: null,
    antifraudReady: false,
    antifraudRef: "",
    pollingTimer: null,
    lastOrderId: null,
    idempotencyKey: "",
    idempotencySignature: "",
    fingerprint: "",
    isSubmitting: false,
  };

  function getSessionFingerprint() {
    if (state.fingerprint) return state.fingerprint;
    try {
      var stored = sessionStorage.getItem("raiox_ck_fp");
      if (stored) {
        state.fingerprint = stored;
        return stored;
      }
    } catch (e) {}
    var generated = "fp_" + (window.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + "_" + Math.random().toString(16).slice(2));
    state.fingerprint = generated;
    try {
      sessionStorage.setItem("raiox_ck_fp", generated);
    } catch (e) {}
    return generated;
  }

  function newUuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      var v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function getIdempotencyKey(signature) {
    if (state.idempotencyKey && state.idempotencySignature === signature) {
      return state.idempotencyKey;
    }
    state.idempotencySignature = signature;
    state.idempotencyKey = newUuid();
    return state.idempotencyKey;
  }

  function collectMetadata() {
    var params = new URLSearchParams(window.location.search);
    var meta = {};
    ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "sck"].forEach(function (k) {
      var v = params.get(k);
      if (v) meta[k] = v;
    });
    return meta;
  }

  function onlyDigits(str) {
    return String(str || "").replace(/\D+/g, "");
  }

  function formatPhone(raw) {
    var d = onlyDigits(raw).slice(0, 11);
    if (d.length <= 2) return d;
    if (d.length <= 6) return "(" + d.slice(0, 2) + ") " + d.slice(2);
    if (d.length <= 10) return "(" + d.slice(0, 2) + ") " + d.slice(2, 6) + "-" + d.slice(6);
    return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
  }

  function formatCpfCnpj(raw) {
    var d = onlyDigits(raw).slice(0, 14);
    if (d.length <= 11) {
      return d
        .replace(/(\d{3})(\d)/, "$1.$2")
        .replace(/(\d{3})(\d)/, "$1.$2")
        .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
    }
    return d
      .replace(/^(\d{2})(\d)/, "$1.$2")
      .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
      .replace(/\.(\d{3})(\d)/, ".$1/$2")
      .replace(/(\d{4})(\d)/, "$1-$2");
  }

  function formatCardNumber(raw) {
    return onlyDigits(raw).slice(0, 19).replace(/(\d{4})(?=\d)/g, "$1 ");
  }

  function formatExpiry(raw) {
    var d = onlyDigits(raw).slice(0, 4);
    if (d.length <= 2) return d;
    return d.slice(0, 2) + "/" + d.slice(2);
  }

  function buildModalDom() {
    if (document.getElementById("ckOverlay")) return;
    var overlay = document.createElement("div");
    overlay.id = "ckOverlay";
    overlay.className = "ck-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Pagamento seguro");

    overlay.innerHTML = [
      '<div class="ck-sheet">',
      '  <div class="ck-head">',
      '    <div>',
      '      <div class="ck-head-title" id="ckPlanTitle">Raio-X da Infiltração</div>',
      '      <div class="ck-head-sub">Acesso imediato por e-mail · Pagamento único</div>',
      '      <span class="ck-price-badge" id="ckPlanPrice">R$ 27,90</span>',
      '    </div>',
      '    <button type="button" class="ck-close" id="ckClose" aria-label="Fechar">✕</button>',
      '  </div>',
      '  <div class="ck-body">',
      '    <div class="ck-error" id="ckError" role="alert"></div>',
      '    <form id="ckForm" novalidate>',
      '      <div class="ck-tabs" role="tablist">',
      '        <button type="button" class="ck-tab ck-active" data-ck-method="pix" role="tab" aria-selected="true">⚡ Pix</button>',
      '        <button type="button" class="ck-tab" data-ck-method="credit_card" role="tab" aria-selected="false">💳 Cartão</button>',
      '      </div>',
      '      <div class="ck-field">',
      '        <label for="ckName">Nome completo</label>',
      '        <input id="ckName" type="text" autocomplete="name" placeholder="Seu nome e sobrenome" required />',
      '      </div>',
      '      <div class="ck-field">',
      '        <label for="ckEmail">E-mail (onde você recebe o PDF)</label>',
      '        <input id="ckEmail" type="email" autocomplete="email" placeholder="voce@email.com" required />',
      '      </div>',
      '      <div class="ck-row">',
      '        <div class="ck-field">',
      '          <label for="ckPhone">WhatsApp (com DDD)</label>',
      '          <input id="ckPhone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="(11) 99999-9999" required />',
      '        </div>',
      '        <div class="ck-field">',
      '          <label for="ckDoc">CPF ou CNPJ</label>',
      '          <input id="ckDoc" type="text" inputmode="numeric" placeholder="000.000.000-00" required />',
      '        </div>',
      '      </div>',
      '      <div id="ckCardSection" class="ck-card-section ck-hidden">',
      '        <div class="ck-note" id="ckCardStatus">Os dados do cartão são criptografados direto no navegador pela Cakto e nunca passam pelo nosso servidor.</div>',
      '        <div class="ck-field">',
      '          <label for="ckCardHolder">Nome impresso no cartão</label>',
      '          <input id="ckCardHolder" type="text" autocomplete="cc-name" placeholder="COMO ESTÁ NO CARTÃO" />',
      '        </div>',
      '        <div class="ck-field">',
      '          <label for="ckCardNumber">Número do cartão</label>',
      '          <input id="ckCardNumber" type="text" inputmode="numeric" autocomplete="cc-number" placeholder="0000 0000 0000 0000" />',
      '        </div>',
      '        <div class="ck-row">',
      '          <div class="ck-field">',
      '            <label for="ckCardExpiry">Validade (MM/AA)</label>',
      '            <input id="ckCardExpiry" type="text" inputmode="numeric" autocomplete="cc-exp" placeholder="12/30" />',
      '          </div>',
      '          <div class="ck-field">',
      '            <label for="ckCardCvv">CVV</label>',
      '            <input id="ckCardCvv" type="text" inputmode="numeric" autocomplete="cc-csc" placeholder="123" maxlength="4" />',
      '          </div>',
      '        </div>',
      '        <div class="ck-field">',
      '          <label for="ckInstallments">Parcelamento</label>',
      '          <select id="ckInstallments">',
      '            <option value="1">1x à vista</option>',
      '            <option value="2">2x no cartão</option>',
      '            <option value="3">3x no cartão</option>',
      '          </select>',
      '        </div>',
      '      </div>',
      '      <button type="submit" class="ck-submit" id="ckSubmit">GERAR PIX AGORA →</button>',
      '    </form>',
      '    <div class="ck-pix-view" id="ckPixView">',
      '      <div class="ck-pix-title">Escaneie o QR Code ou copie o código</div>',
      '      <div class="ck-pix-sub" id="ckPixAmountText">Valor: R$ 27,90 · Aprovação na hora</div>',
      '      <div class="ck-qr-wrap"><canvas id="ckQrCanvas" width="210" height="210" aria-label="QR Code Pix"></canvas></div>',
      '      <textarea id="ckPixCode" class="ck-copy-box" rows="3" readonly aria-label="Código Pix copia e cola"></textarea>',
      '      <div style="text-align:center;">',
      '        <button type="button" class="ck-copy-btn" id="ckCopyBtn">COPIAR CÓDIGO PIX</button>',
      '      </div>',
      '      <div class="ck-pix-status" id="ckPixStatus">⏳ Aguardando confirmação do pagamento…</div>',
      '      <button type="button" class="ck-back-btn" id="ckBackToForm">← Voltar e alterar dados</button>',
      '    </div>',
      '    <div class="ck-success-view" id="ckSuccessView">',
      '      <div class="ck-success-icon">✓</div>',
      '      <h3>Pagamento confirmado!</h3>',
      '      <p id="ckSuccessMsg">Seu acesso ao Raio-X da Infiltração já está sendo enviado para o seu e-mail pela Cakto. Confira também a caixa de spam/promoções.</p>',
      '      <button type="button" class="ck-submit" id="ckDoneBtn">VOLTAR PARA A PÁGINA</button>',
      '    </div>',
      '    <div class="ck-secure-foot">',
      '      🔒 Pagamento processado com segurança pela <strong>Cakto</strong> · Garantia de 7 dias.<br />',
      '      <a class="ck-fallback-link" id="ckFallbackLink" href="https://pay.cakto.com.br/45epj58_1552753" target="_blank" rel="noopener">Prefere abrir o checkout em página inteira?</a>',
      '    </div>',
      '  </div>',
      '</div>',
    ].join("");

    document.body.appendChild(overlay);
    bindModalEvents();
  }

  function showError(msg) {
    var el = document.getElementById("ckError");
    if (!el) return;
    if (!msg) {
      el.textContent = "";
      el.classList.remove("ck-show");
      return;
    }
    el.textContent = msg;
    el.classList.add("ck-show");
  }

  function stopPolling() {
    if (state.pollingTimer) {
      clearInterval(state.pollingTimer);
      state.pollingTimer = null;
    }
  }

  function setView(view) {
    var form = document.getElementById("ckForm");
    var pixView = document.getElementById("ckPixView");
    var successView = document.getElementById("ckSuccessView");
    if (!form || !pixView || !successView) return;

    form.classList.toggle("ck-hidden", view !== "form");
    pixView.classList.toggle("ck-show", view === "pix");
    successView.classList.toggle("ck-show", view === "success");
  }

  function updateMethodUI(method) {
    state.method = method;
    showError("");

    document.querySelectorAll(".ck-tab").forEach(function (tab) {
      var active = tab.getAttribute("data-ck-method") === method;
      tab.classList.toggle("ck-active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
    });

    var cardSection = document.getElementById("ckCardSection");
    var submitBtn = document.getElementById("ckSubmit");
    if (cardSection) cardSection.classList.toggle("ck-hidden", method !== "credit_card");
    if (submitBtn) {
      submitBtn.textContent = method === "pix" ? "GERAR PIX AGORA →" : "PAGAR COM CARTÃO →";
    }

    if (method === "credit_card") {
      prepareCardSdk();
    }
  }

  async function loadConfig() {
    if (state.configLoaded) return state.config;
    try {
      var res = await fetch("/api/cakto-config", { cache: "no-store" });
      if (!res.ok) throw new Error("Não foi possível carregar a configuração do checkout.");
      var data = await res.json();
      state.config = data;
      state.configLoaded = true;
      state.configError = "";
      return data;
    } catch (e) {
      state.configError = "O checkout direto está temporariamente indisponível. Use o link abaixo para finalizar em página inteira.";
      return null;
    }
  }

  function loadSdkScript() {
    if (window.Cakto && window.Cakto.CaktoSDK) return Promise.resolve();
    if (state.sdkPromise) return state.sdkPromise;

    state.sdkPromise = new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = CAKTO_SDK_URL;
      script.async = true;
      script.onload = function () {
        if (window.Cakto && window.Cakto.CaktoSDK) resolve();
        else reject(new Error("SDK da Cakto carregou de forma incompleta."));
      };
      script.onerror = function () {
        state.sdkPromise = null;
        reject(new Error("Falha ao carregar o SDK seguro de cartão da Cakto."));
      };
      document.head.appendChild(script);
    });
    return state.sdkPromise;
  }

  async function prepareCardSdk() {
    var statusEl = document.getElementById("ckCardStatus");
    var cfg = await loadConfig();
    if (!cfg || !cfg.cardReady || !cfg.sdkClientId) {
      if (statusEl) {
        statusEl.textContent = "Cartão direto aguardando ativação da chave pública do SDK (CAKTO_SDK_CLIENT_ID) no servidor. Use Pix ou finalize pelo checkout completo abaixo.";
      }
      return;
    }

    if (state.sdkInstance && state.antifraudReady) {
      if (statusEl) {
        statusEl.textContent = "Ambiente seguro pronto. Número e CVV são tokenizados direto no navegador pela Cakto.";
      }
      return;
    }

    try {
      if (statusEl) statusEl.textContent = "Preparando ambiente seguro de cartão…";
      await loadSdkScript();
      state.sdkInstance = new window.Cakto.CaktoSDK({
        client_id: cfg.sdkClientId,
        environment: "production",
      });
      state.antifraudRef = await state.sdkInstance.initAntifraud();
      state.antifraudReady = true;
      if (statusEl) {
        statusEl.textContent = "Ambiente seguro pronto. Número e CVV são tokenizados direto no navegador pela Cakto.";
      }
    } catch (err) {
      state.antifraudReady = false;
      if (statusEl) {
        statusEl.textContent = "Não foi possível carregar o módulo seguro de cartão. Tente novamente ou use Pix / link abaixo.";
      }
    }
  }

  function renderQrCanvas(canvas, text) {
    if (!window.qrcode) {
      throw new Error("Gerador local de QR Code não carregou.");
    }
    var qr = window.qrcode(0, "M");
    qr.addData(text);
    qr.make();

    var moduleCount = qr.getModuleCount();
    var size = 210;
    var margin = 10;
    var cellSize = Math.floor((size - margin * 2) / moduleCount);
    var actualSize = cellSize * moduleCount + margin * 2;
    canvas.width = actualSize;
    canvas.height = actualSize;

    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, actualSize, actualSize);
    ctx.fillStyle = "#111827";

    for (var r = 0; r < moduleCount; r++) {
      for (var c = 0; c < moduleCount; c++) {
        if (qr.isDark(r, c)) {
          ctx.fillRect(margin + c * cellSize, margin + r * cellSize, cellSize, cellSize);
        }
      }
    }
  }

  function startPixPolling(orderId) {
    stopPolling();
    if (!orderId) return;
    state.lastOrderId = orderId;
    var statusEl = document.getElementById("ckPixStatus");
    var attempts = 0;

    state.pollingTimer = setInterval(async function () {
      attempts++;
      if (attempts > 180) {
        stopPolling();
        return;
      }
      try {
        var res = await fetch("/api/cakto-status?id=" + encodeURIComponent(orderId), {
          cache: "no-store",
        });
        if (!res.ok) return;
        var data = await res.json();
        var st = String(data.status || "").toLowerCase();
        if (st === "paid" || st === "approved" || st === "completed") {
          stopPolling();
          var msg = document.getElementById("ckSuccessMsg");
          if (msg) {
            msg.textContent = "Pix aprovado! Seu acesso ao Raio-X da Infiltração já foi enviado pela Cakto para o seu e-mail. Confira também a caixa de spam/promoções.";
          }
          setView("success");
        } else if (st === "canceled" || st === "expired" || st === "refused") {
          stopPolling();
          if (statusEl) {
            statusEl.textContent = "Este código Pix expirou ou foi cancelado. Volte e gere um novo.";
          }
        }
      } catch (e) {}
    }, 5000);
  }

  function validateCustomerInputs() {
    var name = String(document.getElementById("ckName").value || "").trim();
    var email = String(document.getElementById("ckEmail").value || "").trim().toLowerCase();
    var phone = onlyDigits(document.getElementById("ckPhone").value);
    var docNumber = onlyDigits(document.getElementById("ckDoc").value);

    if (name.length < 3 || name.indexOf(" ") === -1) {
      throw new Error("Informe seu nome completo (nome e sobrenome).");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Informe um e-mail válido.");
    }
    if (phone.length < 10 || phone.length > 13) {
      throw new Error("Informe um WhatsApp válido com DDD.");
    }
    if (docNumber.length !== 11 && docNumber.length !== 14) {
      throw new Error("Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.");
    }

    return {
      name: name,
      email: email,
      phone: phone,
      docNumber: docNumber,
      fingerprint: getSessionFingerprint(),
    };
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (state.isSubmitting) return;
    showError("");

    var submitBtn = document.getElementById("ckSubmit");
    state.isSubmitting = true;
    submitBtn.disabled = true;
    var originalText = submitBtn.textContent;
    submitBtn.textContent = state.method === "pix" ? "GERANDO PIX…" : "PROCESSANDO…";

    try {
      var customer = validateCustomerInputs();
      var cfg = await loadConfig();
      if (!cfg || !cfg.configured) {
        throw new Error(
          state.configError ||
            "As credenciais da Cakto ainda não estão configuradas neste site. Use o link abaixo para concluir o pagamento."
        );
      }

      var payload = {
        plan: state.plan,
        paymentMethod: state.method,
        customer: customer,
        metadata: collectMetadata(),
      };

      if (state.method === "credit_card") {
        if (!cfg.cardReady || !cfg.sdkClientId) {
          throw new Error(
            "O pagamento por cartão direto aguarda ativação da chave pública do SDK da Cakto. Use Pix ou clique no link abaixo para pagar em página inteira."
          );
        }

        if (!state.sdkInstance || !state.antifraudReady) {
          await prepareCardSdk();
        }
        if (!state.sdkInstance || !state.antifraudReady) {
          throw new Error("Não foi possível inicializar a proteção antifraude do cartão. Tente novamente.");
        }

        var holderName = String(document.getElementById("ckCardHolder").value || "").trim();
        var cardNumber = onlyDigits(document.getElementById("ckCardNumber").value);
        var expiryDigits = onlyDigits(document.getElementById("ckCardExpiry").value);
        var cvv = onlyDigits(document.getElementById("ckCardCvv").value);
        var installments = Number(document.getElementById("ckInstallments").value) || 1;

        if (!holderName) throw new Error("Informe o nome impresso no cartão.");
        if (cardNumber.length < 13 || cardNumber.length > 19) throw new Error("Número do cartão inválido.");
        if (expiryDigits.length !== 4) throw new Error("Informe a validade no formato MM/AA.");
        if (cvv.length < 3 || cvv.length > 4) throw new Error("CVV inválido (3 ou 4 dígitos).");

        var expMonth = expiryDigits.slice(0, 2);
        var expYear = expiryDigits.slice(2, 4);

        try {
          await state.sdkInstance.completeAntifraudProfile();
        } catch (afErr) {
          // Segue com a referência já criada se o script externo não concluir o callback.
        }

        // Tokenização EXCLUSIVA no navegador pelo Cakto SDK: número e CVV não saem para o nosso backend.
        var tokenResult = await state.sdkInstance.createToken({
          holderName: holderName,
          cardNumber: cardNumber,
          cvv: cvv,
          expMonth: expMonth,
          expYear: expYear,
        });

        if (!tokenResult || !tokenResult.cardToken) {
          throw new Error("A Cakto não retornou o token do cartão. Confira os dados e tente novamente.");
        }

        payload.cardToken = tokenResult.cardToken;
        payload.installments = installments;
        payload.antifraudReference = state.sdkInstance.getAntifraudReference() || state.antifraudRef;
      }

      var sig = JSON.stringify({
        p: payload.plan,
        m: payload.paymentMethod,
        e: payload.customer.email,
        d: payload.customer.docNumber,
        i: payload.installments || 1,
        t: payload.cardToken || "",
      });
      var idempotencyKey = getIdempotencyKey(sig);

      var res = await fetch("/api/cakto-pay", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(payload),
      });

      var data = null;
      try {
        data = await res.json();
      } catch (jsonErr) {
        data = null;
      }

      if (!res.ok) {
        throw new Error(
          (data && data.error) ||
            "Não foi possível concluir o pagamento agora. Tente novamente ou use o link abaixo."
        );
      }

      if (!data || !data.id) {
        throw new Error("Resposta incompleta do servidor de pagamento. Tente novamente.");
      }

      if (state.method === "pix") {
        var qrCode = data.pix && data.pix.qrCode ? data.pix.qrCode : "";
        if (!qrCode) {
          throw new Error("O código Pix não foi retornado pela Cakto. Tente novamente.");
        }

        var canvas = document.getElementById("ckQrCanvas");
        var codeBox = document.getElementById("ckPixCode");
        var amountEl = document.getElementById("ckPixAmountText");
        renderQrCanvas(canvas, qrCode);
        codeBox.value = qrCode;
        var priceText = state.plan === "basico" ? "R$ 17,90" : "R$ 27,90";
        amountEl.textContent = "Valor: " + priceText + " · Aprovação na hora";
        document.getElementById("ckPixStatus").textContent = "⏳ Aguardando confirmação do pagamento…";
        setView("pix");
        startPixPolling(data.id);
      } else {
        var msg = document.getElementById("ckSuccessMsg");
        var st = String(data.status || "").toLowerCase();
        if (st === "paid" || st === "approved" || st === "completed") {
          msg.textContent = "Cartão aprovado! Seu acesso ao Raio-X da Infiltração já foi enviado pela Cakto para o seu e-mail.";
        } else {
          msg.textContent = "Pedido recebido pela Cakto! Assim que o pagamento for confirmado pelo banco, o acesso será enviado para o seu e-mail.";
        }
        setView("success");
      }
    } catch (err) {
      showError(err && err.message ? err.message : "Erro inesperado ao processar o pagamento.");
    } finally {
      state.isSubmitting = false;
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
    }
  }

  function openModal(planKey, fallbackHref) {
    buildModalDom();
    stopPolling();
    showError("");

    state.plan = planKey === "basico" ? "basico" : "completo";
    var baseHref = fallbackHref || (state.plan === "basico"
      ? "https://pay.cakto.com.br/ng8p9u7_1552718"
      : "https://pay.cakto.com.br/45epj58_1552753");
    state.fallbackUrl = baseHref;

    var titleEl = document.getElementById("ckPlanTitle");
    var priceEl = document.getElementById("ckPlanPrice");
    var fallbackEl = document.getElementById("ckFallbackLink");

    if (state.plan === "basico") {
      titleEl.textContent = "Plano Básico — Raio-X da Infiltração";
      priceEl.textContent = "R$ 17,90 · à vista";
    } else {
      titleEl.textContent = "Plano Completo — Raio-X + 4 Bônus";
      priceEl.textContent = "R$ 27,90 · à vista";
    }
    if (fallbackEl) fallbackEl.href = baseHref;

    setView("form");
    // Pix sempre selecionado inicialmente ao abrir o modal.
    updateMethodUI("pix");

    var overlay = document.getElementById("ckOverlay");
    overlay.classList.add("ck-open");
    document.body.style.overflow = "hidden";

    // Carrega status de configuração em segundo plano para resposta rápida.
    loadConfig();
  }

  function closeModal() {
    stopPolling();
    var overlay = document.getElementById("ckOverlay");
    if (overlay) overlay.classList.remove("ck-open");
    document.body.style.overflow = "";
    if (state.sdkInstance && typeof state.sdkInstance.cleanupAntifraud === "function") {
      try {
        state.sdkInstance.cleanupAntifraud();
      } catch (e) {}
      state.antifraudReady = false;
    }
  }

  function bindModalEvents() {
    var overlay = document.getElementById("ckOverlay");
    document.getElementById("ckClose").addEventListener("click", closeModal);
    document.getElementById("ckDoneBtn").addEventListener("click", closeModal);
    document.getElementById("ckBackToForm").addEventListener("click", function () {
      stopPolling();
      setView("form");
    });

    overlay.addEventListener("click", function (e) {
      if (e.target === overlay) closeModal();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && overlay.classList.contains("ck-open")) closeModal();
    });

    document.querySelectorAll(".ck-tab").forEach(function (tab) {
      tab.addEventListener("click", function () {
        updateMethodUI(tab.getAttribute("data-ck-method"));
      });
    });

    document.getElementById("ckPhone").addEventListener("input", function (e) {
      e.target.value = formatPhone(e.target.value);
    });
    document.getElementById("ckDoc").addEventListener("input", function (e) {
      e.target.value = formatCpfCnpj(e.target.value);
    });
    document.getElementById("ckCardNumber").addEventListener("input", function (e) {
      e.target.value = formatCardNumber(e.target.value);
    });
    document.getElementById("ckCardExpiry").addEventListener("input", function (e) {
      e.target.value = formatExpiry(e.target.value);
    });
    document.getElementById("ckCardCvv").addEventListener("input", function (e) {
      e.target.value = onlyDigits(e.target.value).slice(0, 4);
    });

    document.getElementById("ckCopyBtn").addEventListener("click", async function () {
      var codeBox = document.getElementById("ckPixCode");
      var btn = document.getElementById("ckCopyBtn");
      var code = codeBox.value || "";
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
      } catch (e) {
        codeBox.select();
        document.execCommand("copy");
      }
      var prev = btn.textContent;
      btn.textContent = "CÓDIGO COPIADO ✓";
      setTimeout(function () {
        btn.textContent = prev;
      }, 2200);
    });

    document.getElementById("ckForm").addEventListener("submit", handleSubmit);
  }

  // Intercepta apenas cliques simples nos botões da Cakto na Página B.
  // O href original fica intacto (plano B com Ctrl/Cmd+clique ou sem JS).
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var link = e.target.closest ? e.target.closest('a[href*="pay.cakto.com.br"]') : null;
    if (!link) return;
    e.preventDefault();
    var plan = link.getAttribute("data-checkout") || "completo";
    openModal(plan, link.href);
  });
})();
