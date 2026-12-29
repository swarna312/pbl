(() => {
  "use strict";

  const EB = window.EverBond;

  function formatNum(n) {
    return Number(n || 0).toLocaleString("en-US");
  }

  /* ========================================================================
     1. HOME PAGE (/)
     ======================================================================== */
  async function initHomePage() {
    try {
      const { stats } = await EB.api("/api/stats");
      const h = document.getElementById("homeStatHomes");
      const v = document.getElementById("homeStatVolunteers");
      const hr = document.getElementById("homeStatHours");
      const o = document.getElementById("homeStatOpen");
      if (h) h.textContent = `${formatNum(stats.verifiedHomes)}+`;
      if (v) v.textContent = `${formatNum(stats.activeVolunteers)}+`;
      if (hr) hr.textContent = formatNum(stats.sharedHours);
      if (o) o.textContent = formatNum(stats.openOpportunities);
    } catch (err) {
      console.error("Failed to load home stats:", err);
    }
  }

  /* ========================================================================
     2. OPPORTUNITIES EXPLORER (/opportunities)
     ======================================================================== */
  async function initOpportunitiesPage() {
    const oppGrid = document.getElementById("oppGrid");
    const oppResultCount = document.getElementById("oppResultCount");
    const oppSearchInput = document.getElementById("oppSearchInput");
    const oppCityFilter = document.getElementById("oppCityFilter");
    const filterChips = Array.from(document.querySelectorAll(".filter-chip"));
    const detailModal = document.getElementById("oppDetailModal");
    const applyForm = document.getElementById("applyForm");
    const applyStatus = document.getElementById("applyStatus");
    const applySubmitBtn = document.getElementById("applySubmitBtn");

    const params = new URLSearchParams(window.location.search);
    const local = {
      allOpps: [],
      category: params.get("category") || "All",
      city: "All",
      q: params.get("q") || "",
      homeId: params.get("homeId") || ""
    };

    if (oppSearchInput && local.q) oppSearchInput.value = local.q;

    const syncChips = () => {
      filterChips.forEach((chip) => {
        chip.classList.toggle("is-active", chip.getAttribute("data-filter") === local.category);
      });
    };
    syncChips();

    const closeDetail = () => {
      detailModal?.classList.remove("is-open");
      detailModal?.setAttribute("aria-hidden", "true");
    };

    detailModal?.addEventListener("click", (e) => {
      if (e.target === detailModal || e.target.closest("[data-close-detail]")) closeDetail();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeDetail();
    });

    function openDetail(opp) {
      if (!opp || !detailModal) return;
      document.getElementById("detailCategory").textContent = opp.category;
      document.getElementById("detailTitle").textContent = opp.title;
      document.getElementById("detailDescription").textContent = opp.description;
      document.getElementById("detailHomeName").textContent = opp.homeName;
      document.getElementById("detailAddress").textContent = opp.homeAddress
        ? `${opp.homeAddress}, ${opp.homeCity}`
        : opp.homeCity;
      document.getElementById("detailSchedule").textContent = opp.schedule;
      document.getElementById("detailSpots").textContent =
        opp.spotsLeft > 0 ? `${opp.spotsLeft} of ${opp.spotsTotal} open` : "All spots filled";
      document.getElementById("detailCoordinator").textContent = opp.coordinatorName || "EverBond Team";
      document.getElementById("detailHours").textContent = `${opp.hoursPerWeek} hrs / week`;

      applyForm?.reset();
      document.getElementById("applyOppIdInput").value = String(opp.id);
      if (EB.state.user) {
        const nameEl = document.getElementById("applyNameInput");
        const emailEl = document.getElementById("applyEmailInput");
        if (nameEl) nameEl.value = EB.state.user.name || "";
        if (emailEl) emailEl.value = EB.state.user.email || "";
      }
      const isFull = opp.spotsLeft <= 0 || opp.status === "filled";
      if (applySubmitBtn) {
        applySubmitBtn.disabled = isFull;
        applySubmitBtn.querySelector("span").textContent = isFull ? "All spots filled" : "Submit application";
      }
      EB.setFormStatus(applyStatus, isFull ? "This opportunity is currently full." : "");
      detailModal.classList.add("is-open");
      detailModal.setAttribute("aria-hidden", "false");
    }

    function populateCities(opps) {
      if (!oppCityFilter) return;
      const cities = Array.from(new Set(opps.map((o) => o.homeCity).filter(Boolean))).sort();
      const prev = local.city;
      oppCityFilter.innerHTML =
        `<option value="All">All cities</option>` +
        cities.map((c) => `<option value="${EB.escapeHtml(c)}">${EB.escapeHtml(c)}</option>`).join("");
      if (cities.includes(prev)) oppCityFilter.value = prev;
    }

    function renderGrid(opps) {
      if (!oppGrid) return;
      const filtered = local.city === "All" ? opps : opps.filter((o) => o.homeCity === local.city);
      if (oppResultCount) {
        oppResultCount.textContent = `Showing ${filtered.length} ${filtered.length === 1 ? "opportunity" : "opportunities"}`;
      }
      if (!filtered.length) {
        oppGrid.innerHTML = `
          <div class="opp-empty">
            <p>No volunteer opportunities matched your filters.</p>
            <button type="button" class="btn-plum-outline" id="resetFiltersBtn">Reset filters</button>
          </div>
        `;
        document.getElementById("resetFiltersBtn")?.addEventListener("click", () => {
          local.category = "All";
          local.city = "All";
          local.q = "";
          local.homeId = "";
          if (oppSearchInput) oppSearchInput.value = "";
          if (oppCityFilter) oppCityFilter.value = "All";
          syncChips();
          loadOpportunities();
        });
        return;
      }

      oppGrid.innerHTML = filtered
        .map((opp) => {
          const isFull = opp.spotsLeft <= 0 || opp.status === "filled";
          return `
            <article class="opp-card opp-card--interactive" data-opp-card="${opp.id}">
              <div class="opp-card-top">
                <span class="opp-tag">${EB.escapeHtml(opp.category)}</span>
                <span class="opp-schedule">${EB.escapeHtml(opp.schedule)}</span>
              </div>
              <h3>${EB.escapeHtml(opp.title)}</h3>
              <p>${EB.escapeHtml(opp.description)}</p>
              <div class="opp-card-foot">
                <div class="opp-home">
                  <span>${EB.escapeHtml(opp.homeName)} · ${EB.escapeHtml(opp.homeCity)}</span>
                  <span class="opp-spots">
                    ${isFull ? "All spots filled" : `${opp.spotsLeft} of ${opp.spotsTotal} spots open`}
                  </span>
                </div>
                <button type="button" class="opp-apply" data-opp-open="${opp.id}">
                  ${isFull ? "View" : "Details & Apply &rarr;"}
                </button>
              </div>
            </article>
          `;
        })
        .join("");
    }

    async function loadOpportunities() {
      const qParams = new URLSearchParams();
      if (local.category && local.category !== "All") qParams.set("category", local.category);
      if (local.q.trim()) qParams.set("q", local.q.trim());
      if (local.homeId) qParams.set("homeId", local.homeId);

      try {
        const { opportunities } = await EB.api(`/api/opportunities?${qParams.toString()}`);
        local.allOpps = opportunities;
        if (local.category === "All" && !local.q.trim() && !local.homeId) {
          populateCities(opportunities);
        } else if (oppCityFilter && oppCityFilter.options.length <= 1) {
          populateCities(opportunities);
        }
        renderGrid(opportunities);
      } catch (err) {
        if (oppGrid) oppGrid.innerHTML = `<div class="opp-empty">${EB.escapeHtml(err.message)}</div>`;
      }
    }

    oppGrid?.addEventListener("click", (e) => {
      const trigger = e.target.closest("[data-opp-open], [data-opp-card]");
      if (!trigger) return;
      const id = Number(trigger.getAttribute("data-opp-open") || trigger.getAttribute("data-opp-card"));
      const opp = local.allOpps.find((o) => o.id === id);
      if (opp) openDetail(opp);
    });

    filterChips.forEach((chip) => {
      chip.addEventListener("click", () => {
        local.category = chip.getAttribute("data-filter") || "All";
        local.homeId = "";
        syncChips();
        loadOpportunities();
      });
    });

    oppCityFilter?.addEventListener("change", (e) => {
      local.city = e.target.value;
      renderGrid(local.allOpps);
    });

    let searchTimer = null;
    oppSearchInput?.addEventListener("input", (e) => {
      local.q = e.target.value;
      local.homeId = "";
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadOpportunities, 220);
    });

    applyForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(applyForm);
      const payload = {
        opportunityId: Number(fd.get("opportunityId")),
        name: fd.get("name"),
        email: fd.get("email"),
        phone: fd.get("phone"),
        availability: fd.get("availability"),
        message: fd.get("message")
      };

      applySubmitBtn.disabled = true;
      EB.setFormStatus(applyStatus, "Submitting application...");
      try {
        const data = await EB.api("/api/applications", {
          method: "POST",
          body: JSON.stringify(payload)
        });
        EB.setFormStatus(applyStatus, data.message, "success");
        EB.showToast(data.message);
        await loadOpportunities();
        setTimeout(() => closeDetail(), 1200);
      } catch (err) {
        EB.setFormStatus(applyStatus, err.message, "error");
      } finally {
        applySubmitBtn.disabled = false;
      }
    });

    await loadOpportunities();

    // Auto-open detail modal if ?id=... is provided
    const deepId = Number(params.get("id") || 0);
    if (deepId) {
      const target = local.allOpps.find((o) => o.id === deepId);
      if (target) openDetail(target);
    }
  }

  /* ========================================================================
     3. PARTNER OLD-AGE HOMES (/homes)
     ======================================================================== */
  async function initHomesPage() {
    const homesGrid = document.getElementById("homesGrid");
    const homesCountLabel = document.getElementById("homesCountLabel");
    const storiesStack = document.getElementById("storiesStack");
    const partnerForm = document.getElementById("partnerForm");
    const partnerStatus = document.getElementById("partnerStatus");
    const partnerSubmitBtn = document.getElementById("partnerSubmitBtn");

    async function loadHomes() {
      try {
        const { homes } = await EB.api("/api/homes");
        if (homesCountLabel) {
          homesCountLabel.textContent = `${homes.length} verified residences accepting volunteers`;
        }
        if (homesGrid) {
          homesGrid.innerHTML = homes
            .map(
              (h) => `
                <article class="home-card">
                  <div class="home-card-top">
                    <span class="home-city">${EB.escapeHtml(h.city)}</span>
                    <span class="home-residents">${EB.escapeHtml(h.residentsCount)} residents</span>
                  </div>
                  <h4>${EB.escapeHtml(h.name)}</h4>
                  <p>${EB.escapeHtml(h.about)}</p>
                  <div class="home-needs-row">
                    ${(h.needs || []).map((n) => `<span class="need-pill">${EB.escapeHtml(n)}</span>`).join("")}
                  </div>
                  <div class="home-meta-foot">
                    <span>Coordinator: ${EB.escapeHtml(h.coordinatorName)}</span>
                    <a href="/opportunities?homeId=${h.id}" class="home-card-link">
                      ${h.openOpportunities} open ${h.openOpportunities === 1 ? "role" : "roles"} &rarr;
                    </a>
                  </div>
                </article>
              `
            )
            .join("");
        }
      } catch (err) {
        if (homesGrid) homesGrid.innerHTML = `<div class="opp-empty">${EB.escapeHtml(err.message)}</div>`;
      }
    }

    async function loadStories() {
      if (!storiesStack) return;
      try {
        const { stories } = await EB.api("/api/stories");
        storiesStack.innerHTML = stories
          .map(
            (s, i) => `
              <blockquote class="story-card ${i % 2 === 1 ? "story-card--tinted" : ""}">
                <p>&ldquo;${EB.escapeHtml(s.quote)}&rdquo;</p>
                <footer>
                  <strong>${EB.escapeHtml(s.author_name)}</strong>
                  <span>${EB.escapeHtml(s.author_role)}, ${EB.escapeHtml(s.home_name)}</span>
                </footer>
              </blockquote>
            `
          )
          .join("");
      } catch (err) {
        console.error("Failed to load stories:", err);
      }
    }

    partnerForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(partnerForm);
      const payload = {
        homeName: fd.get("homeName"),
        city: fd.get("city"),
        contactName: fd.get("contactName"),
        contactEmail: fd.get("contactEmail"),
        phone: fd.get("phone"),
        residentsCount: Number(fd.get("residentsCount")),
        primaryNeeds: fd.get("primaryNeeds"),
        notes: fd.get("notes")
      };

      partnerSubmitBtn.disabled = true;
      EB.setFormStatus(partnerStatus, "Submitting partnership request...");
      try {
        const data = await EB.api("/api/homes/partner", {
          method: "POST",
          body: JSON.stringify(payload)
        });
        EB.setFormStatus(partnerStatus, data.message, "success");
        partnerForm.reset();
        EB.showToast(data.message);
      } catch (err) {
        EB.setFormStatus(partnerStatus, err.message, "error");
      } finally {
        partnerSubmitBtn.disabled = false;
      }
    });

    await Promise.all([loadHomes(), loadStories()]);
  }

  /* ========================================================================
     4. HOW IT WORKS (/how-it-works)
     ======================================================================== */
  async function initHowItWorksPage() {
    try {
      const { stats } = await EB.api("/api/stats");
      const h = document.getElementById("statHomes");
      const v = document.getElementById("statVolunteers");
      const hr = document.getElementById("statHours");
      const b = document.getElementById("statBondRate");
      if (h) h.textContent = `${formatNum(stats.verifiedHomes)}+`;
      if (v) v.textContent = `${formatNum(stats.activeVolunteers)}+`;
      if (hr) hr.textContent = formatNum(stats.sharedHours);
      if (b) b.textContent = `${stats.lastingBondRate}%`;
    } catch (err) {
      console.error("Failed to load stats:", err);
    }
  }

  /* ========================================================================
     5. VOLUNTEER PORTAL (/volunteer)
     ======================================================================== */
  async function initVolunteerPage() {
    const authView = document.getElementById("volAuthView");
    const dashView = document.getElementById("volDashView");
    const authForm = document.getElementById("volAuthForm");
    const authStatus = document.getElementById("volAuthStatus");
    const authSubmitBtn = document.getElementById("volAuthSubmitBtn");
    const tabs = Array.from(document.querySelectorAll("[data-vol-tab]"));
    const nameField = document.getElementById("volNameField");
    const extraFields = document.getElementById("volExtraFields");
    const demoBox = document.getElementById("volDemoBox");
    const titleEl = document.getElementById("volAuthTitle");
    const subtitleEl = document.getElementById("volAuthSubtitle");

    const appsGrid = document.getElementById("volAppsGrid");
    const filterChips = Array.from(document.querySelectorAll("[data-vol-filter]"));

    const local = {
      authTab: "login",
      filter: "all",
      apps: []
    };

    function setAuthTab(tab) {
      local.authTab = tab === "register" ? "register" : "login";
      const isReg = local.authTab === "register";
      tabs.forEach((t) => t.classList.toggle("is-active", t.getAttribute("data-vol-tab") === local.authTab));
      nameField?.classList.toggle("is-hidden", !isReg);
      extraFields?.classList.toggle("is-hidden", !isReg);
      demoBox?.classList.toggle("is-hidden", isReg);
      const nameInput = authForm?.querySelector('input[name="name"]');
      if (nameInput) nameInput.required = isReg;
      if (titleEl) titleEl.textContent = isReg ? "Join EverBond" : "Welcome back";
      if (subtitleEl) {
        subtitleEl.textContent = isReg
          ? "Create your free account to track applications and visit updates."
          : "Sign in to see whether your applications are Pending, Approved, or Rejected.";
      }
      if (authSubmitBtn) {
        authSubmitBtn.querySelector("span").textContent = isReg ? "Create account" : "Sign in";
      }
      EB.setFormStatus(authStatus, "");
    }

    tabs.forEach((btn) => btn.addEventListener("click", () => setAuthTab(btn.getAttribute("data-vol-tab"))));

    document.getElementById("fillVolDemoBtn")?.addEventListener("click", () => {
      setAuthTab("login");
      authForm.querySelector('input[name="email"]').value = "maya@everbond.org";
      authForm.querySelector('input[name="password"]').value = "EverBond2026!";
      EB.setFormStatus(authStatus, "Volunteer demo credentials filled — click Sign in.");
    });

    function renderApps() {
      const counts = { total: local.apps.length, pending: 0, approved: 0, rejected: 0 };
      local.apps.forEach((a) => {
        if (Object.prototype.hasOwnProperty.call(counts, a.status)) counts[a.status] += 1;
      });
      document.getElementById("volStatTotal").textContent = String(counts.total);
      document.getElementById("volStatPending").textContent = String(counts.pending);
      document.getElementById("volStatApproved").textContent = String(counts.approved);
      document.getElementById("volStatRejected").textContent = String(counts.rejected);

      const list = local.filter === "all" ? local.apps : local.apps.filter((a) => a.status === local.filter);
      if (!list.length) {
        appsGrid.innerHTML = `
          <div class="opp-empty">
            <p>${local.apps.length ? "No applications match this status filter." : "You haven't applied to any opportunities yet."}</p>
            <a href="/opportunities" class="btn-plum-outline">Browse open opportunities</a>
          </div>
        `;
        return;
      }

      appsGrid.innerHTML = list
        .map((app) => {
          const label = app.status.charAt(0).toUpperCase() + app.status.slice(1);
          return `
            <article class="vol-app-card">
              <div class="dash-card-top">
                <h4>${EB.escapeHtml(app.opportunity_title)}</h4>
                <span class="status-pill status-pill--${EB.escapeHtml(app.status)}">${EB.escapeHtml(label)}</span>
              </div>
              <p class="dash-meta">${EB.escapeHtml(app.home_name)} (${EB.escapeHtml(app.home_city)}) · ${EB.escapeHtml(app.schedule)}</p>
              <p class="dash-meta">Applied: ${EB.escapeHtml(EB.formatAppDate(app.created_at))} · Availability: ${EB.escapeHtml(app.availability)}</p>
              ${app.message ? `<p class="dash-note">${EB.escapeHtml(app.message)}</p>` : ""}
              ${
                app.status === "pending" || app.status === "approved"
                  ? `<div class="dash-actions">
                       <button type="button" class="dash-mini-btn" data-withdraw-id="${app.id}">Withdraw application</button>
                     </div>`
                  : ""
              }
            </article>
          `;
        })
        .join("");
    }

    async function loadDashboard() {
      const data = await EB.api("/api/applications/mine");
      local.apps = data.applications || [];
      const u = data.user;
      document.getElementById("volRoleBadge").textContent =
        u.role === "admin" ? "Admin Coordinator" : u.role === "home_coordinator" ? "Home Coordinator" : "Volunteer";
      document.getElementById("volDashName").textContent = u.name;
      document.getElementById("volDashMeta").textContent = `${u.email}${u.city ? ` · ${u.city}` : ""}`;
      document.getElementById("volJumpCoordBtn")?.classList.toggle("is-hidden", !EB.isCoordinatorRole(u));
      renderApps();
    }

    async function syncView() {
      if (EB.state.user) {
        authView?.classList.add("is-hidden");
        dashView?.classList.remove("is-hidden");
        await loadDashboard();
      } else {
        dashView?.classList.add("is-hidden");
        authView?.classList.remove("is-hidden");
      }
    }

    authForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = Object.fromEntries(new FormData(authForm).entries());
      const endpoint = local.authTab === "register" ? "/api/auth/register" : "/api/auth/login";
      authSubmitBtn.disabled = true;
      EB.setFormStatus(authStatus, "Please wait...");
      try {
        const data = await EB.api(endpoint, { method: "POST", body: JSON.stringify(payload) });
        await EB.hydrateAuth();
        authForm.reset();
        EB.showToast(data.message || "Signed in!");
        if (EB.isCoordinatorRole(data.user) && local.authTab === "login") {
          window.location.href = "/coordinator";
          return;
        }
        await syncView();
      } catch (err) {
        EB.setFormStatus(authStatus, err.message, "error");
      } finally {
        authSubmitBtn.disabled = false;
      }
    });

    filterChips.forEach((chip) => {
      chip.addEventListener("click", () => {
        local.filter = chip.getAttribute("data-vol-filter") || "all";
        filterChips.forEach((c) => c.classList.toggle("is-active", c === chip));
        renderApps();
      });
    });

    appsGrid?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-withdraw-id]");
      if (!btn) return;
      btn.disabled = true;
      try {
        const data = await EB.api(`/api/applications/${btn.getAttribute("data-withdraw-id")}`, {
          method: "PATCH",
          body: JSON.stringify({ status: "withdrawn" })
        });
        EB.showToast(data.message);
        await loadDashboard();
      } catch (err) {
        EB.showToast(err.message);
        btn.disabled = false;
      }
    });

    document.getElementById("volRefreshBtn")?.addEventListener("click", () => {
      loadDashboard().then(() => EB.showToast("Applications refreshed.")).catch((err) => EB.showToast(err.message));
    });

    document.getElementById("volLogoutBtn")?.addEventListener("click", async () => {
      await EB.logout();
      await syncView();
    });

    await syncView();
  }

  /* ========================================================================
     6. COORDINATOR / ADMIN PORTAL (/coordinator)
     ======================================================================== */
  async function initCoordinatorPage() {
    const authView = document.getElementById("coordAuthView");
    const dashView = document.getElementById("coordDashView");
    const authForm = document.getElementById("coordAuthForm");
    const authStatus = document.getElementById("coordAuthStatus");
    const authSubmitBtn = document.getElementById("coordAuthSubmitBtn");

    const workspaceTabs = Array.from(document.querySelectorAll("[data-coord-tab]"));
    const paneApps = document.getElementById("coordPaneApplications");
    const paneOpps = document.getElementById("coordPaneOpportunities");
    const panePartners = document.getElementById("coordPanePartnerships");
    const partnersTabBtn = document.getElementById("coordPartnersTabBtn");

    const filterChips = Array.from(document.querySelectorAll("[data-coord-filter]"));
    const searchInput = document.getElementById("coordSearchInput");
    const appsBody = document.getElementById("coordAppsTableBody");
    const oppsList = document.getElementById("coordOppsList");
    const partnersList = document.getElementById("coordPartnersList");
    const postForm = document.getElementById("coordPostOppForm");
    const postStatus = document.getElementById("coordPostOppStatus");

    const local = {
      activeTab: "applications",
      statusFilter: "all",
      search: ""
    };

    document.querySelectorAll("[data-fill-coord]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-fill-coord");
        document.getElementById("coordEmailInput").value =
          mode === "home" ? "ananya@willowbrook.org" : "coordinator@everbond.org";
        document.getElementById("coordPasswordInput").value =
          mode === "home" ? "EverBond2026!" : "Coordinator2026!";
        EB.setFormStatus(authStatus, "Coordinator credentials filled — click Sign in.");
      });
    });

    function switchTab(tab) {
      local.activeTab = tab;
      workspaceTabs.forEach((b) => b.classList.toggle("is-active", b.getAttribute("data-coord-tab") === tab));
      paneApps?.classList.toggle("is-hidden", tab !== "applications");
      paneOpps?.classList.toggle("is-hidden", tab !== "opportunities");
      panePartners?.classList.toggle("is-hidden", tab !== "partnerships");

      if (tab === "applications") loadApplications().catch((e) => EB.showToast(e.message));
      if (tab === "opportunities") loadManagedOpportunities().catch((e) => EB.showToast(e.message));
      if (tab === "partnerships") loadPartnerships().catch((e) => EB.showToast(e.message));
    }

    workspaceTabs.forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-coord-tab")));
    });

    async function loadApplications() {
      const params = new URLSearchParams();
      if (local.statusFilter && local.statusFilter !== "all") params.set("status", local.statusFilter);
      if (local.search.trim()) params.set("q", local.search.trim());

      const data = await EB.api(`/api/coordinator/applications?${params.toString()}`);
      document.getElementById("coordDashBadge").textContent =
        data.scope === "all"
          ? "Admin · All Partner Homes"
          : `Coordinator · ${data.coordinatorHome ? data.coordinatorHome.name : "Assigned Home"}`;
      document.getElementById("coordDashTitle").textContent = `${data.user.name} — Dashboard`;
      document.getElementById("coordDashMeta").textContent =
        data.scope === "all"
          ? `${data.user.email} · Viewing all volunteer applications across every verified home.`
          : `${data.user.email} · Viewing applications for ${data.coordinatorHome ? data.coordinatorHome.name : "your home"}.`;

      document.getElementById("coordStatTotal").textContent = String(data.stats.total ?? 0);
      document.getElementById("coordStatPending").textContent = String(data.stats.pending ?? 0);
      document.getElementById("coordStatApproved").textContent = String(data.stats.approved ?? 0);
      document.getElementById("coordStatRejected").textContent = String(data.stats.rejected ?? 0);

      if (!data.applications.length) {
        appsBody.innerHTML = `<tr><td colspan="5" class="coord-empty-cell">No volunteer applications found for this filter.</td></tr>`;
        return;
      }

      appsBody.innerHTML = data.applications
        .map((app) => {
          const label = app.status.charAt(0).toUpperCase() + app.status.slice(1);
          let actions = `<span class="coord-action-done">No actions</span>`;
          if (app.status === "pending") {
            actions = `
              <div class="coord-action-group">
                <button type="button" class="coord-btn-approve" data-coord-action="${app.id}" data-next-status="approved">Approve</button>
                <button type="button" class="coord-btn-reject" data-coord-action="${app.id}" data-next-status="rejected">Reject</button>
              </div>
            `;
          } else if (app.status === "approved") {
            actions = `
              <div class="coord-action-group">
                <button type="button" class="dash-mini-btn dash-mini-btn--primary" data-coord-action="${app.id}" data-next-status="completed">Mark Completed</button>
              </div>
            `;
          }

          return `
            <tr>
              <td>
                <span class="coord-cell-primary">${EB.escapeHtml(app.applicant_name)}</span>
                <span class="coord-cell-sub">${EB.escapeHtml(app.applicant_email)}${app.phone ? ` · ${EB.escapeHtml(app.phone)}` : ""}</span>
                ${app.message ? `<span class="coord-cell-note">${EB.escapeHtml(app.message)}</span>` : ""}
              </td>
              <td>
                <span class="coord-cell-primary">${EB.escapeHtml(app.opportunity_title)}</span>
                <span class="coord-cell-sub">${EB.escapeHtml(app.home_name)} · ${EB.escapeHtml(app.home_city)}</span>
                <span class="coord-cell-sub">${EB.escapeHtml(app.category)} · ${EB.escapeHtml(app.availability)}</span>
              </td>
              <td><span class="coord-cell-primary">${EB.escapeHtml(EB.formatAppDate(app.created_at))}</span></td>
              <td><span class="status-pill status-pill--${EB.escapeHtml(app.status)}">${EB.escapeHtml(label)}</span></td>
              <td>${actions}</td>
            </tr>
          `;
        })
        .join("");
    }

    async function loadManagedOpportunities() {
      const { opportunities } = await EB.api("/api/coordinator/opportunities");
      if (!opportunities.length) {
        oppsList.innerHTML = `<div class="opp-empty">No opportunities yet. Publish one using the form above.</div>`;
        return;
      }

      oppsList.innerHTML = opportunities
        .map((opp) => {
          const isPaused = opp.status === "paused";
          const statusLabel = opp.status.charAt(0).toUpperCase() + opp.status.slice(1);
          return `
            <article class="manage-card">
              <div class="manage-card-top">
                <h4>${EB.escapeHtml(opp.title)}</h4>
                <span class="status-pill status-pill--${EB.escapeHtml(opp.status)}">${EB.escapeHtml(statusLabel)}</span>
              </div>
              <p>${EB.escapeHtml(opp.homeName)} · ${EB.escapeHtml(opp.homeCity)} · ${EB.escapeHtml(opp.category)}</p>
              <p>${EB.escapeHtml(opp.schedule)} · <strong>${opp.spotsFilled}/${opp.spotsTotal} spots filled</strong></p>
              <div class="dash-actions">
                <button type="button" class="dash-mini-btn" data-toggle-opp="${opp.id}" data-next-opp-status="${isPaused ? "open" : "paused"}">
                  ${isPaused ? "Reopen Role" : "Pause Role"}
                </button>
                <a href="/opportunities?id=${opp.id}" class="dash-mini-btn">View Public Page</a>
              </div>
            </article>
          `;
        })
        .join("");
    }

    async function loadPartnerships() {
      const { partnerships } = await EB.api("/api/homes/partnerships");
      if (!partnerships.length) {
        partnersList.innerHTML = `<div class="opp-empty">No old-age home partnership requests submitted yet.</div>`;
        return;
      }

      partnersList.innerHTML = partnerships
        .map((p) => {
          const label = p.status.charAt(0).toUpperCase() + p.status.slice(1);
          return `
            <article class="manage-card">
              <div class="manage-card-top">
                <h4>${EB.escapeHtml(p.home_name)} (${EB.escapeHtml(p.city)})</h4>
                <span class="status-pill status-pill--${EB.escapeHtml(p.status)}">${EB.escapeHtml(label)}</span>
              </div>
              <p>Contact: ${EB.escapeHtml(p.contact_name)} · ${EB.escapeHtml(p.contact_email)}</p>
              <p>${EB.escapeHtml(p.residents_count)} residents · Needs: ${EB.escapeHtml(p.primary_needs || "General")}</p>
              ${p.notes ? `<p class="dash-note">${EB.escapeHtml(p.notes)}</p>` : ""}
              <div class="dash-actions">
                ${
                  p.status !== "approved"
                    ? `<button type="button" class="coord-btn-approve" data-approve-partner="${p.id}">Approve &amp; Add to Homes</button>`
                    : `<span class="coord-action-done">Listed on Partner Homes page</span>`
                }
              </div>
            </article>
          `;
        })
        .join("");
    }

    async function syncView() {
      if (EB.isCoordinatorRole(EB.state.user)) {
        authView?.classList.add("is-hidden");
        dashView?.classList.remove("is-hidden");
        partnersTabBtn?.classList.toggle("is-hidden", EB.state.user.role !== "admin");
        await loadApplications();
      } else {
        dashView?.classList.add("is-hidden");
        authView?.classList.remove("is-hidden");
      }
    }

    authForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(authForm);
      authSubmitBtn.disabled = true;
      EB.setFormStatus(authStatus, "Verifying coordinator account...");
      try {
        const data = await EB.api("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ email: fd.get("email"), password: fd.get("password") })
        });
        if (!EB.isCoordinatorRole(data.user)) {
          await EB.api("/api/auth/logout", { method: "POST" }).catch(() => {});
          await EB.hydrateAuth();
          EB.setFormStatus(
            authStatus,
            "This portal is restricted to Coordinator / Admin accounts. Use the Volunteer Portal instead.",
            "error"
          );
          return;
        }
        await EB.hydrateAuth();
        authForm.reset();
        EB.showToast(`Signed in as ${data.user.name}.`);
        await syncView();
      } catch (err) {
        EB.setFormStatus(authStatus, err.message, "error");
      } finally {
        authSubmitBtn.disabled = false;
      }
    });

    filterChips.forEach((chip) => {
      chip.addEventListener("click", () => {
        local.statusFilter = chip.getAttribute("data-coord-filter") || "all";
        filterChips.forEach((c) => c.classList.toggle("is-active", c === chip));
        loadApplications().catch((e) => EB.showToast(e.message));
      });
    });

    let searchTimer = null;
    searchInput?.addEventListener("input", (e) => {
      local.search = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => loadApplications().catch((err) => EB.showToast(err.message)), 220);
    });

    appsBody?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-coord-action]");
      if (!btn) return;
      const group = btn.closest(".coord-action-group");
      group?.querySelectorAll("button").forEach((b) => (b.disabled = true));
      try {
        const data = await EB.api(`/api/applications/${btn.getAttribute("data-coord-action")}`, {
          method: "PATCH",
          body: JSON.stringify({ status: btn.getAttribute("data-next-status") })
        });
        EB.showToast(data.message);
        await loadApplications();
      } catch (err) {
        EB.showToast(err.message);
        group?.querySelectorAll("button").forEach((b) => (b.disabled = false));
      }
    });

    postForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(postForm);
      EB.setFormStatus(postStatus, "Publishing...");
      try {
        const data = await EB.api("/api/opportunities", {
          method: "POST",
          body: JSON.stringify({
            title: fd.get("title"),
            category: fd.get("category"),
            spotsTotal: Number(fd.get("spotsTotal")),
            schedule: fd.get("schedule"),
            description: fd.get("description")
          })
        });
        EB.setFormStatus(postStatus, data.message, "success");
        postForm.reset();
        EB.showToast(data.message);
        await loadManagedOpportunities();
      } catch (err) {
        EB.setFormStatus(postStatus, err.message, "error");
      }
    });

    oppsList?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-toggle-opp]");
      if (!btn) return;
      btn.disabled = true;
      try {
        const data = await EB.api(`/api/opportunities/${btn.getAttribute("data-toggle-opp")}`, {
          method: "PATCH",
          body: JSON.stringify({ status: btn.getAttribute("data-next-opp-status") })
        });
        EB.showToast(data.message);
        await loadManagedOpportunities();
      } catch (err) {
        EB.showToast(err.message);
        btn.disabled = false;
      }
    });

    partnersList?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-approve-partner]");
      if (!btn) return;
      btn.disabled = true;
      try {
        const data = await EB.api(`/api/homes/partnerships/${btn.getAttribute("data-approve-partner")}`, {
          method: "PATCH",
          body: JSON.stringify({ status: "approved" })
        });
        EB.showToast(data.message);
        await loadPartnerships();
      } catch (err) {
        EB.showToast(err.message);
        btn.disabled = false;
      }
    });

    document.getElementById("coordRefreshBtn")?.addEventListener("click", () => {
      switchTab(local.activeTab);
      EB.showToast("Dashboard refreshed.");
    });

    document.getElementById("coordLogoutBtn")?.addEventListener("click", async () => {
      await EB.logout();
      await syncView();
    });

    await syncView();
  }

  /* ========================================================================
     BOOT BY PAGE
     ======================================================================== */
  document.addEventListener("DOMContentLoaded", async () => {
    await EB.init();
    const page = document.body.dataset.page;
    if (page === "home") initHomePage();
    if (page === "opportunities") initOpportunitiesPage();
    if (page === "homes") initHomesPage();
    if (page === "how-it-works") initHowItWorksPage();
    if (page === "volunteer") initVolunteerPage();
    if (page === "coordinator") initCoordinatorPage();
  });
})();
