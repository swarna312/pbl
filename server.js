"use strict";

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { initDatabase } = require("./src/db");
const { handleApiRequest } = require("./src/api");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2"
};

const BLOCKED_PREFIXES = ["/src/", "/data/", "/tests/", "/archive/"];
const BLOCKED_FILES = new Set(["/server.js", "/package.json", "/package-lock.json"]);

const CLEAN_PAGE_ROUTES = new Map([
  ["/", "index.html"],
  ["/opportunities", "opportunities.html"],
  ["/opportunities/", "opportunities.html"],
  ["/homes", "homes.html"],
  ["/homes/", "homes.html"],
  ["/how-it-works", "how-it-works.html"],
  ["/how-it-works/", "how-it-works.html"],
  ["/volunteer", "volunteer.html"],
  ["/volunteer/", "volunteer.html"],
  ["/coordinator", "coordinator.html"],
  ["/coordinator/", "coordinator.html"]
]);

function createApp({ rootDir = __dirname, dbPath = path.join(__dirname, "data", "everbond.db") } = {}) {
  const db = initDatabase(dbPath);
  const resolvedRoot = path.resolve(rootDir);

  const server = http.createServer(async (req, res) => {
    // Baseline security headers
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");

    const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    const pathname = decodeURIComponent(parsedUrl.pathname);

    // Route API requests
    if (pathname.startsWith("/api/")) {
      await handleApiRequest(db, req, res, parsedUrl);
      return;
    }

    // Serve clean SVG heart favicon so /favicon.ico never 404s
    if (pathname === "/favicon.ico") {
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#D44679" d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';
      res.writeHead(200, {
        "Content-Type": "image/svg+xml",
        "Cache-Control": "public, max-age=86400"
      });
      res.end(svg);
      return;
    }

    // Only allow GET/HEAD for static frontend files
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Method Not Allowed");
      return;
    }

    // Protect backend source, database, and test files from static serving
    if (
      BLOCKED_FILES.has(pathname) ||
      BLOCKED_PREFIXES.some((prefix) => pathname.startsWith(prefix))
    ) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }

    const relativePath = CLEAN_PAGE_ROUTES.has(pathname)
      ? CLEAN_PAGE_ROUTES.get(pathname)
      : pathname.replace(/^\/+/, "");
    const targetPath = path.resolve(resolvedRoot, relativePath);

    // Strict path traversal guard
    if (!targetPath.startsWith(resolvedRoot + path.sep) && targetPath !== resolvedRoot) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }

    fs.stat(targetPath, (statErr, stats) => {
      if (statErr || !stats.isFile()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }

      const ext = path.extname(targetPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || "application/octet-stream";
      const isImmutableAsset = ext === ".jpg" || ext === ".jpeg" || ext === ".png" || ext === ".webp";

      res.writeHead(200, {
        "Content-Type": contentType,
        "Content-Length": stats.size,
        "Cache-Control": isImmutableAsset ? "public, max-age=86400" : "no-cache"
      });

      if (req.method === "HEAD") {
        res.end();
        return;
      }

      const stream = fs.createReadStream(targetPath);
      stream.on("error", () => {
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        }
        res.end("Internal Server Error");
      });
      stream.pipe(res);
    });
  });

  return { server, db };
}

if (require.main === module) {
  const PORT = Number(process.env.PORT || 4173);
  const HOST = process.env.HOST || "127.0.0.1";
  const { server, db } = createApp();

  server.listen(PORT, HOST, () => {
    console.log(`EverBond full-stack server running at http://${HOST}:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      try {
        db.close();
      } catch {
        // ignore close error
      }
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

module.exports = { createApp };
