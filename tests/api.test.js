"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../server");

describe("EverBond Full-Stack REST API & Security Tests", () => {
  let server;
  let db;
  let baseUrl;

  before(async () => {
    const app = createApp({ dbPath: ":memory:" });
    server = app.server;
    db = app.db;
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });

  async function request(path, { method = "GET", body, cookie } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (cookie) headers.Cookie = cookie;

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const setCookie = res.headers.get("set-cookie");
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-JSON static response
    }
    return { status: res.status, json, text, setCookie, headers: res.headers };
  }

  it("serves health, stats, stories, homes, and seeded opportunities", async () => {
    const health = await request("/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.json.status, "ok");
    assert.equal(health.json.database, "connected");

    const stats = await request("/api/stats");
    assert.equal(stats.status, 200);
    assert.ok(stats.json.stats.verifiedHomes >= 148);

    const opps = await request("/api/opportunities");
    assert.equal(opps.status, 200);
    assert.equal(opps.json.opportunities.length, 6);

    const teaching = await request("/api/opportunities?category=Teaching");
    assert.equal(teaching.status, 200);
    assert.equal(teaching.json.opportunities.length, 1);
    assert.equal(teaching.json.opportunities[0].category, "Teaching");

    const search = await request("/api/opportunities?q=Rosewood");
    assert.equal(search.status, 200);
    assert.equal(search.json.opportunities.length, 1);

    const homes = await request("/api/homes");
    assert.equal(homes.status, 200);
    assert.equal(homes.json.homes.length, 6);

    const stories = await request("/api/stories");
    assert.equal(stories.status, 200);
    assert.equal(stories.json.stories.length, 2);
  });

  it("blocks access to backend source files and serves frontend assets cleanly", async () => {
    const blockedServer = await request("/server.js");
    assert.equal(blockedServer.status, 404);

    const blockedDb = await request("/src/db.js");
    assert.equal(blockedDb.status, 404);

    const index = await request("/");
    assert.equal(index.status, 200);
    assert.match(index.text, /No one should/);

    const fav = await request("/favicon.ico");
    assert.equal(fav.status, 200);
  });

  it("supports full volunteer signup, duplicate rejection, login, apply, withdraw & spot restoration", async () => {
    // Register new volunteer
    const reg = await request("/api/auth/register", {
      method: "POST",
      body: {
        name: "Aarav Patel",
        email: "aarav@example.com",
        password: "StrongPassword123!",
        role: "volunteer",
        city: "Mumbai"
      }
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.json.user.email, "aarav@example.com");
    assert.ok(reg.setCookie && reg.setCookie.includes("everbond_session="));

    const cookie = reg.setCookie.split(";")[0];

    // Duplicate email rejected
    const dup = await request("/api/auth/register", {
      method: "POST",
      body: {
        name: "Aarav Duplicate",
        email: "aarav@example.com",
        password: "StrongPassword123!"
      }
    });
    assert.equal(dup.status, 409);

    // /api/auth/me confirms session
    const me = await request("/api/auth/me", { cookie });
    assert.equal(me.status, 200);
    assert.equal(me.json.authenticated, true);
    assert.equal(me.json.user.name, "Aarav Patel");

    // Pick first open opportunity
    const oppsBefore = await request("/api/opportunities");
    const targetOpp = oppsBefore.json.opportunities[0];
    const initialSpotsLeft = targetOpp.spotsLeft;

    // Submit application
    const apply = await request("/api/applications", {
      method: "POST",
      cookie,
      body: {
        opportunityId: targetOpp.id,
        availability: "Sundays · 10am",
        message: "Excited to visit and help out!"
      }
    });
    assert.equal(apply.status, 201);
    assert.equal(apply.json.opportunity.spotsLeft, initialSpotsLeft - 1);

    // Prevent duplicate application to same opportunity
    const dupApply = await request("/api/applications", {
      method: "POST",
      cookie,
      body: {
        opportunityId: targetOpp.id,
        availability: "Sundays · 10am"
      }
    });
    assert.equal(dupApply.status, 409);

    // Volunteer dashboard shows application
    const mine = await request("/api/applications/mine", { cookie });
    assert.equal(mine.status, 200);
    assert.equal(mine.json.applications.length, 1);
    const appId = mine.json.applications[0].id;

    // Volunteer cannot post opportunity (403)
    const forbiddenPost = await request("/api/opportunities", {
      method: "POST",
      cookie,
      body: {
        title: "Unauthorized Role",
        category: "Companionship",
        schedule: "Fridays",
        description: "Volunteers should not be able to publish opportunities.",
        spotsTotal: 3
      }
    });
    assert.equal(forbiddenPost.status, 403);

    // Withdraw application restores open spot
    const withdraw = await request(`/api/applications/${appId}`, {
      method: "PATCH",
      cookie,
      body: { status: "withdrawn" }
    });
    assert.equal(withdraw.status, 200);
    assert.equal(withdraw.json.status, "withdrawn");

    const oppsAfter = await request("/api/opportunities");
    const refreshedOpp = oppsAfter.json.opportunities.find((o) => o.id === targetOpp.id);
    assert.equal(refreshedOpp.spotsLeft, initialSpotsLeft);

    // Logout clears session
    const logout = await request("/api/auth/logout", { method: "POST", cookie });
    assert.equal(logout.status, 200);

    const meAfterLogout = await request("/api/auth/me", { cookie });
    assert.equal(meAfterLogout.json.authenticated, false);
  });

  it("supports coordinator login, publishing a new opportunity, approving an application, and home partnership intake", async () => {
    // Bad password rejected
    const badLogin = await request("/api/auth/login", {
      method: "POST",
      body: { email: "ananya@willowbrook.org", password: "wrong-password" }
    });
    assert.equal(badLogin.status, 401);

    // Valid coordinator login
    const login = await request("/api/auth/login", {
      method: "POST",
      body: { email: "ananya@willowbrook.org", password: "EverBond2026!" }
    });
    assert.equal(login.status, 200);
    assert.equal(login.json.user.role, "home_coordinator");
    const coordCookie = login.setCookie.split(";")[0];

    // Coordinator publishes new opportunity
    const created = await request("/api/opportunities", {
      method: "POST",
      cookie: coordCookie,
      body: {
        title: "Sunday Courtyard Poetry Circle",
        category: "Entertainment",
        schedule: "Sundays · 10:30 AM",
        description: "Read classic Hindi and English poetry with our garden club residents.",
        spotsTotal: 3
      }
    });
    assert.equal(created.status, 201);
    const newOppId = created.json.opportunity.id;

    // Guest applies to the coordinator's brand-new opportunity
    const guestApply = await request("/api/applications", {
      method: "POST",
      body: {
        opportunityId: newOppId,
        name: "Diya Nair",
        email: "diya@example.com",
        availability: "Sundays",
        message: "I would love to read Tagore and Gulzar poems."
      }
    });
    assert.equal(guestApply.status, 201);
    const guestAppId = guestApply.json.application.id;

    // Coordinator sees incoming application and approves it
    const dash = await request("/api/applications/mine", { cookie: coordCookie });
    assert.equal(dash.status, 200);
    assert.ok(dash.json.incomingApplications.some((a) => a.id === guestAppId));

    const approved = await request(`/api/applications/${guestAppId}`, {
      method: "PATCH",
      cookie: coordCookie,
      body: { status: "approved" }
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.json.status, "approved");

    // Partner home request succeeds
    const partner = await request("/api/homes/partner", {
      method: "POST",
      body: {
        homeName: "Lotus Care Residence",
        city: "Jaipur",
        contactName: "Vikram Singh",
        contactEmail: "vikram@lotuscare.org",
        residentsCount: 40,
        primaryNeeds: "Companionship, Teaching"
      }
    });
    assert.equal(partner.status, 201);
    assert.ok(partner.json.partnershipId > 0);
  });

  it("supports admin coordinator login, viewing all applications with stats, approve/reject, and volunteer visibility", async () => {
    // 1. Register a volunteer and submit two applications on different homes
    const volReg = await request("/api/auth/register", {
      method: "POST",
      body: {
        name: "Kabir Verma",
        email: "kabir@example.com",
        password: "Password123!",
        role: "volunteer",
        city: "Pune"
      }
    });
    assert.equal(volReg.status, 201);
    const volCookie = volReg.setCookie.split(";")[0];

    // Volunteer cannot access coordinator applications API
    const forbiddenCoord = await request("/api/coordinator/applications", { cookie: volCookie });
    assert.equal(forbiddenCoord.status, 403);

    const opps = await request("/api/opportunities");
    const oppA = opps.json.opportunities.find((o) => o.homeName === "Rosewood Terrace");
    const oppB = opps.json.opportunities.find((o) => o.homeName === "Cedar Grove Care");
    assert.ok(oppA && oppB);
    const initialSpotsB = oppB.spotsLeft;

    const appARes = await request("/api/applications", {
      method: "POST",
      cookie: volCookie,
      body: { opportunityId: oppA.id, availability: "Saturdays", message: "Happy to teach tech." }
    });
    const appBRes = await request("/api/applications", {
      method: "POST",
      cookie: volCookie,
      body: { opportunityId: oppB.id, availability: "Weekdays", message: "Nursing student helper." }
    });
    assert.equal(appARes.status, 201);
    assert.equal(appBRes.status, 201);
    const appAId = appARes.json.application.id;
    const appBId = appBRes.json.application.id;

    // 2. Sign in with seeded Admin Coordinator demo account
    const adminLogin = await request("/api/auth/login", {
      method: "POST",
      body: { email: "coordinator@everbond.org", password: "Coordinator2026!" }
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.json.user.role, "admin");
    const adminCookie = adminLogin.setCookie.split(";")[0];

    // 3. Coordinator sees ALL applications across ALL homes + stats
    const coordBefore = await request("/api/coordinator/applications", { cookie: adminCookie });
    assert.equal(coordBefore.status, 200);
    assert.equal(coordBefore.json.scope, "all");
    assert.ok(coordBefore.json.applications.some((a) => a.id === appAId));
    assert.ok(coordBefore.json.applications.some((a) => a.id === appBId));
    assert.equal(
      coordBefore.json.stats.total,
      coordBefore.json.applications.length
    );
    const pendingBefore = coordBefore.json.stats.pending;
    const approvedBefore = coordBefore.json.stats.approved;
    const rejectedBefore = coordBefore.json.stats.rejected;

    // 4. Approve appA and Reject appB
    const approveRes = await request(`/api/applications/${appAId}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { status: "approved" }
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.json.status, "approved");

    const rejectRes = await request(`/api/applications/${appBId}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { status: "rejected" }
    });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.json.status, "rejected");

    // 5. Verify stats updated accurately
    const coordAfter = await request("/api/coordinator/applications", { cookie: adminCookie });
    assert.equal(coordAfter.json.stats.pending, pendingBefore - 2);
    assert.equal(coordAfter.json.stats.approved, approvedBefore + 1);
    assert.equal(coordAfter.json.stats.rejected, rejectedBefore + 1);

    // Filter by rejected works
    const onlyRejected = await request("/api/coordinator/applications?status=rejected", {
      cookie: adminCookie
    });
    assert.ok(onlyRejected.json.applications.some((a) => a.id === appBId));
    assert.ok(onlyRejected.json.applications.every((a) => a.status === "rejected"));

    // 6. Rejecting reopened the spot on oppB
    const oppsAfter = await request("/api/opportunities");
    const refreshedB = oppsAfter.json.opportunities.find((o) => o.id === oppB.id);
    assert.equal(refreshedB.spotsLeft, initialSpotsB);

    // 7. Volunteer sees updated Approved and Rejected statuses in their dashboard
    const volMine = await request("/api/applications/mine", { cookie: volCookie });
    assert.equal(volMine.status, 200);
    const volAppA = volMine.json.applications.find((a) => a.id === appAId);
    const volAppB = volMine.json.applications.find((a) => a.id === appBId);
    assert.equal(volAppA.status, "approved");
    assert.equal(volAppB.status, "rejected");
  });

  it("migrates legacy applications table CHECK constraint to support rejected status", async () => {
    const fs = require("node:fs");
    const os = require("node:os");
    const path = require("node:path");
    const { DatabaseSync } = require("node:sqlite");
    const { initDatabase } = require("../src/db");

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "everbond-migrate-"));
    const tmpDb = path.join(tmpDir, "legacy.db");

    try {
      const legacy = new DatabaseSync(tmpDb);
      legacy.exec(`
        CREATE TABLE users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE COLLATE NOCASE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'volunteer',
          city TEXT DEFAULT '',
          skills TEXT DEFAULT '',
          bio TEXT DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE homes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          city TEXT NOT NULL,
          address TEXT NOT NULL,
          residents_count INTEGER NOT NULL DEFAULT 30,
          coordinator_name TEXT NOT NULL,
          coordinator_email TEXT NOT NULL,
          coordinator_user_id INTEGER,
          verified INTEGER NOT NULL DEFAULT 1,
          about TEXT NOT NULL,
          needs TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE opportunities (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          home_id INTEGER NOT NULL,
          title TEXT NOT NULL,
          category TEXT NOT NULL,
          schedule TEXT NOT NULL,
          hours_per_week REAL NOT NULL DEFAULT 2,
          description TEXT NOT NULL,
          spots_total INTEGER NOT NULL DEFAULT 4,
          spots_filled INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'open',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE applications (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          opportunity_id INTEGER NOT NULL,
          user_id INTEGER,
          applicant_name TEXT NOT NULL,
          applicant_email TEXT NOT NULL COLLATE NOCASE,
          phone TEXT DEFAULT '',
          availability TEXT DEFAULT 'Flexible',
          message TEXT DEFAULT '',
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'completed', 'withdrawn')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO homes (name, city, address, coordinator_name, coordinator_email, about)
        VALUES ('Test Home', 'Pune', '1 Main St', 'Coord', 'c@example.com', 'Test');
        INSERT INTO opportunities (home_id, title, category, schedule, description)
        VALUES (1, 'Tea Time', 'Companionship', 'Fridays', 'Drink tea together');
        INSERT INTO applications (opportunity_id, applicant_name, applicant_email, status)
        VALUES (1, 'Legacy Vol', 'legacy@example.com', 'pending');
      `);
      legacy.close();

      const migrated = initDatabase(tmpDb);
      migrated.prepare("UPDATE applications SET status = 'rejected' WHERE id = 1").run();
      const row = migrated.prepare("SELECT status FROM applications WHERE id = 1").get();
      assert.equal(row.status, "rejected");

      const demoAdmin = migrated
        .prepare("SELECT role FROM users WHERE email = 'coordinator@everbond.org'")
        .get();
      assert.equal(demoAdmin.role, "admin");
      migrated.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("serves multi-page routes and supports pausing opportunities and approving home partnerships", async () => {
    for (const route of ["/", "/opportunities", "/homes", "/how-it-works", "/volunteer", "/coordinator"]) {
      const page = await request(route);
      assert.equal(page.status, 200, `Expected 200 for ${route}`);
      assert.match(page.text, /EverBond/);
    }

    // Login as admin coordinator
    const login = await request("/api/auth/login", {
      method: "POST",
      body: { email: "coordinator@everbond.org", password: "Coordinator2026!" }
    });
    const adminCookie = login.setCookie.split(";")[0];

    // Pause an opportunity and confirm it is hidden from public list but visible to coordinator
    const allOppsBefore = await request("/api/coordinator/opportunities", { cookie: adminCookie });
    assert.equal(allOppsBefore.status, 200);
    const targetOpp = allOppsBefore.json.opportunities[0];

    const paused = await request(`/api/opportunities/${targetOpp.id}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { status: "paused" }
    });
    assert.equal(paused.status, 200);
    assert.equal(paused.json.opportunity.status, "paused");

    const publicAfterPause = await request("/api/opportunities");
    assert.ok(!publicAfterPause.json.opportunities.some((o) => o.id === targetOpp.id));

    const coordAfterPause = await request("/api/coordinator/opportunities", { cookie: adminCookie });
    const pausedRow = coordAfterPause.json.opportunities.find((o) => o.id === targetOpp.id);
    assert.equal(pausedRow.status, "paused");

    // Reopen it
    const reopened = await request(`/api/opportunities/${targetOpp.id}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { status: "open" }
    });
    assert.equal(reopened.status, 200);
    assert.ok(reopened.json.opportunity.status === "open" || reopened.json.opportunity.status === "filled");

    // Approve submitted partnership request -> appears in verified homes directory
    const submitPartner = await request("/api/homes/partner", {
      method: "POST",
      body: {
        homeName: "Golden Petals Residence",
        city: "Nagpur",
        contactName: "Dr. Sunita Joshi",
        contactEmail: "sunita@goldenpetals.org",
        residentsCount: 28,
        primaryNeeds: "Companionship, Music"
      }
    });
    assert.equal(submitPartner.status, 201);
    const pId = submitPartner.json.partnershipId;

    const listPartners = await request("/api/homes/partnerships", { cookie: adminCookie });
    assert.equal(listPartners.status, 200);
    assert.ok(listPartners.json.partnerships.some((p) => p.id === pId));

    const approvePartner = await request(`/api/homes/partnerships/${pId}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { status: "approved" }
    });
    assert.equal(approvePartner.status, 200);
    assert.equal(approvePartner.json.status, "approved");

    const homesAfter = await request("/api/homes");
    assert.ok(homesAfter.json.homes.some((h) => h.name === "Golden Petals Residence"));
  });
});
