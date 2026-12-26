// Configuração central de checkouts (Cakto e Wiapy) + repasse automático de UTMs.
// Basta colar seus links reais abaixo. Para testar checkout na mesma página sem duplicar HTML,
// use ?ck=cakto ou ?ck=wiapy na URL do anúncio (ex.: /obra?ck=wiapy).
window.RAIOX_CONFIG = {
  checkoutPadrao: "cakto", // "cakto" ou "wiapy"
  checkouts: {
    cakto: {
      basico: "#planos",   // Cole aqui o link Cakto do Plano Básico (R$ 17,90)
      completo: "#planos", // Cole aqui o link Cakto do Plano Completo (R$ 27,90)
    },
    wiapy: {
      basico: "#planos",   // Cole aqui o link Wiapy do Plano Básico (R$ 17,90)
      completo: "#planos", // Cole aqui o link Wiapy do Plano Completo (R$ 27,90)
    },
  },
};

document.addEventListener("DOMContentLoaded", () => {
  // 1. Seleção de checkout (?ck=cakto ou ?ck=wiapy) + repasse automático de UTMs
  const params = new URLSearchParams(window.location.search);
  const requestedCk = (params.get("ck") || "").toLowerCase();
  const activeCk =
    requestedCk && window.RAIOX_CONFIG.checkouts[requestedCk]
      ? requestedCk
      : window.RAIOX_CONFIG.checkoutPadrao;
  const links = window.RAIOX_CONFIG.checkouts[activeCk] || {};
  const currentSearch = window.location.search;

  document.querySelectorAll("[data-checkout]").forEach((btn) => {
    const type = btn.getAttribute("data-checkout");
    const targetUrl = type === "basico" ? links.basico : links.completo;
    if (targetUrl && targetUrl.startsWith("http")) {
      const sep = targetUrl.includes("?") ? "&" : "?";
      btn.setAttribute(
        "href",
        currentSearch ? `${targetUrl}${sep}${currentSearch.slice(1)}` : targetUrl
      );
    }
  });

  // 2. Carrossel horizontal "Veja por dentro"
  const track = document.getElementById("carouselTrack");
  const prevBtn = document.getElementById("carouselPrev");
  const nextBtn = document.getElementById("carouselNext");
  if (track && prevBtn && nextBtn) {
    prevBtn.addEventListener("click", () => {
      track.scrollBy({ left: -280, behavior: "smooth" });
    });
    nextBtn.addEventListener("click", () => {
      track.scrollBy({ left: 280, behavior: "smooth" });
    });
  }

  // 3. Lightbox para ampliar páginas internas ao tocar/clicar
  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightboxImg");
  const lightboxCap = document.getElementById("lightboxCap");
  const lightboxClose = document.getElementById("lightboxClose");

  if (lightbox && lightboxImg && lightboxCap) {
    document.querySelectorAll(".carousel-slide").forEach((slide) => {
      slide.addEventListener("click", () => {
        const img = slide.querySelector("img");
        const cap = slide.querySelector(".carousel-caption");
        lightboxImg.src = img.src;
        lightboxImg.alt = img.alt;
        lightboxCap.textContent = cap ? cap.textContent : "";
        lightbox.classList.add("open");
      });
    });

    const closeLb = () => lightbox.classList.remove("open");
    if (lightboxClose) lightboxClose.addEventListener("click", closeLb);
    lightbox.addEventListener("click", (e) => {
      if (e.target === lightbox) closeLb();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeLb();
    });
  }

  // 4. Acordeão de Perguntas Frequentes
  document.querySelectorAll(".faq-q").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = btn.closest(".faq-item");
      const wasOpen = item.classList.contains("open");
      document.querySelectorAll(".faq-item").forEach((el) => el.classList.remove("open"));
      if (!wasOpen) item.classList.add("open");
    });
  });
});
