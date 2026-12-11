import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFile, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";

export const visualEngineMount = "/tools/visual-engine";
const defaultRoot = fileURLToPath(new URL("./visual-engine/", import.meta.url));
const directories = new Set(["ROCK", "C800", "GM32", "X9", "X10", "MOON", "C1200", "HDRI", "SCENE"]);
const rootFiles = new Set(["index.html", "archive.js", "ui-enhance.js"]);
const types = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".gz": "application/gzip"
};

export async function serveVisualEngine(req, res, pathname, root = process.env.VISUAL_ENGINE_ROOT || defaultRoot) {
  if (!["GET", "HEAD"].includes(req.method)) {
    res.writeHead(405, { Allow: "GET, HEAD" });
    res.end();
    return;
  }
  if (pathname === visualEngineMount) {
    res.writeHead(308, { Location: `${visualEngineMount}/` }); res.end(); return;
  }
  let relative = pathname.slice(visualEngineMount.length).replace(/^\//, "") || "index.html";
  if (relative.endsWith("/")) relative += "index.html";
  const parts = relative.split("/");
  const extension = path.extname(relative).toLowerCase();
  const safe = !parts.some(part => !part || part.startsWith(".") || part.includes("\\") || part.includes(":")) &&
    (parts.length === 1 ? rootFiles.has(relative) : directories.has(parts[0])) && types[extension];
  const rootPath = path.resolve(root);
  const target = path.resolve(rootPath, ...parts);
  if (!safe || !target.startsWith(rootPath + path.sep)) {
    res.writeHead(404); res.end(); return;
  }
  try {
    const info = await stat(target);
    if (!info.isFile()) { res.writeHead(404); res.end(); return; }
    const headers = {
      "Content-Type": types[extension], "X-Content-Type-Options": "nosniff",
      "Cache-Control": extension === ".html" ? "no-store" : "private, max-age=300"
    };
    if (extension === ".html") {
      const html = (await readFile(target, "utf8")).replace(/<\/body>/i,
        '<script src="/visual-engine-bridge.js?v=20261211"></script></body>');
      res.writeHead(200, { ...headers, "Content-Length": Buffer.byteLength(html) });
      res.end(req.method === "HEAD" ? "" : html);
    } else {
      res.writeHead(200, { ...headers, "Content-Length": info.size });
      if (req.method === "HEAD") res.end();
      else createReadStream(target).on("error", () => res.destroy()).pipe(res);
    }
  } catch (error) {
    if (!["ENOENT", "ENOTDIR"].includes(error.code)) throw error;
    res.writeHead(404); res.end();
  }
}
