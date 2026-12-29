(() => {
  "use strict";

  const NAV_ITEMS = [
    { href: "/", key: "home", label: "Home" },
    { href: "/opportunities", key: "opportunities", label: "Opportunities" },
    { href: "/homes", key: "homes", label: "Old-age homes" },
    { href: "/how-it-works", key: "how-it-works", label: "How it works" }
  ];

  const HEART_SVG = `
    <svg class="brand-heart" width="17" height="16" viewBox="0 0 20 18" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M10 16.5C10 16.5 1.75 11.4 1.75 5.65C1.75 3.12 3.74 1.15 6.2 1.15C7.82 1.15 9.22 2.02 10 3.32C10.78 2.02 12.18 1.15 13.8 1.15C16.26 1.15 18.25 3.12 18.25 5.65C18.25 11.4 10 16.5 10 16.5Z" fill="currentColor" />
    </svg>
  `;

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatAppDate(isoLike) {
    if (!isoLike) return "—";
    const raw = String(isoLike);
    const normalized = raw.includes("T") ? raw : `${raw.replace(" ", "T")}Z`;
    const date = new Date(normalized);
    if (Number.isNaN(date.getTime())) return raw;
    return date.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric"
    });
  }

  function isCoordinatorRole(user) {
    return Boolean(user && (user.role === "home_coordinator" || user.role === "admin"));
  }

  async function api(path, options = {}) {
    const config = {
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {})
      },
      ...options
    };
    const res = await fetch(path, config);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  let toastTimer = null;
  function showToast(message) {
    let toast = document.getElementById("toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "toast";
      toast.className = "toast";
      toast.setAttribute("role", "status");
      toast.setAttribute("aria-live", "polite");
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 4200);
  }

  function setFormStatus(el, message, type = "") {
    if (!el) return;
    el.textContent = message;
    el.classList.remove("is-success", "is-error");
    if (type) el.classList.add(`is-${type}`);
  }

  const state = {
    user: null,
    coordinatorHome: null
  };

  function renderHeader(activePage) {
    const host = document.getElementById("appHeader");
    if (!host) return;

    const linksHtml = NAV_ITEMS.map(
      (item) =>
        `<a href="${item.href}" class="nav-link ${item.key === activePage ? "is-active" : ""}">${item.label}</a>`
    ).join("");

    const mobileLinksHtml = NAV_ITEMS.map(
      (item) =>
        `<a href="${item.href}" class="mobile-link ${item.key === activePage ? "is-active" : ""}">${item.label}</a>`
    ).join("");

    host.innerHTML = `
      <header class="site-nav" id="siteNav" aria-label="Primary Navigation">
        <div class="nav-inner">
          <a href="/" class="brand" aria-label="EverBond Home">
            ${HEART_SVG}
            <span class="brand-name">EverBond</span>
          </a>

          <nav class="nav-links" aria-label="Main Pages">
            ${linksHtml}
          </nav>

          <div class="nav-actions" id="navAuthArea"></div>

          <button
            type="button"
            class="mobile-menu-toggle"
            id="mobileMenuToggle"
            aria-label="Toggle navigation menu"
            aria-expanded="false"
            aria-controls="mobileDrawer"
          >
            <span></span>
            <span></span>
          </button>
        </div>

        <div class="mobile-drawer" id="mobileDrawer" aria-hidden="true">
          ${mobileLinksHtml}
          <div class="mobile-auth-stack" id="mobileAuthArea"></div>
        </div>
      </header>
    `;

    const siteNav = document.getElementById("siteNav");
    const updateScroll = () => {
      const y = window.scrollY || window.pageYOffset;
      siteNav?.classList.toggle("is-scrolled", y > 20);
    };
    window.addEventListener("scroll", updateScroll, { passive: true });
    updateScroll();

    const toggle = document.getElementById("mobileMenuToggle");
    const drawer = document.getElementById("mobileDrawer");
    toggle?.addEventListener("click", () => {
      const isOpen = drawer.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(isOpen));
      drawer.setAttribute("aria-hidden", String(!isOpen));
    });
    drawer?.addEventListener("click", (e) => {
      if (e.target.closest("a, button")) {
        drawer.classList.remove("is-open");
        toggle?.setAttribute("aria-expanded", "false");
        drawer.setAttribute("aria-hidden", "true");
      }
    });
  }

  function renderFooter() {
    const host = document.getElementById("appFooter");
    if (!host) return;
    host.innerHTML = `
      <footer class="site-footer">
        <div class="container footer-inner">
          <div class="footer-left">
            <a href="/" class="brand">
              ${HEART_SVG}
              <span class="brand-name">EverBond</span>
            </a>
            <span class="footer-note">No one should grow old alone.</span>
          </div>
          <div class="footer-links">
            <a href="/opportunities">Opportunities</a>
            <a href="/homes">Old-age homes</a>
            <a href="/how-it-works">How it works</a>
            <a href="/volunteer">Volunteer Portal</a>
            <a href="/coordinator" class="footer-accent-link">Coordinator Portal</a>
          </div>
          <p class="footer-copy">&copy; 2026 EverBond. Made with care across generations.</p>
        </div>
      </footer>
    `;
  }

  function renderNavAuth() {
    const navArea = document.getElementById("navAuthArea");
    const mobileArea = document.getElementById("mobileAuthArea");
    if (!navArea) return;

    const activePage = document.body.dataset.page || "home";
    const user = state.user;

    if (user && isCoordinatorRole(user)) {
      const initial = (user.name || "C").trim().charAt(0).toUpperCase();
      navArea.innerHTML = `
        <a href="/coordinator" class="nav-user-pill nav-user-pill--coord ${activePage === "coordinator" ? "is-current" : ""}">
          <span class="nav-avatar">${escapeHtml(initial)}</span>
          <span>Coordinator Dashboard</span>
        </a>
      `;
      if (mobileArea) {
        mobileArea.innerHTML = `<a href="/coordinator" class="btn-signin mobile-signin">Coordinator Dashboard</a>`;
      }
    } else if (user) {
      const initial = (user.name || "V").trim().charAt(0).toUpperCase();
      const firstName = (user.name || "Account").split(" ")[0];
      navArea.innerHTML = `
        <a href="/coordinator" class="btn-coord-nav ${activePage === "coordinator" ? "is-current" : ""}">Coordinator</a>
        <a href="/volunteer" class="nav-user-pill ${activePage === "volunteer" ? "is-current" : ""}">
          <span class="nav-avatar">${escapeHtml(initial)}</span>
          <span>${escapeHtml(firstName)} · Dashboard</span>
        </a>
      `;
      if (mobileArea) {
        mobileArea.innerHTML = `
          <a href="/coordinator" class="btn-coord-nav mobile-signin">Coordinator Login</a>
          <a href="/volunteer" class="btn-signin mobile-signin">My Dashboard (${escapeHtml(firstName)})</a>
        `;
      }
    } else {
      navArea.innerHTML = `
        <a href="/coordinator" class="btn-coord-nav ${activePage === "coordinator" ? "is-current" : ""}">Coordinator Login</a>
        <a href="/volunteer" class="btn-signin">Sign in</a>
      `;
      if (mobileArea) {
        mobileArea.innerHTML = `
          <a href="/coordinator" class="btn-coord-nav mobile-signin">Coordinator Login</a>
          <a href="/volunteer" class="btn-signin mobile-signin">Volunteer Sign in</a>
        `;
      }
    }
  }

  async function hydrateAuth() {
    try {
      const data = await api("/api/auth/me");
      state.user = data.authenticated ? data.user : null;
      state.coordinatorHome = data.coordinatorHome || null;
    } catch {
      state.user = null;
      state.coordinatorHome = null;
    }
    renderNavAuth();
    return state;
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    state.user = null;
    state.coordinatorHome = null;
    renderNavAuth();
    showToast("Signed out safely.");
  }

  function initRevealObserver() {
    if (!("IntersectionObserver" in window)) {
      document.querySelectorAll(".reveal-on-scroll").forEach((el) => el.classList.add("is-visible"));
      return;
    }
    const observer = new IntersectionObserver(
      (entries, obs) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 }
    );
    document.querySelectorAll(".reveal-on-scroll").forEach((el) => observer.observe(el));
  }

  let initializedPromise = null;
  function init() {
    if (initializedPromise) return initializedPromise;
    const activePage = document.body.dataset.page || "home";
    renderHeader(activePage);
    renderFooter();
    initRevealObserver();
    initializedPromise = hydrateAuth();
    return initializedPromise;
  }

  window.EverBond = {
    state,
    api,
    escapeHtml,
    formatAppDate,
    isCoordinatorRole,
    showToast,
    setFormStatus,
    hydrateAuth,
    renderNavAuth,
    logout,
    init
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
