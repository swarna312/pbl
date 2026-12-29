"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { hashPassword } = require("./auth");

function initDatabase(dbPath) {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA foreign_keys = ON;");
  if (dbPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'volunteer' CHECK (role IN ('volunteer', 'home_coordinator', 'admin')),
      city TEXT DEFAULT '',
      skills TEXT DEFAULT '',
      bio TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS homes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      city TEXT NOT NULL,
      address TEXT NOT NULL,
      residents_count INTEGER NOT NULL DEFAULT 30,
      coordinator_name TEXT NOT NULL,
      coordinator_email TEXT NOT NULL,
      coordinator_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      verified INTEGER NOT NULL DEFAULT 1,
      about TEXT NOT NULL,
      needs TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS opportunities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      home_id INTEGER NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('Companionship', 'Teaching', 'Medical help', 'Entertainment', 'Basic support')),
      schedule TEXT NOT NULL,
      hours_per_week REAL NOT NULL DEFAULT 2,
      description TEXT NOT NULL,
      spots_total INTEGER NOT NULL DEFAULT 4,
      spots_filled INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'filled', 'paused')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      opportunity_id INTEGER NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      applicant_name TEXT NOT NULL,
      applicant_email TEXT NOT NULL COLLATE NOCASE,
      phone TEXT DEFAULT '',
      availability TEXT DEFAULT 'Flexible',
      message TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'completed', 'withdrawn')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS home_partnerships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      home_name TEXT NOT NULL,
      city TEXT NOT NULL,
      contact_name TEXT NOT NULL,
      contact_email TEXT NOT NULL COLLATE NOCASE,
      phone TEXT DEFAULT '',
      residents_count INTEGER NOT NULL DEFAULT 30,
      primary_needs TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL,
      home_name TEXT NOT NULL,
      quote TEXT NOT NULL,
      featured INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_opportunities_category ON opportunities(category);
    CREATE INDEX IF NOT EXISTS idx_opportunities_home ON opportunities(home_id);
    CREATE INDEX IF NOT EXISTS idx_applications_opp ON applications(opportunity_id);
    CREATE INDEX IF NOT EXISTS idx_applications_user ON applications(user_id);
    CREATE INDEX IF NOT EXISTS idx_applications_email ON applications(applicant_email);
  `);

  migrateApplicationsStatusCheck(db);
  seedInitialData(db);
  ensureCoordinatorDemoAccount(db);
  return db;
}

function migrateApplicationsStatusCheck(db) {
  const tableRow = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'applications'")
    .get();
  if (!tableRow || typeof tableRow.sql !== "string") return;
  if (tableRow.sql.includes("'rejected'")) return;

  db.exec("PRAGMA foreign_keys = OFF;");
  try {
    db.exec("BEGIN TRANSACTION;");
    db.exec(`
      CREATE TABLE applications_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        opportunity_id INTEGER NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        applicant_name TEXT NOT NULL,
        applicant_email TEXT NOT NULL COLLATE NOCASE,
        phone TEXT DEFAULT '',
        availability TEXT DEFAULT 'Flexible',
        message TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'completed', 'withdrawn')),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      INSERT INTO applications_new (
        id, opportunity_id, user_id, applicant_name, applicant_email,
        phone, availability, message, status, created_at
      )
      SELECT
        id, opportunity_id, user_id, applicant_name, applicant_email,
        phone, availability, message, status, created_at
      FROM applications;

      DROP TABLE applications;
      ALTER TABLE applications_new RENAME TO applications;

      CREATE INDEX IF NOT EXISTS idx_applications_opp ON applications(opportunity_id);
      CREATE INDEX IF NOT EXISTS idx_applications_user ON applications(user_id);
      CREATE INDEX IF NOT EXISTS idx_applications_email ON applications(applicant_email);
    `);
    db.exec("COMMIT;");
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  } finally {
    db.exec("PRAGMA foreign_keys = ON;");
  }
}

function ensureCoordinatorDemoAccount(db) {
  const existing = db
    .prepare("SELECT id FROM users WHERE email = ?")
    .get("coordinator@everbond.org");
  if (existing) return;

  db.prepare(`
    INSERT INTO users (name, email, password_hash, role, city, skills, bio)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    "Dr. Priya Nair",
    "coordinator@everbond.org",
    hashPassword("Coordinator2026!"),
    "admin",
    "All Partner Homes",
    "Volunteer screening, elder care operations, program coordination",
    "Lead EverBond Coordinator overseeing volunteer applications across all verified partner homes."
  );
}

function seedInitialData(db) {
  const existingHomes = db.prepare("SELECT COUNT(*) AS count FROM homes").get().count;
  if (existingHomes > 0) return;

  const insertUser = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, city, skills, bio)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const demoPassHash = hashPassword("EverBond2026!");

  const coordResult = insertUser.run(
    "Ananya Deshmukh",
    "ananya@willowbrook.org",
    demoPassHash,
    "home_coordinator",
    "Pune",
    "Resident wellbeing, music therapy, volunteer onboarding",
    "Care Coordinator at Willowbrook Senior Home connecting elders with warm weekly visitors."
  );
  const coordUserId = Number(coordResult.lastInsertRowid);

  const volResult = insertUser.run(
    "Maya Sharma",
    "maya@everbond.org",
    demoPassHash,
    "volunteer",
    "Pune",
    "Companionship, sketching, smartphone coaching",
    "Product designer who spends Thursday afternoons over chamomile tea and sketching with residents."
  );
  const volUserId = Number(volResult.lastInsertRowid);

  const insertHome = db.prepare(`
    INSERT INTO homes (name, city, address, residents_count, coordinator_name, coordinator_email, coordinator_user_id, verified, about, needs)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `);

  const homesSeed = [
    [
      "Willowbrook Senior Home",
      "Pune",
      "18 Banyan Courtyard Rd, Koregaon Park",
      42,
      "Ananya Deshmukh",
      "ananya@willowbrook.org",
      coordUserId,
      "Sunlit garden residence focused on quiet companionship, afternoon tea circles, and creative arts.",
      JSON.stringify(["Companionship", "Entertainment"])
    ],
    [
      "Rosewood Terrace",
      "Bengaluru",
      "44 Indiranagar Blossom Lane",
      36,
      "Meera Nair",
      "meera@rosewoodterrace.org",
      null,
      "Warm community home where residents love learning video calls, reading together, and weekend music.",
      JSON.stringify(["Teaching", "Companionship"])
    ],
    [
      "Cedar Grove Care",
      "Mumbai",
      "92 Bandra West Promenade",
      54,
      "Dr. Kavita Rao",
      "kavita@cedargrovecare.org",
      null,
      "Assisted residence with in-house nursing and gentle physiotherapy gardens welcoming trained helpers.",
      JSON.stringify(["Medical help", "Basic support"])
    ],
    [
      "Magnolia Haven",
      "Hyderabad",
      "14 Jubilee Park Avenue",
      38,
      "Suresh Reddy",
      "suresh@magnoliahaven.org",
      null,
      "Joyful courtyard residence hosting Sunday acoustic sessions, chess tournaments, and poetry readings.",
      JSON.stringify(["Entertainment", "Companionship"])
    ],
    [
      "Meadowview Residence",
      "Delhi NCR",
      "27 Gulmohar Enclave",
      48,
      "Priya Malhotra",
      "priya@meadowview.org",
      null,
      "Family-centred senior residence welcoming volunteers for letter writing, meal company, and everyday care.",
      JSON.stringify(["Basic support", "Teaching"])
    ],
    [
      "Blossom Oaks Home",
      "Chennai",
      "61 Adyar Banyan Street",
      32,
      "Lakshmi Krishnan",
      "lakshmi@blossomoaks.org",
      null,
      "Peaceful coastal senior home preserving residents' oral histories, recipes, and cherished memories.",
      JSON.stringify(["Companionship", "Basic support"])
    ]
  ];

  const homeIds = {};
  for (const h of homesSeed) {
    const res = insertHome.run(...h);
    homeIds[h[0]] = Number(res.lastInsertRowid);
  }

  const insertOpp = db.prepare(`
    INSERT INTO opportunities (home_id, title, category, schedule, hours_per_week, description, spots_total, spots_filled, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open')
  `);

  const oppsSeed = [
    [
      homeIds["Willowbrook Senior Home"],
      "Afternoon Tea & Garden Walks",
      "Companionship",
      "Thursdays · 2 hrs / week",
      2,
      "Sit in the sunlit courtyard, listen to life stories, or take a peaceful stroll with an elder who longs for a familiar weekly friend.",
      5,
      1
    ],
    [
      homeIds["Rosewood Terrace"],
      "Gentle Smartphone & Video-Call Coaching",
      "Teaching",
      "Saturdays · 1.5 hrs",
      1.5,
      "Patiently help residents video-call grandchildren, send voice notes, read e-books, and stay safely connected online.",
      4,
      1
    ],
    [
      homeIds["Cedar Grove Care"],
      "Wellness Check-Ins & Physio Companion",
      "Medical help",
      "Flexible weekdays · 2 hrs",
      2,
      "For nursing students and trained helpers: assist resident care nurses with gentle mobility stretches, hydration checks, and calm reassurance.",
      3,
      1
    ],
    [
      homeIds["Magnolia Haven"],
      "Acoustic Music, Reading & Chess Club",
      "Entertainment",
      "Sunday mornings · 2 hrs",
      2,
      "Bring a guitar, read classic poetry aloud, or host a joyful morning of carrom, watercolour painting, and timeless melodies.",
      6,
      1
    ],
    [
      homeIds["Meadowview Residence"],
      "Letter Writing & Everyday Assistance",
      "Basic support",
      "Flexible · 2 hrs / week",
      2,
      "Help write letters to family, organise photo albums, read mail aloud, or accompany residents during sunny patio meal hours.",
      6,
      0
    ],
    [
      homeIds["Blossom Oaks Home"],
      "Memory Journal & Life-Story Recording",
      "Companionship",
      "Weekday evenings · 1.5 hrs",
      1.5,
      "Sit beside an elder and help transcribe their favourite childhood stories, recipes, and wisdom into a keepsake booklet for their family.",
      4,
      1
    ]
  ];

  const opps = [];
  for (let i = 0; i < oppsSeed.length; i++) {
    opps.push(Number(insertOpp.run(...oppsSeed[i]).lastInsertRowid));
  }
  const firstOppId = opps[0];
  const secondOppId = opps[1];
  const fourthOppId = opps[3];

  // Seed one active approved visit for demo volunteer Maya Sharma
  const insertSeedApp = db.prepare(`
    INSERT INTO applications (opportunity_id, user_id, applicant_name, applicant_email, phone, availability, message, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertSeedApp.run(
    firstOppId,
    volUserId,
    "Maya Sharma",
    "maya@everbond.org",
    "+91 98201 44120",
    "Thursdays 4:00 PM – 6:00 PM",
    "I love bringing my sketchbook and sharing quiet tea conversations in the garden.",
    "approved"
  );
  // Seed two pending applications matching pre-filled spots so the Coordinator Dashboard is ready to demo
  insertSeedApp.run(
    secondOppId,
    null,
    "Rohan Mehta",
    "rohan@example.com",
    "+91 98450 22198",
    "Saturdays · 1.5 hrs",
    "Happy to patiently guide elders through WhatsApp video calls and phone safety tips.",
    "pending"
  );
  insertSeedApp.run(
    fourthOppId,
    null,
    "Sneha Kulkarni",
    "sneha@example.com",
    "+91 97012 88341",
    "Sunday mornings · 2 hrs",
    "I play acoustic guitar and would love to host a nostalgic music and storytelling morning.",
    "pending"
  );

  // Seed heartfelt community stories
  const insertStory = db.prepare(`
    INSERT INTO stories (author_name, author_role, home_name, quote, featured)
    VALUES (?, ?, ?, ?, 1)
  `);

  insertStory.run(
    "Ananya Deshmukh",
    "Care Coordinator",
    "Willowbrook Senior Home",
    "Every Thursday at 4pm, Maya arrives with chamomile tea and her sketchbook. Mr. Kulkarni hasn't smiled this brightly in three years."
  );
  insertStory.run(
    "Rohan Mehta",
    "EverBond Volunteer · 42 visits",
    "Rosewood Terrace",
    "I signed up to help teach video calls for an hour a week. Six months later, Mrs. Clara feels like my own grandmother."
  );
}

module.exports = { initDatabase };
