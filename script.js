(() => {
  "use strict";

  const state = {
    user: null,
    coordinatorHome: null,
    opportunities: [],
    activeCategory: "All",
    searchQuery: "",
    authTab: "login",
    coordFilter: "all",
    coordSearch: ""
  };

  /* ------------------------------------------------------------------------
     API Client & Utility Helpers
     ------------------------------------------------------------------------ */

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

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  let toastTimer = null;
  function showToast(message) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 4200);
  }

  function formatAppDate(isoLike) {
    if (!isoLike) return "—";
    const normalized = String(isoLike).includes("T")
      ? String(isoLike)
      : `${String(isoLike).replace(" ", "T")}Z`;
    const date = new Date(normalized);
    if (Number.isNaN(date.getTime())) return String(isoLike);
    return date.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric"
    });
  }

  function isCoordinatorRole(user) {
    return Boolean(user && (user.role === "home_coordinator" || user.role === "admin"));
  }

  function setFormStatus(el, message, type = "") {
    if (!el) return;
    el.textContent = message;
    el.classList.remove("is-success", "is-error");
    if (type) el.classList.add(`is-${type}`);
  }

  /* ------------------------------------------------------------------------
     Navigation, Scroll Reveal & Mobile Drawer
     ------------------------------------------------------------------------ */

  const siteNav = document.getElementById("siteNav");
  const navLinks = Array.from(document.querySelectorAll(".nav-link"));
  const sections = navLinks
    .map((link) => document.querySelector(link.getAttribute("href")))
    .filter(Boolean);

  const updateNavOnScroll = () => {
    const scrollY = window.scrollY || window.pageYOffset;
    if (siteNav) siteNav.classList.toggle("is-scrolled", scrollY > 24);
    if (scrollY < 180) {
      navLinks.forEach((link) => link.classList.remove("is-active"));
    }
  };
  window.addEventListener("scroll", updateNavOnScroll, { passive: true });
  updateNavOnScroll();

  if ("IntersectionObserver" in window) {
    const revealObserver = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );
    document.querySelectorAll(".reveal-on-scroll").forEach((el) => revealObserver.observe(el));

    const sectionObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const id = `#${entry.target.id}`;
            navLinks.forEach((link) => {
              link.classList.toggle("is-active", link.getAttribute("href") === id);
            });
          }
        });
      },
      { rootMargin: "-42% 0px -48% 0px" }
    );
    sections.forEach((sec) => sectionObserver.observe(sec));
  } else {
    document.querySelectorAll(".reveal-on-scroll").forEach((el) => el.classList.add("is-visible"));
  }

  const mobileToggle = document.getElementById("mobileMenuToggle");
  const mobileDrawer = document.getElementById("mobileDrawer");

  const closeMobileMenu = () => {
    if (!mobileToggle || !mobileDrawer) return;
    mobileToggle.setAttribute("aria-expanded", "false");
    mobileDrawer.classList.remove("is-open");
    mobileDrawer.setAttribute("aria-hidden", "true");
  };

  if (mobileToggle && mobileDrawer) {
    mobileToggle.addEventListener("click", () => {
      const isOpen = mobileDrawer.classList.toggle("is-open");
      mobileToggle.setAttribute("aria-expanded", String(isOpen));
      mobileDrawer.setAttribute("aria-hidden", String(!isOpen));
    });
    mobileDrawer.addEventListener("click", (e) => {
      if (e.target.closest("a, button")) closeMobileMenu();
    });
  }

  /* ------------------------------------------------------------------------
     Modal & Drawer Management
     ------------------------------------------------------------------------ */

  const authModal = document.getElementById("authModal");
  const applyModal = document.getElementById("applyModal");
  const partnerModal = document.getElementById("partnerModal");
  const dashboardDrawer = document.getElementById("dashboardDrawer");
  const coordAuthModal = document.getElementById("coordAuthModal");
  const coordDashboardModal = document.getElementById("coordDashboardModal");

  const allOverlays = [
    authModal,
    applyModal,
    partnerModal,
    dashboardDrawer,
    coordAuthModal,
    coordDashboardModal
  ];

  const closeAllOverlays = () => {
    allOverlays.forEach((el) => {
      if (!el) return;
      el.classList.remove("is-open");
      el.setAttribute("aria-hidden", "true");
    });
  };

  const openOverlay = (el) => {
    closeAllOverlays();
    if (!el) return;
    el.classList.add("is-open");
    el.setAttribute("aria-hidden", "false");
  };

  allOverlays.forEach((overlay) => {
    if (!overlay) return;
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay || e.target.closest("[data-close-modal]")) {
        closeAllOverlays();
      }
    });
  });

  document.getElementById("closeDashboardBtn")?.addEventListener("click", closeAllOverlays);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeAllOverlays();
      closeMobileMenu();
    }
  });

  /* ------------------------------------------------------------------------
     Live Stats, Stories & Partner Homes Rendering
     ------------------------------------------------------------------------ */

  function renderStats(stats) {
    if (!stats) return;
    const fmt = (n) => Number(n).toLocaleString("en-US");
    const elHomes = document.getElementById("statHomes");
    const elVols = document.getElementById("statVolunteers");
    const elHours = document.getElementById("statHours");
    const elRate = document.getElementById("statBondRate");
    if (elHomes) elHomes.textContent = `${fmt(stats.verifiedHomes)}+`;
    if (elVols) elVols.textContent = `${fmt(stats.activeVolunteers)}+`;
    if (elHours) elHours.textContent = fmt(stats.sharedHours);
    if (elRate) elRate.textContent = `${stats.lastingBondRate}%`;
  }

  async function loadStats() {
    try {
      const { stats } = await api("/api/stats");
      renderStats(stats);
    } catch (err) {
      console.error("Failed to load stats:", err);
    }
  }

  async function loadStories() {
    const stack = document.getElementById("storiesStack");
    if (!stack) return;
    try {
      const { stories } = await api("/api/stories");
      stack.innerHTML = stories
        .map(
          (s, idx) => `
            <blockquote class="story-card ${idx % 2 === 1 ? "story-card--tinted" : ""}">
              <p>&ldquo;${escapeHtml(s.quote)}&rdquo;</p>
              <footer>
                <strong>${escapeHtml(s.author_name)}</strong>
                <span>${escapeHtml(s.author_role)}, ${escapeHtml(s.home_name)}</span>
              </footer>
            </blockquote>
          `
        )
        .join("");
    } catch (err) {
      console.error("Failed to load stories:", err);
    }
  }

  async function loadHomes() {
    const grid = document.getElementById("homesGrid");
    const countLabel = document.getElementById("homesCountLabel");
    if (!grid) return;
    try {
      const { homes } = await api("/api/homes");
      if (countLabel) {
        countLabel.textContent = `${homes.length} featured verified residences`;
      }
      grid.innerHTML = homes
        .map(
          (h) => `
            <article class="home-card">
              <div class="home-card-top">
                <span class="home-city">${escapeHtml(h.city)}</span>
                <span class="home-residents">${escapeHtml(h.residentsCount)} residents</span>
              </div>
              <h4>${escapeHtml(h.name)}</h4>
              <p>${escapeHtml(h.about)}</p>
              <div class="home-meta-foot">
                <span>Coordinator: ${escapeHtml(h.coordinatorName)}</span>
                <strong>${h.openOpportunities} open ${h.openOpportunities === 1 ? "role" : "roles"}</strong>
              </div>
            </article>
          `
        )
        .join("");
    } catch (err) {
      console.error("Failed to load homes:", err);
    }
  }

  /* ------------------------------------------------------------------------
     Live Opportunities Explorer (Filter + Search + Apply)
     ------------------------------------------------------------------------ */

  const oppGrid = document.getElementById("oppGrid");
  const filterChips = Array.from(document.querySelectorAll(".filter-chip"));
  const oppSearchInput = document.getElementById("oppSearchInput");

  function renderOpportunities(opportunities) {
    if (!oppGrid) return;
    if (!opportunities.length) {
      oppGrid.innerHTML = `
        <div class="opp-empty">
          <p>No volunteer opportunities matched your filter.</p>
          <button type="button" class="btn-plum-outline" id="resetOppFiltersBtn">Show all opportunities</button>
        </div>
      `;
      document.getElementById("resetOppFiltersBtn")?.addEventListener("click", () => {
        state.activeCategory = "All";
        state.searchQuery = "";
        if (oppSearchInput) oppSearchInput.value = "";
        syncFilterChips();
        loadOpportunities();
      });
      return;
    }

    oppGrid.innerHTML = opportunities
      .map((opp) => {
        const isFull = opp.spotsLeft <= 0 || opp.status === "filled";
        return `
          <article class="opp-card" data-category="${escapeHtml(opp.category)}">
            <div class="opp-card-top">
              <span class="opp-tag">${escapeHtml(opp.category)}</span>
              <span class="opp-schedule">${escapeHtml(opp.schedule)}</span>
            </div>
            <h3>${escapeHtml(opp.title)}</h3>
            <p>${escapeHtml(opp.description)}</p>
            <div class="opp-card-foot">
              <div class="opp-home">
                <span>${escapeHtml(opp.homeName)} · ${escapeHtml(opp.homeCity)}</span>
                <span class="opp-spots">
                  ${isFull ? "All spots filled" : `${opp.spotsLeft} of ${opp.spotsTotal} spots open`}
                </span>
              </div>
              <button
                type="button"
                class="opp-apply"
                data-open-apply="${opp.id}"
                ${isFull ? "disabled" : ""}
              >
                ${isFull ? "Filled" : "Apply &rarr;"}
              </button>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function syncFilterChips() {
    filterChips.forEach((chip) => {
      chip.classList.toggle("is-active", chip.getAttribute("data-filter") === state.activeCategory);
    });
  }

  async function loadOpportunities() {
    const params = new URLSearchParams();
    if (state.activeCategory && state.activeCategory !== "All") {
      params.set("category", state.activeCategory);
    }
    if (state.searchQuery.trim()) {
      params.set("q", state.searchQuery.trim());
    }
    try {
      const { opportunities } = await api(`/api/opportunities?${params.toString()}`);
      if (state.activeCategory === "All" && !state.searchQuery.trim()) {
        state.opportunities = opportunities;
      }
      renderOpportunities(opportunities);
    } catch (err) {
      if (oppGrid) {
        oppGrid.innerHTML = `<div class="opp-empty">Unable to load opportunities right now. Please refresh.</div>`;
      }
      console.error("Failed to load opportunities:", err);
    }
  }

  filterChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      state.activeCategory = chip.getAttribute("data-filter") || "All";
      syncFilterChips();
      loadOpportunities();
    });
  });

  document.querySelectorAll("[data-category-jump]").forEach((link) => {
    link.addEventListener("click", () => {
      const cat = link.getAttribute("data-category-jump");
      if (cat) {
        state.activeCategory = cat;
        state.searchQuery = "";
        if (oppSearchInput) oppSearchInput.value = "";
        syncFilterChips();
        loadOpportunities();
      }
    });
  });

  let searchTimer = null;
  oppSearchInput?.addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadOpportunities(), 220);
  });

  /* ------------------------------------------------------------------------
     Authentication State & Auth Modal
     ------------------------------------------------------------------------ */

  const authForm = document.getElementById("authForm");
  const authTabs = Array.from(document.querySelectorAll(".auth-tab"));
  const authNameField = document.getElementById("authNameField");
  const authExtraFields = document.getElementById("authExtraFields");
  const authModalTitle = document.getElementById("authModalTitle");
  const authModalSubtitle = document.getElementById("authModalSubtitle");
  const authSubmitBtn = document.getElementById("authSubmitBtn");
  const authStatus = document.getElementById("authStatus");
  const demoAccountsBox = document.getElementById("demoAccountsBox");

  function setAuthTab(tab) {
    state.authTab = tab === "register" ? "register" : "login";
    const isReg = state.authTab === "register";

    authTabs.forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-auth-tab") === state.authTab);
    });
    authNameField?.classList.toggle("is-hidden", !isReg);
    authExtraFields?.classList.toggle("is-hidden", !isReg);
    demoAccountsBox?.classList.toggle("is-hidden", isReg);

    const nameInput = authForm?.querySelector('input[name="name"]');
    if (nameInput) nameInput.required = isReg;

    if (authModalTitle) authModalTitle.textContent = isReg ? "Join EverBond" : "Welcome back";
    if (authModalSubtitle) {
      authModalSubtitle.textContent = isReg
        ? "Create your free volunteer or old-age home coordinator account."
        : "Sign in to manage your visits, applications, or partner residence.";
    }
    if (authSubmitBtn) {
      authSubmitBtn.querySelector("span").textContent = isReg ? "Create account" : "Sign in";
    }
    setFormStatus(authStatus, "");
  }

  authTabs.forEach((btn) => {
    btn.addEventListener("click", () => setAuthTab(btn.getAttribute("data-auth-tab")));
  });

  document.querySelectorAll("[data-demo-user]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setAuthTab("login");
      const kind = btn.getAttribute("data-demo-user");
      const emailInput = authForm.querySelector('input[name="email"]');
      const passInput = authForm.querySelector('input[name="password"]');
      emailInput.value = kind === "coordinator" ? "ananya@willowbrook.org" : "maya@everbond.org";
      passInput.value = "EverBond2026!";
      setFormStatus(authStatus, "Demo credentials filled — click Sign in to continue.");
    });
  });

  function renderNavAuth() {
    const navArea = document.getElementById("navAuthArea");
    const mobileArea = document.getElementById("mobileAuthArea");
    if (!navArea) return;

    if (state.user) {
      const initial = (state.user.name || "E").trim().charAt(0).toUpperCase();
      const firstName = (state.user.name || "Account").split(" ")[0];
      if (isCoordinatorRole(state.user)) {
        navArea.innerHTML = `
          <button type="button" class="nav-user-pill nav-user-pill--coord" id="openCoordDashNavBtn">
            <span class="nav-avatar">${escapeHtml(initial)}</span>
            <span>Coordinator Dashboard</span>
          </button>
        `;
        if (mobileArea) {
          mobileArea.innerHTML = `
            <button type="button" class="btn-signin mobile-signin" id="openCoordDashMobileBtn">
              Coordinator Dashboard (${escapeHtml(firstName)})
            </button>
          `;
        }
        document.getElementById("openCoordDashNavBtn")?.addEventListener("click", openCoordinatorDashboard);
        document.getElementById("openCoordDashMobileBtn")?.addEventListener("click", openCoordinatorDashboard);
      } else {
        navArea.innerHTML = `
          <button type="button" class="btn-coord-nav" data-open-coord-login>Coordinator Login</button>
          <button type="button" class="nav-user-pill" id="openDashboardBtn">
            <span class="nav-avatar">${escapeHtml(initial)}</span>
            <span>${escapeHtml(firstName)} · Dashboard</span>
          </button>
        `;
        if (mobileArea) {
          mobileArea.innerHTML = `
            <button type="button" class="btn-coord-nav mobile-signin" data-open-coord-login>Coordinator Login</button>
            <button type="button" class="btn-signin mobile-signin" id="openDashboardMobileBtn">
              Open Dashboard (${escapeHtml(firstName)})
            </button>
          `;
        }
        document.getElementById("openDashboardBtn")?.addEventListener("click", openDashboard);
        document.getElementById("openDashboardMobileBtn")?.addEventListener("click", openDashboard);
      }
    } else {
      navArea.innerHTML = `
        <button type="button" class="btn-coord-nav" data-open-coord-login>Coordinator Login</button>
        <button type="button" class="btn-signin" data-open-auth="login">Sign in</button>
      `;
      if (mobileArea) {
        mobileArea.innerHTML = `
          <button type="button" class="btn-coord-nav mobile-signin" data-open-coord-login>Coordinator Login</button>
          <button type="button" class="btn-signin mobile-signin" data-open-auth="login">Sign in</button>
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
  }

  authForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const formData = new FormData(authForm);
    const payload = Object.fromEntries(formData.entries());
    const endpoint = state.authTab === "register" ? "/api/auth/register" : "/api/auth/login";

    authSubmitBtn.disabled = true;
    setFormStatus(authStatus, "Please wait...");

    try {
      const data = await api(endpoint, { method: "POST", body: JSON.stringify(payload) });
      state.user = data.user;
      if (data.stats) renderStats(data.stats);
      await hydrateAuth();
      authForm.reset();
      closeAllOverlays();
      showToast(data.message || "Signed in!");
      if (isCoordinatorRole(state.user)) {
        openCoordinatorDashboard();
      }
    } catch (err) {
      setFormStatus(authStatus, err.message, "error");
    } finally {
      authSubmitBtn.disabled = false;
    }
  });

  async function handleLogout() {
    try {
      await api("/api/auth/logout", { method: "POST" });
      state.user = null;
      state.coordinatorHome = null;
      renderNavAuth();
      closeAllOverlays();
      showToast("Signed out safely.");
    } catch (err) {
      showToast(err.message);
    }
  }

  document.getElementById("dashLogoutBtn")?.addEventListener("click", handleLogout);

  /* ------------------------------------------------------------------------
     Volunteer Application Modal
     ------------------------------------------------------------------------ */

  const applyForm = document.getElementById("applyForm");
  const applyOppSelect = document.getElementById("applyOppSelect");
  const applyNameInput = document.getElementById("applyNameInput");
  const applyEmailInput = document.getElementById("applyEmailInput");
  const applySubmitBtn = document.getElementById("applySubmitBtn");
  const applyStatus = document.getElementById("applyStatus");

  async function openApplyModal(preselectedOppId) {
    if (!state.opportunities.length) {
      try {
        const { opportunities } = await api("/api/opportunities");
        state.opportunities = opportunities;
      } catch {
        // handled below
      }
    }

    const openOpps = state.opportunities.filter((o) => o.spotsLeft > 0 && o.status !== "filled");
    if (applyOppSelect) {
      if (!openOpps.length) {
        applyOppSelect.innerHTML = `<option value="">No open opportunities available right now</option>`;
      } else {
        applyOppSelect.innerHTML = openOpps
          .map(
            (o) =>
              `<option value="${o.id}">${escapeHtml(o.title)} — ${escapeHtml(o.homeName)} (${o.spotsLeft} left)</option>`
          )
          .join("");
        if (preselectedOppId) {
          applyOppSelect.value = String(preselectedOppId);
        }
      }
    }

    applyForm?.reset();
    if (preselectedOppId && applyOppSelect) {
      applyOppSelect.value = String(preselectedOppId);
    }
    if (state.user) {
      if (applyNameInput) applyNameInput.value = state.user.name || "";
      if (applyEmailInput) applyEmailInput.value = state.user.email || "";
    }
    setFormStatus(applyStatus, "");
    openOverlay(applyModal);
  }

  applyForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const formData = new FormData(applyForm);
    const payload = {
      opportunityId: Number(formData.get("opportunityId")),
      name: formData.get("name"),
      email: formData.get("email"),
      phone: formData.get("phone"),
      availability: formData.get("availability"),
      message: formData.get("message")
    };

    applySubmitBtn.disabled = true;
    setFormStatus(applyStatus, "Sending application...");

    try {
      const data = await api("/api/applications", { method: "POST", body: JSON.stringify(payload) });
      setFormStatus(applyStatus, data.message, "success");
      if (data.stats) renderStats(data.stats);
      await Promise.all([loadOpportunities(), loadHomes()]);
      showToast(data.message);
      setTimeout(() => closeAllOverlays(), 1200);
    } catch (err) {
      setFormStatus(applyStatus, err.message, "error");
    } finally {
      applySubmitBtn.disabled = false;
    }
  });

  /* ------------------------------------------------------------------------
     Partner Old-Age Home Modal
     ------------------------------------------------------------------------ */

  const partnerForm = document.getElementById("partnerForm");
  const partnerSubmitBtn = document.getElementById("partnerSubmitBtn");
  const partnerStatus = document.getElementById("partnerStatus");

  partnerForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const formData = new FormData(partnerForm);
    const payload = {
      homeName: formData.get("homeName"),
      city: formData.get("city"),
      contactName: formData.get("contactName"),
      contactEmail: formData.get("contactEmail"),
      phone: formData.get("phone"),
      residentsCount: Number(formData.get("residentsCount")),
      primaryNeeds: formData.get("primaryNeeds"),
      notes: formData.get("notes")
    };

    partnerSubmitBtn.disabled = true;
    setFormStatus(partnerStatus, "Submitting partnership request...");

    try {
      const data = await api("/api/homes/partner", { method: "POST", body: JSON.stringify(payload) });
      setFormStatus(partnerStatus, data.message, "success");
      if (data.stats) renderStats(data.stats);
      partnerForm.reset();
      showToast(data.message);
      setTimeout(() => closeAllOverlays(), 1400);
    } catch (err) {
      setFormStatus(partnerStatus, err.message, "error");
    } finally {
      partnerSubmitBtn.disabled = false;
    }
  });

  /* ------------------------------------------------------------------------
     Member & Coordinator Dashboard Drawer
     ------------------------------------------------------------------------ */

  const dashRoleBadge = document.getElementById("dashRoleBadge");
  const dashboardTitle = document.getElementById("dashboardTitle");
  const dashUserEmail = document.getElementById("dashUserEmail");
  const coordinatorSection = document.getElementById("coordinatorSection");
  const dashHomeName = document.getElementById("dashHomeName");
  const incomingAppsList = document.getElementById("incomingAppsList");
  const myAppsList = document.getElementById("myAppsList");
  const postOppForm = document.getElementById("postOppForm");
  const postOppStatus = document.getElementById("postOppStatus");

  async function refreshDashboardData() {
    const data = await api("/api/applications/mine");
    const { user, coordinatorHome, applications, incomingApplications } = data;

    if (dashRoleBadge) {
      if (user.role === "admin") {
        dashRoleBadge.textContent = "Admin Coordinator";
      } else if (user.role === "home_coordinator") {
        dashRoleBadge.textContent = "Home Coordinator";
      } else {
        dashRoleBadge.textContent = "Volunteer";
      }
    }
    if (dashboardTitle) dashboardTitle.textContent = user.name;
    if (dashUserEmail) dashUserEmail.textContent = `${user.email}${user.city ? ` · ${user.city}` : ""}`;

    // Personal applications list
    if (myAppsList) {
      if (!applications.length) {
        myAppsList.innerHTML = `<div class="dash-empty">You haven't applied to any visits yet. Pick an open role to get started.</div>`;
      } else {
        myAppsList.innerHTML = applications
          .map(
            (app) => `
              <article class="dash-card">
                <div class="dash-card-top">
                  <h4>${escapeHtml(app.opportunity_title)}</h4>
                  <span class="status-pill status-pill--${escapeHtml(app.status)}">${escapeHtml(app.status)}</span>
                </div>
                <p class="dash-meta">${escapeHtml(app.home_name)} (${escapeHtml(app.home_city)}) · ${escapeHtml(app.schedule)}</p>
                <p class="dash-meta">Applied: ${escapeHtml(formatAppDate(app.created_at))} · Availability: ${escapeHtml(app.availability)}</p>
                ${app.message ? `<p class="dash-note">${escapeHtml(app.message)}</p>` : ""}
                ${
                  app.status === "pending" || app.status === "approved"
                    ? `<div class="dash-actions">
                         <button type="button" class="dash-mini-btn" data-app-status-id="${app.id}" data-next-status="withdrawn">
                           Withdraw application
                         </button>
                       </div>`
                    : ""
                }
              </article>
            `
          )
          .join("");
      }
    }

    // Coordinator section
    const isCoord = user.role === "home_coordinator" || user.role === "admin";
    coordinatorSection?.classList.toggle("is-hidden", !isCoord);
    if (isCoord) {
      if (dashHomeName) {
        dashHomeName.textContent = coordinatorHome ? coordinatorHome.name : "Partner Network";
      }
      if (incomingAppsList) {
        if (!incomingApplications.length) {
          incomingAppsList.innerHTML = `<div class="dash-empty">No incoming volunteer requests yet for your residence.</div>`;
        } else {
          incomingAppsList.innerHTML = incomingApplications
            .map(
              (app) => `
                <article class="dash-card">
                  <div class="dash-card-top">
                    <h4>${escapeHtml(app.applicant_name)} · ${escapeHtml(app.opportunity_title)}</h4>
                    <span class="status-pill status-pill--${escapeHtml(app.status)}">${escapeHtml(app.status)}</span>
                  </div>
                  <p class="dash-meta">${escapeHtml(app.applicant_email)}${app.phone ? ` · ${escapeHtml(app.phone)}` : ""}</p>
                  <p class="dash-meta">Availability: ${escapeHtml(app.availability)}</p>
                  ${app.message ? `<p class="dash-note">${escapeHtml(app.message)}</p>` : ""}
                  <div class="dash-actions">
                    ${
                      app.status === "pending"
                        ? `<button type="button" class="coord-btn-approve" data-app-status-id="${app.id}" data-next-status="approved">Approve</button>
                           <button type="button" class="coord-btn-reject" data-app-status-id="${app.id}" data-next-status="rejected">Reject</button>`
                        : ""
                    }
                    ${
                      app.status === "approved"
                        ? `<button type="button" class="dash-mini-btn dash-mini-btn--primary" data-app-status-id="${app.id}" data-next-status="completed">Mark completed</button>`
                        : ""
                    }
                  </div>
                </article>
              `
            )
            .join("");
        }
      }
    }
  }

  async function openDashboard() {
    if (!state.user) {
      setAuthTab("login");
      openOverlay(authModal);
      return;
    }
    openOverlay(dashboardDrawer);
    try {
      await refreshDashboardData();
    } catch (err) {
      showToast(err.message);
    }
  }

  dashboardDrawer?.addEventListener("click", async (e) => {
    const statusBtn = e.target.closest("[data-app-status-id]");
    if (!statusBtn) return;
    const appId = statusBtn.getAttribute("data-app-status-id");
    const nextStatus = statusBtn.getAttribute("data-next-status");
    statusBtn.disabled = true;
    try {
      const data = await api(`/api/applications/${appId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus })
      });
      if (data.stats) renderStats(data.stats);
      await Promise.all([refreshDashboardData(), loadOpportunities(), loadHomes()]);
      showToast(data.message);
    } catch (err) {
      showToast(err.message);
      statusBtn.disabled = false;
    }
  });

  postOppForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const formData = new FormData(postOppForm);
    const payload = {
      title: formData.get("title"),
      category: formData.get("category"),
      spotsTotal: Number(formData.get("spotsTotal")),
      schedule: formData.get("schedule"),
      description: formData.get("description")
    };
    setFormStatus(postOppStatus, "Publishing...");
    try {
      const data = await api("/api/opportunities", { method: "POST", body: JSON.stringify(payload) });
      setFormStatus(postOppStatus, data.message, "success");
      postOppForm.reset();
      if (data.stats) renderStats(data.stats);
      await Promise.all([loadOpportunities(), loadHomes()]);
      showToast(data.message);
    } catch (err) {
      setFormStatus(postOppStatus, err.message, "error");
    }
  });

  /* ------------------------------------------------------------------------
     Separate Coordinator / Admin Login & Dedicated Dashboard
     ------------------------------------------------------------------------ */

  const coordAuthForm = document.getElementById("coordAuthForm");
  const coordEmailInput = document.getElementById("coordEmailInput");
  const coordPasswordInput = document.getElementById("coordPasswordInput");
  const coordAuthSubmitBtn = document.getElementById("coordAuthSubmitBtn");
  const coordAuthStatus = document.getElementById("coordAuthStatus");

  const coordDashBadge = document.getElementById("coordDashBadge");
  const coordDashTitle = document.getElementById("coordDashTitle");
  const coordDashMeta = document.getElementById("coordDashMeta");
  const coordStatTotal = document.getElementById("coordStatTotal");
  const coordStatPending = document.getElementById("coordStatPending");
  const coordStatApproved = document.getElementById("coordStatApproved");
  const coordStatRejected = document.getElementById("coordStatRejected");
  const coordAppsTableBody = document.getElementById("coordAppsTableBody");
  const coordFilterTabs = Array.from(document.querySelectorAll("[data-coord-filter]"));
  const coordSearchInput = document.getElementById("coordSearchInput");
  const coordPostOppBox = document.getElementById("coordPostOppBox");
  const coordPostOppForm = document.getElementById("coordPostOppForm");
  const coordPostOppStatus = document.getElementById("coordPostOppStatus");

  function openCoordinatorLogin() {
    setFormStatus(coordAuthStatus, "");
    openOverlay(coordAuthModal);
  }

  document.querySelectorAll("[data-fill-coord]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.getAttribute("data-fill-coord");
      if (mode === "home") {
        coordEmailInput.value = "ananya@willowbrook.org";
        coordPasswordInput.value = "EverBond2026!";
      } else {
        coordEmailInput.value = "coordinator@everbond.org";
        coordPasswordInput.value = "Coordinator2026!";
      }
      setFormStatus(coordAuthStatus, "Coordinator credentials filled — click Sign in to continue.");
    });
  });

  coordAuthForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const formData = new FormData(coordAuthForm);
    const payload = {
      email: formData.get("email"),
      password: formData.get("password")
    };

    coordAuthSubmitBtn.disabled = true;
    setFormStatus(coordAuthStatus, "Verifying coordinator account...");

    try {
      const data = await api("/api/auth/login", { method: "POST", body: JSON.stringify(payload) });
      if (!isCoordinatorRole(data.user)) {
        await api("/api/auth/logout", { method: "POST" }).catch(() => {});
        state.user = null;
        state.coordinatorHome = null;
        renderNavAuth();
        setFormStatus(
          coordAuthStatus,
          "This portal is restricted to Coordinator / Admin accounts. Please use Volunteer Sign in.",
          "error"
        );
        return;
      }

      state.user = data.user;
      await hydrateAuth();
      coordAuthForm.reset();
      showToast(`Signed in as ${data.user.name}.`);
      openCoordinatorDashboard();
    } catch (err) {
      setFormStatus(coordAuthStatus, err.message, "error");
    } finally {
      coordAuthSubmitBtn.disabled = false;
    }
  });

  function renderCoordinatorStats(stats) {
    if (!stats) return;
    if (coordStatTotal) coordStatTotal.textContent = String(stats.total ?? 0);
    if (coordStatPending) coordStatPending.textContent = String(stats.pending ?? 0);
    if (coordStatApproved) coordStatApproved.textContent = String(stats.approved ?? 0);
    if (coordStatRejected) coordStatRejected.textContent = String(stats.rejected ?? 0);
  }

  function renderCoordinatorTable(applications) {
    if (!coordAppsTableBody) return;
    if (!applications.length) {
      coordAppsTableBody.innerHTML = `
        <tr>
          <td colspan="5" class="coord-empty-cell">No volunteer applications found for this filter.</td>
        </tr>
      `;
      return;
    }

    coordAppsTableBody.innerHTML = applications
      .map((app) => {
        const statusLabel = app.status.charAt(0).toUpperCase() + app.status.slice(1);
        let actionsHtml = `<span class="coord-action-done">No actions</span>`;
        if (app.status === "pending") {
          actionsHtml = `
            <div class="coord-action-group">
              <button type="button" class="coord-btn-approve" data-coord-action-id="${app.id}" data-next-status="approved">
                Approve
              </button>
              <button type="button" class="coord-btn-reject" data-coord-action-id="${app.id}" data-next-status="rejected">
                Reject
              </button>
            </div>
          `;
        } else if (app.status === "approved") {
          actionsHtml = `
            <div class="coord-action-group">
              <button type="button" class="dash-mini-btn dash-mini-btn--primary" data-coord-action-id="${app.id}" data-next-status="completed">
                Mark Completed
              </button>
            </div>
          `;
        }

        return `
          <tr>
            <td>
              <span class="coord-cell-primary">${escapeHtml(app.applicant_name)}</span>
              <span class="coord-cell-sub">${escapeHtml(app.applicant_email)}${app.phone ? ` · ${escapeHtml(app.phone)}` : ""}</span>
              ${app.message ? `<span class="coord-cell-note">${escapeHtml(app.message)}</span>` : ""}
            </td>
            <td>
              <span class="coord-cell-primary">${escapeHtml(app.opportunity_title)}</span>
              <span class="coord-cell-sub">${escapeHtml(app.home_name)} · ${escapeHtml(app.home_city)}</span>
              <span class="coord-cell-sub">${escapeHtml(app.category)} · ${escapeHtml(app.availability)}</span>
            </td>
            <td>
              <span class="coord-cell-primary">${escapeHtml(formatAppDate(app.created_at))}</span>
            </td>
            <td>
              <span class="status-pill status-pill--${escapeHtml(app.status)}">${escapeHtml(statusLabel)}</span>
            </td>
            <td>${actionsHtml}</td>
          </tr>
        `;
      })
      .join("");
  }

  function syncCoordFilterTabs() {
    coordFilterTabs.forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-coord-filter") === state.coordFilter);
    });
  }

  async function refreshCoordinatorDashboard() {
    const params = new URLSearchParams();
    if (state.coordFilter && state.coordFilter !== "all") {
      params.set("status", state.coordFilter);
    }
    if (state.coordSearch.trim()) {
      params.set("q", state.coordSearch.trim());
    }

    const data = await api(`/api/coordinator/applications?${params.toString()}`);
    if (coordDashBadge) {
      coordDashBadge.textContent =
        data.scope === "all"
          ? "Admin · All Partner Homes"
          : `Coordinator · ${data.coordinatorHome ? data.coordinatorHome.name : "Assigned Home"}`;
    }
    if (coordDashTitle) {
      coordDashTitle.textContent = `${data.user.name} — Dashboard`;
    }
    if (coordDashMeta) {
      coordDashMeta.textContent =
        data.scope === "all"
          ? `${data.user.email} · Viewing all volunteer applications across every verified home.`
          : `${data.user.email} · Viewing volunteer applications for ${data.coordinatorHome ? data.coordinatorHome.name : "your partner home"}.`;
    }

    renderCoordinatorStats(data.stats);
    renderCoordinatorTable(data.applications);
  }

  async function openCoordinatorDashboard() {
    if (!isCoordinatorRole(state.user)) {
      openCoordinatorLogin();
      return;
    }
    openOverlay(coordDashboardModal);
    try {
      await refreshCoordinatorDashboard();
    } catch (err) {
      showToast(err.message);
      if (coordAppsTableBody) {
        coordAppsTableBody.innerHTML = `<tr><td colspan="5" class="coord-empty-cell">${escapeHtml(err.message)}</td></tr>`;
      }
    }
  }

  coordFilterTabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.coordFilter = btn.getAttribute("data-coord-filter") || "all";
      syncCoordFilterTabs();
      refreshCoordinatorDashboard().catch((err) => showToast(err.message));
    });
  });

  let coordSearchTimer = null;
  coordSearchInput?.addEventListener("input", (e) => {
    state.coordSearch = e.target.value;
    clearTimeout(coordSearchTimer);
    coordSearchTimer = setTimeout(() => {
      refreshCoordinatorDashboard().catch((err) => showToast(err.message));
    }, 220);
  });

  coordDashboardModal?.addEventListener("click", async (e) => {
    const actionBtn = e.target.closest("[data-coord-action-id]");
    if (!actionBtn) return;

    const appId = actionBtn.getAttribute("data-coord-action-id");
    const nextStatus = actionBtn.getAttribute("data-next-status");
    const group = actionBtn.closest(".coord-action-group");
    if (group) {
      group.querySelectorAll("button").forEach((b) => {
        b.disabled = true;
      });
    }

    try {
      const data = await api(`/api/applications/${appId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus })
      });
      if (data.stats) renderStats(data.stats);
      await Promise.all([refreshCoordinatorDashboard(), loadOpportunities(), loadHomes()]);
      showToast(data.message);
    } catch (err) {
      showToast(err.message);
      if (group) {
        group.querySelectorAll("button").forEach((b) => {
          b.disabled = false;
        });
      }
    }
  });

  document.getElementById("coordRefreshBtn")?.addEventListener("click", () => {
    refreshCoordinatorDashboard()
      .then(() => showToast("Applications refreshed."))
      .catch((err) => showToast(err.message));
  });

  document.getElementById("coordLogoutBtn")?.addEventListener("click", handleLogout);

  document.getElementById("coordTogglePostBtn")?.addEventListener("click", () => {
    coordPostOppBox?.classList.toggle("is-hidden");
    setFormStatus(coordPostOppStatus, "");
  });

  document.getElementById("coordCancelPostBtn")?.addEventListener("click", () => {
    coordPostOppBox?.classList.add("is-hidden");
    setFormStatus(coordPostOppStatus, "");
  });

  coordPostOppForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const formData = new FormData(coordPostOppForm);
    const payload = {
      title: formData.get("title"),
      category: formData.get("category"),
      spotsTotal: Number(formData.get("spotsTotal")),
      schedule: formData.get("schedule"),
      description: formData.get("description")
    };
    setFormStatus(coordPostOppStatus, "Publishing...");
    try {
      const data = await api("/api/opportunities", { method: "POST", body: JSON.stringify(payload) });
      setFormStatus(coordPostOppStatus, data.message, "success");
      coordPostOppForm.reset();
      if (data.stats) renderStats(data.stats);
      await Promise.all([loadOpportunities(), loadHomes()]);
      showToast(data.message);
    } catch (err) {
      setFormStatus(coordPostOppStatus, err.message, "error");
    }
  });

  /* ------------------------------------------------------------------------
     Global Delegated Action Triggers
     ------------------------------------------------------------------------ */

  document.addEventListener("click", (e) => {
    const coordTrigger = e.target.closest("[data-open-coord-login]");
    if (coordTrigger) {
      if (isCoordinatorRole(state.user)) {
        openCoordinatorDashboard();
      } else {
        openCoordinatorLogin();
      }
      return;
    }

    const authTrigger = e.target.closest("[data-open-auth]");
    if (authTrigger) {
      setAuthTab(authTrigger.getAttribute("data-open-auth"));
      openOverlay(authModal);
      return;
    }

    const applyTrigger = e.target.closest("[data-open-apply]");
    if (applyTrigger) {
      const oppId = applyTrigger.getAttribute("data-open-apply");
      openApplyModal(oppId ? Number(oppId) : null);
      return;
    }

    const partnerTrigger = e.target.closest("[data-open-partner]");
    if (partnerTrigger) {
      setFormStatus(partnerStatus, "");
      openOverlay(partnerModal);
    }
  });

  /* ------------------------------------------------------------------------
     Initial Live Boot
     ------------------------------------------------------------------------ */

  window.addEventListener("DOMContentLoaded", () => {
    hydrateAuth();
    loadStats();
    loadOpportunities();
    loadHomes();
    loadStories();
  });
})();
