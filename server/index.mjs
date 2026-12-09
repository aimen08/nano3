// Production server: serves the built app from dist/ and the /api routes.
// Usage: npm run build && npm start   (reads GEMINI_API_KEY from .env if present)

import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApiMiddleware } from "./gemini.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const port = Number(process.env.PORT ?? 5173);

const api = createApiMiddleware({
  rootDir: root,
  getServerKey: () => process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "",
});

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2" };

http
  .createServer(async (req, res) => {
    if ((req.url ?? "").startsWith("/api/")) return api(req, res);
    const urlPath = decodeURIComponent((req.url ?? "/").split("?")[0]);
    let file = path.join(dist, urlPath === "/" ? "index.html" : urlPath);
    if (!file.startsWith(dist)) file = path.join(dist, "index.html");
    try {
      const data = await fs.readFile(file);
      res.setHeader("Content-Type", types[path.extname(file)] ?? "application/octet-stream");
      res.end(data);
    } catch {
      res.setHeader("Content-Type", "text/html");
      res.end(await fs.readFile(path.join(dist, "index.html")));
    }
  })
  .listen(port, "127.0.0.1", () => console.log(`Layer Studio on http://127.0.0.1:${port}`));
