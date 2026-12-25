// Configuração central de checkout e UTMs (substitua pelos seus links Hotmart/Cakto/Kiwify quando cadastrar)
window.RAIOX_CONFIG = {
  checkoutBasico: "#planos",
  checkoutCompleto: "#planos",
};

document.addEventListener("DOMContentLoaded", () => {
  // 1. Repasse automático de parâmetros UTM pros links de checkout externos
  const currentSearch = window.location.search;
  document.querySelectorAll("[data-checkout]").forEach((btn) => {
    const type = btn.getAttribute("data-checkout");
    const targetUrl =
      type === "basico"
        ? window.RAIOX_CONFIG.checkoutBasico
        : window.RAIOX_CONFIG.checkoutCompleto;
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
