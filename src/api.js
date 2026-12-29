"use strict";

const {
  hashPassword,
  verifyPassword,
  createSession,
  getAuthenticatedUser,
  destroySession
} = require("./auth");
const {
  VALID_CATEGORIES,
  cleanString,
  validateRegister,
  validateLogin,
  validateApplication,
  validateOpportunity,
  validateHomePartnership
} = require("./validators");

const MAX_BODY_BYTES = 1024 * 64; // 64 KB JSON limit

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    let size = 0;

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Payload too large."), { statusCode: 413 }));
        req.destroy();
        return;
      }
      raw += chunk.toString("utf8");
    });

    req.on("end", () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("Invalid JSON request body."), { statusCode: 400 }));
      }
    });

    req.on("error", (err) => reject(err));
  });
}

function enrichOpportunity(row) {
  const spotsLeft = Math.max(0, row.spots_total - row.spots_filled);
  const computedStatus = row.status === "paused" ? "paused" : spotsLeft === 0 ? "filled" : row.status;
  return {
    id: row.id,
    homeId: row.home_id,
    homeName: row.home_name,
    homeCity: row.home_city,
    homeAddress: row.home_address || "",
    coordinatorName: row.coordinator_name || "",
    title: row.title,
    category: row.category,
    schedule: row.schedule,
    hoursPerWeek: row.hours_per_week,
    description: row.description,
    spotsTotal: row.spots_total,
    spotsFilled: row.spots_filled,
    spotsLeft,
    status: computedStatus,
    createdAt: row.created_at
  };
}

function buildStats(db) {
  const homesCount = db.prepare("SELECT COUNT(*) AS c FROM homes WHERE verified = 1").get().c;
  const partnershipCount = db.prepare("SELECT COUNT(*) AS c FROM home_partnerships").get().c;
  const usersVolunteers = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'volunteer'").get().c;
  const applicationsActive = db
    .prepare("SELECT COUNT(*) AS c FROM applications WHERE status NOT IN ('withdrawn', 'rejected')")
    .get().c;
  const openOpps = db
    .prepare("SELECT COUNT(*) AS c FROM opportunities WHERE status = 'open' AND spots_filled < spots_total")
    .get().c;

  // Baseline historical community network + live database growth
  return {
    verifiedHomes: 142 + homesCount + partnershipCount,
    livePartnerHomes: homesCount,
    activeVolunteers: 5198 + usersVolunteers + applicationsActive,
    sharedHours: 68400 + applicationsActive * 12,
    lastingBondRate: 98,
    openOpportunities: openOpps
  };
}

function buildApplicationStats(rows) {
  const stats = {
    total: rows.length,
    pending: 0,
    approved: 0,
    rejected: 0,
    completed: 0,
    withdrawn: 0
  };
  for (const row of rows) {
    if (Object.prototype.hasOwnProperty.call(stats, row.status)) {
      stats[row.status] += 1;
    }
  }
  return stats;
}

function getScopedCoordinatorApplications(db, user) {
  let coordinatorHome = null;
  let allRows = [];
  let scope = "home";

  if (user.role === "admin") {
    scope = "all";
    allRows = db
      .prepare(`
        SELECT a.id, a.opportunity_id, a.applicant_name, a.applicant_email, a.phone, a.availability, a.message, a.status, a.created_at,
               o.title AS opportunity_title, o.category, o.schedule,
               h.id AS home_id, h.name AS home_name, h.city AS home_city
        FROM applications a
        JOIN opportunities o ON o.id = a.opportunity_id
        JOIN homes h ON h.id = o.home_id
        ORDER BY a.id DESC
      `)
      .all();
  } else {
    coordinatorHome =
      db.prepare("SELECT id, name, city FROM homes WHERE coordinator_user_id = ?").get(user.id) || null;
    if (coordinatorHome) {
      allRows = db
        .prepare(`
          SELECT a.id, a.opportunity_id, a.applicant_name, a.applicant_email, a.phone, a.availability, a.message, a.status, a.created_at,
                 o.title AS opportunity_title, o.category, o.schedule,
                 h.id AS home_id, h.name AS home_name, h.city AS home_city
          FROM applications a
          JOIN opportunities o ON o.id = a.opportunity_id
          JOIN homes h ON h.id = o.home_id
          WHERE o.home_id = ?
          ORDER BY a.id DESC
        `)
        .all(coordinatorHome.id);
    }
  }

  return {
    scope,
    coordinatorHome,
    allRows,
    stats: buildApplicationStats(allRows)
  };
}

async function handleApiRequest(db, req, res, parsedUrl) {
  const pathname = parsedUrl.pathname;
  const method = req.method.toUpperCase();

  try {
    // 1. Health check
    if (pathname === "/api/health" && method === "GET") {
      const dbOk = db.prepare("SELECT 1 AS ok").get().ok === 1;
      return sendJson(res, 200, {
        status: "ok",
        database: dbOk ? "connected" : "error",
        timestamp: new Date().toISOString()
      });
    }

    // 2. Live platform stats
    if (pathname === "/api/stats" && method === "GET") {
      return sendJson(res, 200, { stats: buildStats(db) });
    }

    // 3. Community stories
    if (pathname === "/api/stories" && method === "GET") {
      const stories = db
        .prepare("SELECT id, author_name, author_role, home_name, quote FROM stories WHERE featured = 1 ORDER BY id ASC")
        .all();
      return sendJson(res, 200, { stories });
    }

    // 4. Verified partner homes
    if (pathname === "/api/homes" && method === "GET") {
      const rows = db
        .prepare(`
          SELECT h.id, h.name, h.city, h.address, h.residents_count, h.coordinator_name, h.about, h.needs,
                 (SELECT COUNT(*) FROM opportunities o WHERE o.home_id = h.id AND o.status = 'open' AND o.spots_filled < o.spots_total) AS open_opportunities
          FROM homes h
          WHERE h.verified = 1
          ORDER BY h.id ASC
        `)
        .all();

      const homes = rows.map((h) => ({
        id: h.id,
        name: h.name,
        city: h.city,
        address: h.address,
        residentsCount: h.residents_count,
        coordinatorName: h.coordinator_name,
        about: h.about,
        needs: (() => {
          try {
            return JSON.parse(h.needs);
          } catch {
            return [];
          }
        })(),
        openOpportunities: h.open_opportunities
      }));

      return sendJson(res, 200, { homes });
    }

    // 5. Submit old-age home partnership request
    if (pathname === "/api/homes/partner" && method === "POST") {
      const body = await readJsonBody(req);
      const { data, error } = validateHomePartnership(body);
      if (error) return sendJson(res, 400, { error });

      const result = db
        .prepare(`
          INSERT INTO home_partnerships (home_name, city, contact_name, contact_email, phone, residents_count, primary_needs, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          data.homeName,
          data.city,
          data.contactName,
          data.contactEmail,
          data.phone,
          data.residentsCount,
          data.primaryNeeds,
          data.notes
        );

      return sendJson(res, 201, {
        message: "Partnership request submitted! Our community onboarding team will reach out within 24 hours.",
        partnershipId: Number(result.lastInsertRowid),
        stats: buildStats(db)
      });
    }

    // 5b. List inbound old-age home partnership requests (admin only)
    if (pathname === "/api/homes/partnerships" && method === "GET") {
      const user = getAuthenticatedUser(db, req);
      if (!user) return sendJson(res, 401, { error: "Please sign in as an admin coordinator." });
      if (user.role !== "admin") {
        return sendJson(res, 403, { error: "Admin access is required to review partnership requests." });
      }

      const partnerships = db
        .prepare("SELECT * FROM home_partnerships ORDER BY id DESC")
        .all();

      return sendJson(res, 200, { partnerships });
    }

    // 5c. Approve a partnership request & add it to verified partner homes (admin only)
    const partnerMatch = pathname.match(/^\/api\/homes\/partnerships\/(\d+)$/);
    if (partnerMatch && method === "PATCH") {
      const user = getAuthenticatedUser(db, req);
      if (!user) return sendJson(res, 401, { error: "Please sign in as an admin coordinator." });
      if (user.role !== "admin") {
        return sendJson(res, 403, { error: "Admin access is required to approve partnerships." });
      }

      const partnershipId = Number(partnerMatch[1]);
      const body = await readJsonBody(req);
      const nextStatus = cleanString(body?.status || "", 24).toLowerCase();
      if (nextStatus !== "approved") {
        return sendJson(res, 400, { error: "Unsupported partnership status transition." });
      }

      const row = db
        .prepare("SELECT * FROM home_partnerships WHERE id = ?")
        .get(partnershipId);
      if (!row) return sendJson(res, 404, { error: "Partnership request not found." });

      if (row.status !== "approved") {
        db.prepare("UPDATE home_partnerships SET status = 'approved' WHERE id = ?").run(partnershipId);
      }

      const existingHome = db.prepare("SELECT id FROM homes WHERE name = ?").get(row.home_name);
      if (!existingHome) {
        const needsList = row.primary_needs
          ? row.primary_needs.split(",").map((s) => s.trim()).filter(Boolean)
          : ["Companionship"];
        db.prepare(`
          INSERT INTO homes (name, city, address, residents_count, coordinator_name, coordinator_email, coordinator_user_id, verified, about, needs)
          VALUES (?, ?, ?, ?, ?, ?, NULL, 1, ?, ?)
        `).run(
          row.home_name,
          row.city,
          row.city,
          row.residents_count || 30,
          row.contact_name,
          row.contact_email,
          row.notes || "Verified EverBond partner residence welcoming caring volunteers.",
          JSON.stringify(needsList)
        );
      }

      return sendJson(res, 200, {
        message: `${row.home_name} approved and added to Verified Partner Homes!`,
        status: "approved",
        stats: buildStats(db)
      });
    }

    // 6. List volunteer opportunities (supports category, search query & homeId)
    if (pathname === "/api/opportunities" && method === "GET") {
      const category = cleanString(parsedUrl.searchParams.get("category") || "", 40);
      const q = cleanString(parsedUrl.searchParams.get("q") || "", 100);
      const homeIdParam = Number(parsedUrl.searchParams.get("homeId") || 0);

      let sql = `
        SELECT o.*, h.name AS home_name, h.city AS home_city, h.address AS home_address, h.coordinator_name
        FROM opportunities o
        JOIN homes h ON h.id = o.home_id
        WHERE o.status != 'paused'
      `;
      const params = [];

      if (Number.isInteger(homeIdParam) && homeIdParam > 0) {
        sql += " AND o.home_id = ?";
        params.push(homeIdParam);
      }

      if (category && category !== "All" && VALID_CATEGORIES.includes(category)) {
        sql += " AND o.category = ?";
        params.push(category);
      }

      if (q) {
        sql += " AND (o.title LIKE ? OR o.description LIKE ? OR h.name LIKE ? OR h.city LIKE ? OR o.category LIKE ?)";
        const pattern = `%${q}%`;
        params.push(pattern, pattern, pattern, pattern, pattern);
      }

      sql += " ORDER BY o.id DESC";

      const rows = db.prepare(sql).all(...params);
      return sendJson(res, 200, {
        opportunities: rows.map(enrichOpportunity),
        categories: VALID_CATEGORIES
      });
    }

    // 6b. Coordinator/admin opportunities manager (includes paused opportunities)
    if (pathname === "/api/coordinator/opportunities" && method === "GET") {
      const user = getAuthenticatedUser(db, req);
      if (!user) return sendJson(res, 401, { error: "Please sign in as a coordinator or admin." });
      if (user.role !== "home_coordinator" && user.role !== "admin") {
        return sendJson(res, 403, { error: "Coordinator or admin access is required." });
      }

      let rows = [];
      if (user.role === "admin") {
        rows = db
          .prepare(`
            SELECT o.*, h.name AS home_name, h.city AS home_city, h.address AS home_address, h.coordinator_name
            FROM opportunities o
            JOIN homes h ON h.id = o.home_id
            ORDER BY o.id DESC
          `)
          .all();
      } else {
        const home = db
          .prepare("SELECT id FROM homes WHERE coordinator_user_id = ?")
          .get(user.id);
        if (home) {
          rows = db
            .prepare(`
              SELECT o.*, h.name AS home_name, h.city AS home_city, h.address AS home_address, h.coordinator_name
              FROM opportunities o
              JOIN homes h ON h.id = o.home_id
              WHERE o.home_id = ?
              ORDER BY o.id DESC
            `)
            .all(home.id);
        }
      }

      return sendJson(res, 200, {
        opportunities: rows.map(enrichOpportunity)
      });
    }

    // 6c. Toggle opportunity status (open <-> paused) for coordinator/admin
    const oppMatch = pathname.match(/^\/api\/opportunities\/(\d+)$/);
    if (oppMatch && method === "PATCH") {
      const user = getAuthenticatedUser(db, req);
      if (!user) return sendJson(res, 401, { error: "Please sign in first." });
      if (user.role !== "home_coordinator" && user.role !== "admin") {
        return sendJson(res, 403, { error: "Coordinator or admin access is required." });
      }

      const oppId = Number(oppMatch[1]);
      const body = await readJsonBody(req);
      const requestedStatus = cleanString(body?.status || "", 24).toLowerCase();
      if (requestedStatus !== "open" && requestedStatus !== "paused") {
        return sendJson(res, 400, { error: "Status must be 'open' or 'paused'." });
      }

      const oppRow = db
        .prepare(`
          SELECT o.*, h.name AS home_name, h.city AS home_city, h.address AS home_address,
                 h.coordinator_name, h.coordinator_user_id
          FROM opportunities o
          JOIN homes h ON h.id = o.home_id
          WHERE o.id = ?
        `)
        .get(oppId);
      if (!oppRow) return sendJson(res, 404, { error: "Opportunity not found." });

      const canManage =
        user.role === "admin" ||
        (user.role === "home_coordinator" && oppRow.coordinator_user_id === user.id);
      if (!canManage) {
        return sendJson(res, 403, { error: "You do not have permission to edit this opportunity." });
      }

      const nextStatus =
        requestedStatus === "paused"
          ? "paused"
          : oppRow.spots_filled >= oppRow.spots_total
            ? "filled"
            : "open";

      db.prepare("UPDATE opportunities SET status = ? WHERE id = ?").run(nextStatus, oppId);
      const updated = db
        .prepare(`
          SELECT o.*, h.name AS home_name, h.city AS home_city, h.address AS home_address, h.coordinator_name
          FROM opportunities o
          JOIN homes h ON h.id = o.home_id
          WHERE o.id = ?
        `)
        .get(oppId);

      return sendJson(res, 200, {
        message: nextStatus === "paused" ? "Opportunity paused and hidden from volunteers." : "Opportunity is live again!",
        opportunity: enrichOpportunity(updated),
        stats: buildStats(db)
      });
    }

    // 7. Create a new volunteer opportunity (home_coordinator or admin only)
    if (pathname === "/api/opportunities" && method === "POST") {
      const user = getAuthenticatedUser(db, req);
      if (!user) return sendJson(res, 401, { error: "Please sign in to post an opportunity." });
      if (user.role !== "home_coordinator" && user.role !== "admin") {
        return sendJson(res, 403, { error: "Only verified old-age home coordinators can post opportunities." });
      }

      const body = await readJsonBody(req);
      const { data, error } = validateOpportunity(body);
      if (error) return sendJson(res, 400, { error });

      // Match coordinator's home, or fallback to requested/first home
      let targetHome = db
        .prepare("SELECT id, name, city FROM homes WHERE coordinator_user_id = ?")
        .get(user.id);

      if (!targetHome && data.homeId) {
        targetHome = db.prepare("SELECT id, name, city FROM homes WHERE id = ?").get(data.homeId);
      }
      if (!targetHome && user.role === "admin") {
        targetHome = db.prepare("SELECT id, name, city FROM homes WHERE verified = 1 ORDER BY id ASC LIMIT 1").get();
      }
      if (!targetHome) {
        // Create a verified partner home record for newly registered coordinators
        const homeName = cleanString(body?.homeName || `${user.name}'s Partner Home`, 140);
        const homeCity = cleanString(body?.city || user.city || "Community Network", 80);
        const createdHome = db
          .prepare(`
            INSERT INTO homes (name, city, address, residents_count, coordinator_name, coordinator_email, coordinator_user_id, verified, about, needs)
            VALUES (?, ?, ?, 30, ?, ?, ?, 1, ?, ?)
          `)
          .run(
            homeName,
            homeCity,
            homeCity,
            user.name,
            user.email,
            user.id,
            "Verified EverBond partner residence welcoming caring volunteers.",
            JSON.stringify([data.category])
          );
        targetHome = { id: Number(createdHome.lastInsertRowid), name: homeName, city: homeCity };
      }

      const result = db
        .prepare(`
          INSERT INTO opportunities (home_id, title, category, schedule, hours_per_week, description, spots_total, spots_filled, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'open')
        `)
        .run(
          targetHome.id,
          data.title,
          data.category,
          data.schedule,
          data.hoursPerWeek,
          data.description,
          data.spotsTotal
        );

      const createdRow = db
        .prepare(`
          SELECT o.*, h.name AS home_name, h.city AS home_city
          FROM opportunities o
          JOIN homes h ON h.id = o.home_id
          WHERE o.id = ?
        `)
        .get(Number(result.lastInsertRowid));

      return sendJson(res, 201, {
        message: "Opportunity published live on EverBond!",
        opportunity: enrichOpportunity(createdRow),
        stats: buildStats(db)
      });
    }

    // 8. Register account
    if (pathname === "/api/auth/register" && method === "POST") {
      const body = await readJsonBody(req);
      const { data, error } = validateRegister(body);
      if (error) return sendJson(res, 400, { error });

      const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(data.email);
      if (existing) {
        return sendJson(res, 409, { error: "An account with this email already exists. Please sign in." });
      }

      const passwordHash = hashPassword(data.password);
      const inserted = db
        .prepare(`
          INSERT INTO users (name, email, password_hash, role, city, skills)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(data.name, data.email, passwordHash, data.role, data.city, data.skills);

      const userId = Number(inserted.lastInsertRowid);
      const session = createSession(db, userId);

      // Link any prior guest applications with the same email to this new account
      db.prepare("UPDATE applications SET user_id = ? WHERE applicant_email = ? AND user_id IS NULL").run(
        userId,
        data.email
      );

      const user = db
        .prepare("SELECT id, name, email, role, city, skills, bio, created_at FROM users WHERE id = ?")
        .get(userId);

      return sendJson(
        res,
        201,
        {
          message: `Welcome to EverBond, ${user.name}!`,
          user,
          stats: buildStats(db)
        },
        { "Set-Cookie": session.cookieHeader }
      );
    }

    // 9. Login
    if (pathname === "/api/auth/login" && method === "POST") {
      const body = await readJsonBody(req);
      const { data, error } = validateLogin(body);
      if (error) return sendJson(res, 400, { error });

      const userRow = db
        .prepare("SELECT id, name, email, password_hash, role, city, skills, bio, created_at FROM users WHERE email = ?")
        .get(data.email);

      if (!userRow || !verifyPassword(data.password, userRow.password_hash)) {
        return sendJson(res, 401, { error: "Invalid email or password. Please check your details and try again." });
      }

      const session = createSession(db, userRow.id);
      const user = {
        id: userRow.id,
        name: userRow.name,
        email: userRow.email,
        role: userRow.role,
        city: userRow.city || "",
        skills: userRow.skills || "",
        bio: userRow.bio || "",
        created_at: userRow.created_at
      };

      return sendJson(
        res,
        200,
        { message: `Welcome back, ${user.name}.`, user },
        { "Set-Cookie": session.cookieHeader }
      );
    }

    // 10. Logout
    if (pathname === "/api/auth/logout" && method === "POST") {
      const clearCookie = destroySession(db, req);
      return sendJson(res, 200, { message: "Signed out successfully." }, { "Set-Cookie": clearCookie });
    }

    // 11. Current authenticated user
    if (pathname === "/api/auth/me" && method === "GET") {
      const user = getAuthenticatedUser(db, req);
      if (!user) return sendJson(res, 200, { authenticated: false, user: null });

      const coordinatorHome =
        user.role === "home_coordinator"
          ? db.prepare("SELECT id, name, city FROM homes WHERE coordinator_user_id = ?").get(user.id) || null
          : null;

      return sendJson(res, 200, {
        authenticated: true,
        user,
        coordinatorHome
      });
    }

    // 12. Submit a volunteer application
    if (pathname === "/api/applications" && method === "POST") {
      const authUser = getAuthenticatedUser(db, req);
      const body = await readJsonBody(req);
      const { data, error } = validateApplication(body, authUser);
      if (error) return sendJson(res, 400, { error });

      const opp = db
        .prepare(`
          SELECT o.*, h.name AS home_name, h.city AS home_city
          FROM opportunities o
          JOIN homes h ON h.id = o.home_id
          WHERE o.id = ?
        `)
        .get(data.opportunityId);

      if (!opp) {
        return sendJson(res, 404, { error: "Selected volunteer opportunity was not found." });
      }
      if (opp.status !== "open" || opp.spots_filled >= opp.spots_total) {
        return sendJson(res, 409, { error: "This opportunity is currently full. Please choose another open role." });
      }

      const duplicate = db
        .prepare(
          `SELECT id FROM applications
           WHERE opportunity_id = ? AND applicant_email = ? AND status NOT IN ('withdrawn', 'rejected')`
        )
        .get(data.opportunityId, data.applicantEmail);

      if (duplicate) {
        return sendJson(res, 409, {
          error: "You have already applied for this opportunity. Check your dashboard for visit updates."
        });
      }

      const inserted = db
        .prepare(`
          INSERT INTO applications (opportunity_id, user_id, applicant_name, applicant_email, phone, availability, message, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
        `)
        .run(
          data.opportunityId,
          authUser ? authUser.id : null,
          data.applicantName,
          data.applicantEmail,
          data.phone,
          data.availability,
          data.message
        );

      const newFilled = opp.spots_filled + 1;
      const newStatus = newFilled >= opp.spots_total ? "filled" : "open";
      db.prepare("UPDATE opportunities SET spots_filled = ?, status = ? WHERE id = ?").run(
        newFilled,
        newStatus,
        opp.id
      );

      const updatedOpp = db
        .prepare(`
          SELECT o.*, h.name AS home_name, h.city AS home_city
          FROM opportunities o
          JOIN homes h ON h.id = o.home_id
          WHERE o.id = ?
        `)
        .get(opp.id);

      return sendJson(res, 201, {
        message: `Application sent to ${opp.home_name}! The coordinator will confirm your first visit within 48 hours.`,
        application: {
          id: Number(inserted.lastInsertRowid),
          opportunityId: opp.id,
          opportunityTitle: opp.title,
          homeName: opp.home_name,
          applicantName: data.applicantName,
          applicantEmail: data.applicantEmail,
          availability: data.availability,
          status: "pending"
        },
        opportunity: enrichOpportunity(updatedOpp),
        stats: buildStats(db)
      });
    }

    // 13. Coordinator / Admin dashboard applications & stats
    if (pathname === "/api/coordinator/applications" && method === "GET") {
      const user = getAuthenticatedUser(db, req);
      if (!user) return sendJson(res, 401, { error: "Please sign in as a coordinator or admin." });
      if (user.role !== "home_coordinator" && user.role !== "admin") {
        return sendJson(res, 403, { error: "Coordinator or admin access is required." });
      }

      const { scope, coordinatorHome, allRows, stats } = getScopedCoordinatorApplications(db, user);
      const statusFilter = cleanString(parsedUrl.searchParams.get("status") || "", 24).toLowerCase();
      const q = cleanString(parsedUrl.searchParams.get("q") || "", 100).toLowerCase();

      const applications = allRows.filter((row) => {
        if (statusFilter && statusFilter !== "all" && row.status !== statusFilter) {
          return false;
        }
        if (q) {
          const hay = [
            row.applicant_name,
            row.applicant_email,
            row.opportunity_title,
            row.home_name,
            row.home_city,
            row.category
          ]
            .join(" ")
            .toLowerCase();
          return hay.includes(q);
        }
        return true;
      });

      return sendJson(res, 200, {
        user,
        scope,
        coordinatorHome,
        stats,
        applications
      });
    }

    // 14. Authenticated user's dashboard applications (personal + incoming if coordinator/admin)
    if (pathname === "/api/applications/mine" && method === "GET") {
      const user = getAuthenticatedUser(db, req);
      if (!user) return sendJson(res, 401, { error: "Please sign in to view your dashboard." });

      const myApplications = db
        .prepare(`
          SELECT a.id, a.opportunity_id, a.applicant_name, a.applicant_email, a.availability, a.message, a.status, a.created_at,
                 o.title AS opportunity_title, o.category, o.schedule, h.name AS home_name, h.city AS home_city
          FROM applications a
          JOIN opportunities o ON o.id = a.opportunity_id
          JOIN homes h ON h.id = o.home_id
          WHERE a.user_id = ? OR a.applicant_email = ?
          ORDER BY a.id DESC
        `)
        .all(user.id, user.email);

      let incomingApplications = [];
      let coordinatorHome = null;
      let incomingStats = null;
      let scope = null;

      if (user.role === "home_coordinator" || user.role === "admin") {
        const scoped = getScopedCoordinatorApplications(db, user);
        incomingApplications = scoped.allRows;
        coordinatorHome = scoped.coordinatorHome;
        incomingStats = scoped.stats;
        scope = scoped.scope;
      }

      return sendJson(res, 200, {
        user,
        scope,
        coordinatorHome,
        applications: myApplications,
        incomingApplications,
        incomingStats
      });
    }

    // 15. Update application status (volunteer withdraw, coordinator/admin approve/reject/complete)
    const appMatch = pathname.match(/^\/api\/applications\/(\d+)$/);
    if (appMatch && method === "PATCH") {
      const user = getAuthenticatedUser(db, req);
      if (!user) return sendJson(res, 401, { error: "Please sign in first." });

      const appId = Number(appMatch[1]);
      const body = await readJsonBody(req);
      const nextStatus = cleanString(body?.status, 24).toLowerCase();

      const appRow = db
        .prepare(`
          SELECT a.*, o.home_id, o.spots_filled, o.spots_total, h.coordinator_user_id
          FROM applications a
          JOIN opportunities o ON o.id = a.opportunity_id
          JOIN homes h ON h.id = o.home_id
          WHERE a.id = ?
        `)
        .get(appId);

      if (!appRow) return sendJson(res, 404, { error: "Application not found." });

      const isOwner = appRow.user_id === user.id || appRow.applicant_email.toLowerCase() === user.email.toLowerCase();
      const isCoordinator =
        user.role === "admin" ||
        (user.role === "home_coordinator" && appRow.coordinator_user_id === user.id);

      if (nextStatus === "withdrawn") {
        if (!isOwner && !isCoordinator) {
          return sendJson(res, 403, { error: "You do not have permission to withdraw this application." });
        }
        if (appRow.status !== "withdrawn" && appRow.status !== "rejected") {
          db.prepare("UPDATE applications SET status = 'withdrawn' WHERE id = ?").run(appId);
          const restoredFilled = Math.max(0, appRow.spots_filled - 1);
          db.prepare("UPDATE opportunities SET spots_filled = ?, status = 'open' WHERE id = ?").run(
            restoredFilled,
            appRow.opportunity_id
          );
        } else if (appRow.status !== "withdrawn") {
          db.prepare("UPDATE applications SET status = 'withdrawn' WHERE id = ?").run(appId);
        }
        return sendJson(res, 200, {
          message: "Application withdrawn and spot reopened.",
          status: "withdrawn",
          stats: buildStats(db)
        });
      }

      if (nextStatus === "rejected") {
        if (!isCoordinator) {
          return sendJson(res, 403, { error: "Only a coordinator or admin can reject applications." });
        }
        if (appRow.status !== "rejected" && appRow.status !== "withdrawn") {
          db.prepare("UPDATE applications SET status = 'rejected' WHERE id = ?").run(appId);
          const restoredFilled = Math.max(0, appRow.spots_filled - 1);
          db.prepare("UPDATE opportunities SET spots_filled = ?, status = 'open' WHERE id = ?").run(
            restoredFilled,
            appRow.opportunity_id
          );
        } else if (appRow.status !== "rejected") {
          db.prepare("UPDATE applications SET status = 'rejected' WHERE id = ?").run(appId);
        }
        return sendJson(res, 200, {
          message: "Application rejected and spot reopened.",
          status: "rejected",
          stats: buildStats(db)
        });
      }

      if (nextStatus === "approved" || nextStatus === "completed") {
        if (!isCoordinator) {
          return sendJson(res, 403, { error: "Only a coordinator or admin can approve or complete applications." });
        }
        if (
          nextStatus === "approved" &&
          (appRow.status === "rejected" || appRow.status === "withdrawn") &&
          appRow.spots_filled < appRow.spots_total
        ) {
          const updatedFilled = appRow.spots_filled + 1;
          const oppStatus = updatedFilled >= appRow.spots_total ? "filled" : "open";
          db.prepare("UPDATE opportunities SET spots_filled = ?, status = ? WHERE id = ?").run(
            updatedFilled,
            oppStatus,
            appRow.opportunity_id
          );
        }
        db.prepare("UPDATE applications SET status = ? WHERE id = ?").run(nextStatus, appId);
        return sendJson(res, 200, {
          message: nextStatus === "approved" ? "Application approved!" : "Visit marked as completed.",
          status: nextStatus,
          stats: buildStats(db)
        });
      }

      return sendJson(res, 400, { error: "Unsupported status transition." });
    }

    return sendJson(res, 404, { error: "API endpoint not found." });
  } catch (err) {
    const status = err.statusCode || 500;
    if (status >= 500) {
      console.error("[EverBond API Error]", err);
    }
    return sendJson(res, status, {
      error: status >= 500 ? "Something went wrong on our server. Please try again." : err.message
    });
  }
}

module.exports = { handleApiRequest };
