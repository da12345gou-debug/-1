import http from "node:http";
import { readFile, readdir, stat as statFile, writeFile, mkdir, utimes } from "node:fs/promises";
import { createReadStream, createWriteStream, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import dns from "node:dns";

import { independentExtensionTools, proxyIndependentExtension } from "./tools/extension-branches.mjs";
import { GenerationBudget } from "./tools/generation-budget.mjs";
import { readBudgetReceipts, budgetReceiptCookie } from "./tools/generation-budget-cookies.mjs";
import { TrustedDevices } from "./tools/trusted-device.mjs";
import { resolveGenerationModels } from "./tools/aggregate/image-models.mjs";
import { visualEngineMount, serveVisualEngine } from "./tools/visual-engine-server.mjs";
import { createActivity } from "./tools/activity-node.mjs";

dns.setDefaultResultOrder("ipv4first");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "public");
const logsDir = path.join(__dirname, "logs");
const generatedOutputRoot = path.resolve(process.env.GENERATED_OUTPUT_ROOT || path.join(__dirname, "generated-images"));
const generationBudget = new GenerationBudget(path.join(generatedOutputRoot, "_usage", "daily-budget.json"));
const port = Number(process.env.PORT || 10000);
const host = process.env.HOST || "0.0.0.0";
const accessPassword = String(process.env.WORKBENCH_ACCESS_PASSWORD || process.env.ACCESS_PASSWORD || "").trim();
const ownerAccessPassword = String(process.env.WORKBENCH_OWNER_PASSWORD || "").trim();
if (!accessPassword) throw new Error("请通过部署环境配置 WORKBENCH_ACCESS_PASSWORD。");
const budgetSecret = String(process.env.WORKBENCH_BUDGET_SECRET || ownerAccessPassword || accessPassword);
const activity=createActivity({source:'workbench',secret:budgetSecret,dir:path.join(generatedOutputRoot,'_activity-outbox'),clientPath:new URL('./tools/activity-client.js',import.meta.url)});
const trustedDevices = new TrustedDevices(budgetSecret);
const sharedDailyLimit = Number(process.env.SHARED_DAILY_LIMIT || 20);
const sharedAggregateDailyLimit = Number(process.env.SHARED_AGGREGATE_DAILY_LIMIT || 5);
const temporaryAggregateLimitDate = "2026-08-07";
const temporaryAggregateDailyLimit = 20;
const extendDailyLimit = Number(process.env.EXTEND_DAILY_LIMIT || 1);
const sessions = new Map();
const usageByDate = new Map();
const extendUsageCookieName = "gtm_extend_daily";
const workbenchUserCookieName = "gtm_workbench_user";

if (!existsSync(logsDir)) mkdirSync(logsDir, { recursive: true });
if (!existsSync(generatedOutputRoot)) mkdirSync(generatedOutputRoot, { recursive: true });

const tools = [
  {
    id: "landing",
    name: "落地页一键延展",
    sourceUrl: "http://127.0.0.1:4174/",
    port: Number(process.env.LANDING_COPY_PORT || 5174),
    path: "/landing",
    mountPath: "/tools/landing",
    cwd: path.join(__dirname, "tools", "landing")
  },
  {
    id: "aggregate",
    name: "产品海报一键生成",
    sourceUrl: "http://127.0.0.1:4173/",
    port: Number(process.env.AGGREGATE_COPY_PORT || 5173),
    path: "/",
    mountPath: "/tools/aggregate",
    cwd: path.join(__dirname, "tools", "aggregate")
  },
  {
    id: "copy",
    name: "一键换品",
    sourceUrl: "http://127.0.0.1:4188/",
    port: Number(process.env.COPY_COPY_PORT || 5188),
    path: "/",
    mountPath: "/tools/copy",
    cwd: path.join(__dirname, "tools", "copy")
  },
  {
    id: "extend",
    disabled: true,
    name: "GTM全渠道一键延展工具",
    sourceUrl: "http://127.0.0.1:5198/",
    port: Number(process.env.EXTEND_COPY_PORT || 5198),
    path: "/",
    mountPath: "/tools/extend",
    cwd: path.join(__dirname, "tools", "extend")
  }
];

tools.push(...independentExtensionTools(__dirname));

const children = new Map();
const imageExtensions = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function toolUrl(tool) {
  return `http://127.0.0.1:${tool.port}${tool.path}`;
}

function mountedToolUrl(tool) {
  return `${tool.mountPath}/`;
}

function toolOutputDir(tool) {
  return path.join(generatedOutputRoot, tool.id);
}

function legacyToolOutputDir(tool) {
  return path.join(tool.cwd, "outputs");
}

function clampInteger(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(number)));
}

function toPublicPath(filePath, rootPath) {
  return path.relative(rootPath, filePath).split(path.sep).join("/");
}

async function collectImagesFromDir(rootPath, sinceMs, tool, seen) {
  const images = [];
  if (!existsSync(rootPath)) return images;
  let entries = [];
  try {
    entries = await readdir(rootPath, { withFileTypes: true });
  } catch {
    return images;
  }
  for (const entry of entries) {
    const fullPath = path.join(rootPath, entry.name);
    if (entry.isDirectory()) {
      images.push(...await collectImagesFromDir(fullPath, sinceMs, tool, seen));
      continue;
    }
    if (!entry.isFile()) continue;
    if (!imageExtensions.has(path.extname(entry.name).toLowerCase())) continue;
    const resolved = path.resolve(fullPath);
    if (seen.has(resolved)) continue;
    let fileStat;
    try {
      fileStat = await statFile(fullPath);
    } catch {
      continue;
    }
    if (fileStat.mtimeMs < sinceMs) continue;
    seen.add(resolved);
    const relativePath = toPublicPath(fullPath, rootPath);
    images.push({
      toolId: tool.id,
      toolName: tool.name,
      filename: path.basename(fullPath),
      path: relativePath,
      createdAt: fileStat.mtime.toISOString(),
      size: fileStat.size,
      downloadUrl: `/api/generated-images/file?tool=${encodeURIComponent(tool.id)}&path=${encodeURIComponent(relativePath)}`
    });
  }
  return images;
}

async function listGeneratedImages(days = null, selectedDate = "") {
  const lookbackDays = days === null || days === "" ? null : clampInteger(days, 1, 30, 5);
  if (selectedDate && !/^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) throw new Error("日期格式无效");
  const sinceMs = selectedDate ? Date.parse(`${selectedDate}T00:00:00+08:00`) : lookbackDays ? Date.now() - lookbackDays * 24 * 60 * 60 * 1000 : 0;
  if (!Number.isFinite(sinceMs)) throw new Error("日期格式无效");
  const seen = new Set();
  const images = [];
  for (const tool of tools) {
    images.push(...await collectImagesFromDir(toolOutputDir(tool), sinceMs, tool, seen));
    images.push(...await collectImagesFromDir(legacyToolOutputDir(tool), sinceMs, tool, seen));
  }
  images.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const filtered = selectedDate ? images.filter(image => Date.parse(image.createdAt) < sinceMs + 86400000) : images;
  return {
    days: lookbackDays,
    date: selectedDate || null,
    timezone: "Asia/Shanghai",
    total: filtered.length,
    images: filtered
  };
}

function safeRelativePath(value) {
  const text = String(value || "").replaceAll("/", path.sep);
  if (!text || path.isAbsolute(text)) return "";
  const normalized = path.normalize(text);
  if (normalized === "." || normalized.startsWith("..") || path.isAbsolute(normalized)) return "";
  return normalized;
}

async function findGeneratedImage(toolId, relativePath) {
  const tool = tools.find((item) => item.id === toolId);
  const safePath = safeRelativePath(relativePath);
  if (!tool || !safePath) return null;
  for (const rootPath of [toolOutputDir(tool), legacyToolOutputDir(tool)]) {
    const resolvedRoot = path.resolve(rootPath);
    const filePath = path.resolve(rootPath, safePath);
    if (filePath !== resolvedRoot && !filePath.startsWith(`${resolvedRoot}${path.sep}`)) continue;
    if (!imageExtensions.has(path.extname(filePath).toLowerCase())) continue;
    if (existsSync(filePath)) return { tool, filePath };
  }
  return null;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function isToolListening(tool) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 600);
  try {
    const response = await fetch(toolUrl(tool), { signal: controller.signal });
    return response.status < 500;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function startTool(tool) {
  if (tool.disabled) return;
  if (!existsSync(path.join(tool.cwd, "server.js"))) return;
  const existing = children.get(tool.id);
  if (existing && !existing.killed) return;
  if (await isToolListening(tool)) return;
  const outputDir = toolOutputDir(tool);
  if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
  const out = createWriteStream(path.join(logsDir, `${tool.id}.out.log`), { flags: "a" });
  const err = createWriteStream(path.join(logsDir, `${tool.id}.err.log`), { flags: "a" });
  const child = spawn(process.execPath, ["server.js"], {
    cwd: tool.cwd,
    env: {
      ...process.env,
      COMBINED_WORKBENCH: "1",
      HOST: "127.0.0.1",
      PORT: String(tool.port),
      DAILY_LIMIT: "999999",
      OUTPUT_DIR: outputDir
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  child.stdout.pipe(out);
  child.stderr.pipe(err);
  children.set(tool.id, child);
}

async function ensureToolStarted(tool) {
  if (await isToolListening(tool)) return true;
  await startTool(tool);
  for (let attempt = 0; attempt < 24; attempt += 1) {
    await wait(150);
    if (await isToolListening(tool)) return true;
  }
  return false;
}

function stopChildren() {
  for (const child of children.values()) {
    if (!child.killed) child.kill();
  }
}
process.on("SIGINT", () => { stopChildren(); process.exit(0); });
process.on("SIGTERM", () => { stopChildren(); process.exit(0); });
process.on("exit", stopChildren);

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml"
};

function sendJson(res, status, payload, method = "GET") {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(method === "HEAD" ? "" : JSON.stringify(payload));
}

function parseCookies(req) {
  return Object.fromEntries(
    String(req.headers.cookie || "")
      .split(";")
      .map((part) => part.trim().split("="))
      .filter(([key, value]) => key && value)
  );
}

function validUserId(value) {
  return /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(String(value || "")) ? String(value) : "";
}

function workbenchUserId(req) {
  const cookieUserId = validUserId(parseCookies(req)[workbenchUserCookieName]);
  if (cookieUserId) return cookieUserId;
  const session = sessions.get(getSessionId(req));
  if (session?.userId) return session.userId;
  const userId = crypto.randomUUID();
  if (session) session.userId = userId;
  return userId;
}

function getSessionId(req) {
  return parseCookies(req).gtm_workbench_session || "";
}

function isAuthorized(req) {
  if (!accessPassword) return true;
  const sessionId = getSessionId(req);
  return Boolean(sessionId && sessions.has(sessionId));
}

function isOwner(req) {
  const sessionId = getSessionId(req);
  return Boolean(sessionId && sessions.get(sessionId)?.owner);
}

function todayKey() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function currentAggregateDailyLimit() {
  return todayKey() === temporaryAggregateLimitDate
    ? temporaryAggregateDailyLimit
    : sharedAggregateDailyLimit;
}

function dailyUsage() {
  const key = todayKey();
  let usage = usageByDate.get(key);
  if (!usage) {
    usage = { total: 0, aggregate: 0, extendRunsByUser: new Map() };
    usageByDate.clear();
    usageByDate.set(key, usage);
  }
  return usage;
}

function extendUsageSignature(userId, date, runId) {
  const secret = ownerAccessPassword || accessPassword || "gtm-workbench-extend";
  return crypto
    .createHmac("sha256", secret)
    .update(`${userId}\n${date}\n${runId}`)
    .digest("base64url");
}

function readExtendUsageCookie(req, userId) {
  const value = String(parseCookies(req)[extendUsageCookieName] || "");
  const separator = value.lastIndexOf(".");
  if (separator <= 0) return "";
  try {
    const payload = JSON.parse(Buffer.from(value.slice(0, separator), "base64url").toString("utf8"));
    const signature = value.slice(separator + 1);
    if (payload.date !== todayKey() || !payload.runId) return "";
    const expected = extendUsageSignature(userId, payload.date, payload.runId);
    const actualBytes = Buffer.from(signature);
    const expectedBytes = Buffer.from(expected);
    if (actualBytes.length !== expectedBytes.length || !crypto.timingSafeEqual(actualBytes, expectedBytes)) return "";
    return String(payload.runId);
  } catch {
    return "";
  }
}

function extendUsageCookie(userId, runId) {
  const date = todayKey();
  const payload = Buffer.from(JSON.stringify({ date, runId }), "utf8").toString("base64url");
  const signature = extendUsageSignature(userId, date, runId);
  return `${extendUsageCookieName}=${payload}.${signature}; HttpOnly; SameSite=Lax; Path=/; Max-Age=172800`;
}

function reserveExtendRun(req, body) {
  if (isOwner(req)) return { ok: true, count: 0, reserved: false, type: "extend" };
  const runId = String(body?.runId || "").trim();
  if (!runId || runId.length > 160) {
    return { ok: false, status: 400, error: "生成任务标识缺失，请刷新页面后重试。" };
  }

  const userId = workbenchUserId(req);
  const cookieRunId = readExtendUsageCookie(req, userId);
  if (cookieRunId && cookieRunId !== runId) {
    return { ok: false, status: 429, error: "当日生成数量已达上限" };
  }

  const usage = dailyUsage();
  if (!usage.extendRunsByUser) usage.extendRunsByUser = new Map();
  let runs = usage.extendRunsByUser.get(userId);
  if (!runs) {
    runs = new Set();
    usage.extendRunsByUser.set(userId, runs);
  }
  if (runs.has(runId) || cookieRunId === runId) {
    runs.add(runId);
    return { ok: true, count: 0, reserved: false, type: "extend" };
  }
  if (runs.size >= extendDailyLimit) {
    return { ok: false, status: 429, error: "当日生成数量已达上限" };
  }
  runs.add(runId);
  return {
    ok: true,
    count: 1,
    reserved: true,
    type: "extend",
    setCookie: extendUsageCookie(userId, runId)
  };
}

function clamp(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.max(min, Math.min(max, Math.ceil(number)));
}

function generationCost(tool, body) {
  if (tool.id !== "landing") return 1;
  if (Array.isArray(body?.prototypeSegmentRefs)) return clamp(body.prototypeSegmentRefs.length, 1, 10);
  if (Array.isArray(body?.prototypeSegments)) return clamp(body.prototypeSegments.length, 1, 10);
  return clamp(body?.segmentCount || 1, 1, 10);
}

function reserveSharedQuota(req, tool, body) {
  if (isOwner(req) || isUnlimitedDevice(req)) return { ok: true, count: 0, reserved: false, type: "shared" };
  const count = generationCost(tool, body);
  const usage = dailyUsage();
  if (usage.total + count > sharedDailyLimit) {
    return {
      ok: false,
      status: 429,
      error: "今日总额度已用完，可联系管理员"
    };
  }
  const aggregateDailyLimit = currentAggregateDailyLimit();
  if (tool.id === "aggregate" && usage.aggregate + count > aggregateDailyLimit) {
    return {
      ok: false,
      status: 429,
      error: `今日聚合 KV 共享额度已达上限（${aggregateDailyLimit} 张）。`
    };
  }
  usage.total += count;
  if (tool.id === "aggregate") usage.aggregate += count;
  return { ok: true, count, reserved: true, type: "shared" };
}

function releaseSharedQuota(req, tool, count) {
  if (isOwner(req) || isUnlimitedDevice(req) || !count) return;
  const usage = dailyUsage();
  usage.total = Math.max(0, usage.total - count);
  if (tool.id === "aggregate") usage.aggregate = Math.max(0, usage.aggregate - count);
}

function sendLocked(req, res) {
  const acceptsHtml = String(req.headers.accept || "").includes("text/html");
  if (req.method === "GET" && acceptsHtml) {
    res.writeHead(302, {
      Location: "/",
      "Cache-Control": "no-store"
    });
    res.end();
    return;
  }
  sendJson(res, 401, { error: "请先输入入口访问密码。" });
}

async function serveIndex(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const template = await readFile(path.join(publicDir, "index.html"), "utf8");
  const authState = {
    authorized: isAuthorized(req),
    error: url.searchParams.get("error") === "1" ? "访问密码不正确。" : ""
  };
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store"
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  const rendered=template.replace("__AUTH_STATE__", JSON.stringify(authState).replaceAll("<", "\\u003c"));
  res.end(isAuthorized(req)?activity.inject(rendered):rendered);
}

async function checkTool(tool) {
  if (tool.disabled) return { ok: false, status: 503, disabled: true };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const response = await fetch(toolUrl(tool), { signal: controller.signal });
    return { ok: response.ok, status: response.status };
  } catch (error) {
    return { ok: false, error: error.name === "AbortError" ? "timeout" : "offline" };
  } finally {
    clearTimeout(timer);
  }
}

function getMountedTool(pathname) {
  return tools.find((tool) => pathname === tool.mountPath || pathname.startsWith(`${tool.mountPath}/`));
}

function sanitizeAggregateClientScript(text, upstreamPath) {
  if (path.basename(decodeURIComponent(upstreamPath.split("?")[0] || "")) !== "app.js") return text;
  let sanitized = text;
  const promptStart = sanitized.indexOf("function buildPortraitPrompt(fields) {");
  const promptEnd = sanitized.indexOf("function updatePrompt() {");
  if (promptStart !== -1 && promptEnd !== -1 && promptEnd > promptStart) {
    sanitized = sanitized.slice(0, promptStart) + sanitized.slice(promptEnd);
  }
  sanitized = sanitized.replace(
    /function updatePrompt\(\) \{\r?\n\s*const fields = getFields\(\);\r?\n\s*promptPreview\.value = buildPrompt\(fields\);\r?\n\s*resultFrame\?\.classList\.toggle\("is-landscape", fields\.layout === "landscape"\);\r?\n\s*resultFrame\?\.style\.setProperty\("--preview-ratio", ratioPreviews\[fields\.layout\]\?\.\[fields\.aspectRatio\] \|\| "3 \/ 4"\);\r?\n\}/,
    `function updatePrompt() {
  const fields = getFields();
  resultFrame?.classList.toggle("is-landscape", fields.layout === "landscape");
  resultFrame?.style.setProperty("--preview-ratio", ratioPreviews[fields.layout]?.[fields.aspectRatio] || "3 / 4");
}`
  );
  sanitized = sanitized.replace(/\r?\n\s*promptPreview\.value = result\.prompt;/g, "");
  return sanitized;
}

function rewriteToolText(text, tool, upstreamPath) {
  const safeText = tool.id === "aggregate" ? sanitizeAggregateClientScript(text, upstreamPath) : text;
  const prefix = tool.mountPath;
  return safeText
    .replaceAll('"/api', `"${prefix}/api`)
    .replaceAll("'/api", `'${prefix}/api`)
    .replaceAll("`/api", "`" + prefix + "/api")
    .replaceAll('"/outputs', `"${prefix}/outputs`)
    .replaceAll("'/outputs", `'${prefix}/outputs`)
    .replaceAll("`/outputs", "`" + prefix + "/outputs")
    .replaceAll('"/assets', `"${prefix}/assets`)
    .replaceAll("'/assets", `'${prefix}/assets`)
    .replaceAll('href="/styles.css"', `href="${prefix}/styles.css"`)
    .replaceAll('href="/style.css"', `href="${prefix}/style.css"`)
    .replaceAll('src="/app.js', `src="${prefix}/app.js`)
    .replaceAll('src="/portal.js"', `src="${prefix}/portal.js"`)
    .replaceAll('href="/LANDING_PAGE_TYPE_RULES.md"', `href="${prefix}/LANDING_PAGE_TYPE_RULES.md"`);
}

function isBlockedToolPath(upstreamPath) {
  const pathname = decodeURIComponent(upstreamPath.split("?")[0] || "/");
  const name = path.basename(pathname).toLowerCase();
  if (!name) return false;
  if (name.startsWith(".")) return true;
  if (name === "server.js" || name === "package.json" || name.endsWith(".md") || name.endsWith(".map") || name.endsWith(".mjs")) return true;
  return false;
}

function copyProxyHeaders(sourceHeaders, contentType) {
  const headers = {};
  for (const [key, value] of sourceHeaders.entries()) {
    const lower = key.toLowerCase();
    if (["connection", "content-encoding", "content-length", "keep-alive", "transfer-encoding"].includes(lower)) continue;
    headers[key] = value;
  }
  if (contentType) headers["content-type"] = contentType;
  headers["cache-control"] = "no-store";
  return headers;
}

function readRequestBuffer(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function isUnlimitedDevice(req) {
  const local = host === "127.0.0.1" && process.env.WORKBENCH_UNLIMITED_LOCAL === "1" && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
  return local || trustedDevices.allows(req.headers.cookie, workbenchUserId(req));
}

function budgetForDevice(req, budget) {
  return isUnlimitedDevice(req) ? { ...budget, unlimited: true, dailyLimitFen: null, remainingFen: null } : { ...budget, unlimited: false };
}

async function proxyMountedTool(req, res, tool, pathname) {
  let upstreamPath = pathname.slice(tool.mountPath.length) || "/";
  if (upstreamPath === "/" && tool.path !== "/") upstreamPath = tool.path;
  let budgetUser = null;
  if (["aggregate", "copy"].includes(tool.id) &&
      ((req.method === "GET" && upstreamPath === "/api/budget") ||
       (req.method === "POST" && upstreamPath === "/api/generate"))) {
    budgetUser = workbenchUserId(req);
    const receipts = readBudgetReceipts(req.headers.cookie, budgetUser, budgetSecret, generationBudget.date());
    await generationBudget.restoreReceipts(budgetUser, receipts);
  }
  if (req.method === "GET" && upstreamPath === "/api/budget") {
    sendJson(res, 200, budgetForDevice(req, await generationBudget.status(budgetUser || workbenchUserId(req))));
    return;
  }
  if ((req.method === "GET" || req.method === "HEAD") && isBlockedToolPath(upstreamPath)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end(req.method === "HEAD" ? "" : "Not found");
    return;
  }
  if (!(await ensureToolStarted(tool))) {
    sendJson(res, 503, { error: `${tool.name} 启动中，请稍后重试。` });
    return;
  }
  const targetUrl = new URL(upstreamPath, `http://127.0.0.1:${tool.port}`);
  targetUrl.search = new URL(req.url, `http://${req.headers.host}`).search;

  const headers = new Headers(req.headers);
  headers.delete("host");
  headers.delete("connection");
  headers.delete("content-length");
  headers.delete("expect");
  headers.set("host", `127.0.0.1:${tool.port}`);

  let body = ["GET", "HEAD"].includes(req.method) ? undefined : await readRequestBuffer(req);
  let quota = { ok: true, count: 0, reserved: false, type: "none" };
  let parsedBody = null;
  if (req.method === "POST" && ["/api/generate", "/api/extend-image"].includes(upstreamPath)) {
    try {
      parsedBody = JSON.parse(body?.toString("utf8") || "{}");
    } catch {
      parsedBody = {};
    }
  }
  if (req.method === "POST" && tool.id === "extend" && upstreamPath === "/api/extend-image") {
    quota = reserveExtendRun(req, parsedBody);
    if (!quota.ok) {
      sendJson(res, quota.status, { error: quota.error });
      return;
    }
    const mountedOutputPrefix = `${tool.mountPath}/outputs/`;
    if (String(parsedBody?.sourceUrl || "").startsWith(mountedOutputPrefix)) {
      parsedBody.sourceUrl = String(parsedBody.sourceUrl).slice(tool.mountPath.length);
      body = Buffer.from(JSON.stringify(parsedBody), "utf8");
    }
  } else if (req.method === "POST" && upstreamPath === "/api/generate") {
    if (["aggregate", "copy"].includes(tool.id)) {
      let models;
      try {
        models = tool.id === "aggregate" ? resolveGenerationModels(parsedBody)
          : Array(parsedBody?.mode === "v2" ? 2 : 1).fill(resolveGenerationModels({ model: parsedBody?.model })[0]);
      } catch (error) { sendJson(res, error.status || 400, { error: error.message }); return; }
      quota = await generationBudget.reserveModels(budgetUser, models, { unlimited: isUnlimitedDevice(req) });
      if (quota.budget) quota.budget = budgetForDevice(req, quota.budget);
    } else {
      quota = reserveSharedQuota(req, tool, parsedBody);
    }
    if (!quota.ok) {
      sendJson(res, quota.status, { error: quota.error, code: quota.code, budget: quota.budget });
      return;
    }
  }
  const controller = new AbortController();
  const timeoutMs = tool.id === "extend" && upstreamPath === "/api/extend-image" ? 5 * 60 * 1000 : 30000;
  if(req.method==='POST'&&upstreamPath==='/api/generate'&&parsedBody){parsedBody.__activity={actor:activity.actor(req),title:tool.name,requestId:crypto.randomUUID()};body=Buffer.from(JSON.stringify(parsedBody),'utf8');}
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let upstream;
  try {
    upstream = await fetch(targetUrl, { method: req.method, headers, body, signal: controller.signal });
  } catch (error) {
    if (quota.type === "shared" && quota.reserved) releaseSharedQuota(req, tool, quota.count);
    throw error;
  } finally {
    clearTimeout(timer);
  }
  if (quota.type === "shared" && quota.reserved && !upstream.ok) releaseSharedQuota(req, tool, quota.count);
  if (quota.type === "money" && quota.reserved && !upstream.ok) quota.budget = budgetForDevice(req, await generationBudget.release(quota));
  const contentType = upstream.headers.get("content-type") || "";

  if (
    contentType.includes("text/html") ||
    contentType.includes("application/javascript") ||
    contentType.includes("text/css") ||
    contentType.includes("application/json")
  ) {
    let text = rewriteToolText(await upstream.text(), tool, upstreamPath);
    if(contentType.includes('text/html'))text=activity.inject(text);
    if (quota.budget && contentType.includes("application/json")) {
      try { text = JSON.stringify({ ...JSON.parse(text), budget: quota.budget }); } catch {}
    }
    const responseHeaders = copyProxyHeaders(upstream.headers, contentType);
    if (quota.type === "money" && quota.reserved && upstream.ok && !isUnlimitedDevice(req)) {
      const secure = req.headers["x-forwarded-proto"] === "https";
      responseHeaders["set-cookie"] = [...upstream.headers.getSetCookie(), budgetReceiptCookie(quota, budgetUser, budgetSecret, Date.now(), secure)];
    }
    if (quota.setCookie) responseHeaders["set-cookie"] = quota.setCookie;
    res.writeHead(upstream.status, responseHeaders);
    res.end(text);
    return;
  }

  const bytes = Buffer.from(await upstream.arrayBuffer());
  const responseHeaders = copyProxyHeaders(upstream.headers, contentType);
  if (quota.setCookie) responseHeaders["set-cookie"] = quota.setCookie;
  res.writeHead(upstream.status, responseHeaders);
  res.end(bytes);
}

async function handleUnlock(req, res) {
  try {
    if (!accessPassword) return sendJson(res, 200, { ok: true });
    const body = JSON.parse(await readRequestBuffer(req));
    const password = String(body.password || "");
    const owner = Boolean(ownerAccessPassword && password === ownerAccessPassword);
    if (password !== accessPassword && !owner) {
      return sendJson(res, 401, { error: "访问密码不正确。" });
    }
    const sessionId = crypto.randomUUID();
    const userId = validUserId(parseCookies(req)[workbenchUserCookieName]) || crypto.randomUUID();
    sessions.set(sessionId, { createdAt: Date.now(), owner, userId });
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Set-Cookie": [
        `gtm_workbench_session=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`,
        `${workbenchUserCookieName}=${userId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`
      ],
      "Cache-Control": "no-store"
    });
    res.end(JSON.stringify({ ok: true, owner }));
  } catch (error) {
    sendJson(res, 500, { error: error.message || "解锁失败。" });
  }
}

async function handleFormUnlock(req, res) {
  try {
    if (!accessPassword) {
      res.writeHead(303, { Location: "/#landing", "Cache-Control": "no-store" });
      res.end();
      return;
    }

    const body = new URLSearchParams((await readRequestBuffer(req)).toString("utf8"));
    const password = String(body.get("password") || "");
    const owner = Boolean(ownerAccessPassword && password === ownerAccessPassword);
    if (password !== accessPassword && !owner) {
      res.writeHead(303, { Location: "/?error=1", "Cache-Control": "no-store" });
      res.end();
      return;
    }

    const sessionId = crypto.randomUUID();
    const userId = validUserId(parseCookies(req)[workbenchUserCookieName]) || crypto.randomUUID();
    sessions.set(sessionId, { createdAt: Date.now(), owner, userId });
    res.writeHead(303, {
      Location: "/#landing",
      "Set-Cookie": [
        `gtm_workbench_session=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`,
        `${workbenchUserCookieName}=${userId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`
      ],
      "Cache-Control": "no-store"
    });
    res.end();
  } catch {
    res.writeHead(303, { Location: "/?error=1", "Cache-Control": "no-store" });
    res.end();
  }
}

async function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = decodeURIComponent(url.pathname);
  const safePath = pathname === "/" ? "/index.html" : pathname;
  if (safePath === "/index.html") {
    await serveIndex(req, res);
    return;
  }
  const filePath = path.join(publicDir, safePath);
  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  try {
    const data = await readFile(filePath);
    const extension = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": mimeTypes[extension] || "application/octet-stream",
      "Cache-Control": [".html", ".js", ".css"].includes(extension) ? "no-store" : "public, max-age=300"
    });
    res.end(req.method === "HEAD" ? "" : data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(req.method === "HEAD" ? "" : "Not found");
  }
}

async function handleGeneratedImage(req, res, url) {
  sendJson(res, 200, await listGeneratedImages(url.searchParams.get("days"), url.searchParams.get("date") || ""));
}

async function handleRestoreGeneratedImage(req, res) {
  if (!isOwner(req)) return sendJson(res, 403, { error: "仅管理员可恢复已备份的图片。" });
  const raw = await readRequestBuffer(req);
  if (raw.length > 20 * 1024 * 1024) return sendJson(res, 413, { error: "图片备份过大。" });
  let body;
  try { body = JSON.parse(raw); } catch { return sendJson(res, 400, { error: "备份格式无效。" }); }
  const tool = tools.find(item => item.id === body.toolId);
  if (!tool || !/^[\w-]{1,128}\.png$/.test(body.filename || "") || typeof body.data !== "string") {
    return sendJson(res, 400, { error: "备份图片信息无效。" });
  }
  const bytes = Buffer.from(body.data, "base64"), createdAt = new Date(body.createdAt);
  if (!Number.isFinite(createdAt.getTime()) || bytes.length < 24 || !bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {
    return sendJson(res, 400, { error: "备份图片内容无效。" });
  }
  const target = path.join(toolOutputDir(tool), body.filename);
  await mkdir(toolOutputDir(tool), { recursive: true });
  try { await writeFile(target, bytes, { flag: "wx" }); }
  catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (!(await readFile(target)).equals(bytes)) return sendJson(res, 409, { error: "同名图片已存在，未覆盖。" });
    return sendJson(res, 200, { ok: true, restored: false });
  }
  await utimes(target, createdAt, createdAt);
  sendJson(res, 200, { ok: true, restored: true });
}

async function handleGeneratedImageFile(req, res, url) {
  const found = await findGeneratedImage(url.searchParams.get("tool"), url.searchParams.get("path"));
  if (!found) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end(req.method === "HEAD" ? "" : "Not found");
    return;
  }
  const extension = path.extname(found.filePath).toLowerCase();
  const contentType = mimeTypes[extension] || "application/octet-stream";
  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "Content-Disposition": `attachment; filename="${encodeURIComponent(path.basename(found.filePath))}"`
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(found.filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    if(await activity.route(req,res,isAuthorized(req)))return;
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === "POST" && url.pathname === "/api/admin/unlimited-device-grant") {
      if (!isOwner(req)) return sendJson(res, 403, { error: "仅管理员可签发设备授权。" });
      sendJson(res, 200, trustedDevices.createGrant());
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/device-unlimited/claim") {
      if (!isAuthorized(req)) return sendLocked(req, res);
      const body = JSON.parse(await readRequestBuffer(req));
      const cookie = trustedDevices.claim(body.token, workbenchUserId(req), req.headers["x-forwarded-proto"] === "https");
      if (!cookie) return sendJson(res, 400, { error: "设备授权已过期或已使用。" });
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Set-Cookie": cookie });
      res.end(JSON.stringify({ ok: true, unlimited: true }));
      return;
    }
    if (req.method === "GET" && url.pathname === "/device/setup") {
      if (!isAuthorized(req)) return sendLocked(req, res);
      const html = await readFile(path.join(publicDir, "device-setup.html"), "utf8");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(html);
      return;
    }
    if (["GET", "HEAD"].includes(req.method) && ["/images", "/admin/images"].includes(url.pathname)) {
      const html = await readFile(path.join(publicDir, "admin-images.html"), "utf8");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(req.method === "HEAD" ? "" : html);
      return;
    }
    const requestPath = decodeURIComponent(url.pathname);
    if (requestPath === visualEngineMount || requestPath.startsWith(`${visualEngineMount}/`)) {
      if (!isAuthorized(req)) return sendLocked(req, res);
      await serveVisualEngine(req, res, requestPath);
      return;
    }
    if (requestPath === "/tools/jd-screen" || requestPath.startsWith("/tools/jd-screen/")) {
      if (!isAuthorized(req)) return sendLocked(req, res);
      sendJson(res, 503, { error: "该工具暂不可用，请稍后再试。" }, req.method);
      return;
    }
    const mountedTool = getMountedTool(decodeURIComponent(url.pathname));
    if (mountedTool) {
      if (!isAuthorized(req)) {
        sendLocked(req, res);
        return;
      }
      if (mountedTool.disabled) {
        sendJson(res, 503, { error: "该工具暂不可用，请稍后再试。" }, req.method);
        return;
      }
      if (mountedTool.independentExtension) {
        await proxyIndependentExtension(req, res, mountedTool, decodeURIComponent(url.pathname), {
          ensureToolStarted, isBlockedToolPath, readRequestBuffer, sendJson,
          rewriteToolText, copyProxyHeaders, isOwner, workbenchUserId, parseCookies,
          ownerAccessPassword, accessPassword, extendDailyLimit
        });
        return;
      }
      await proxyMountedTool(req, res, mountedTool, decodeURIComponent(url.pathname));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/auth-status") {
      sendJson(res, 200, { locked: Boolean(accessPassword), authorized: isAuthorized(req), owner: isOwner(req) });
      return;
    }
    if ((req.method === "GET" || req.method === "HEAD") && url.pathname === "/healthz") {
      sendJson(res, 200, { ok: true }, req.method);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/admin/generated-images/restore") {
      await handleRestoreGeneratedImage(req, res);
      return;
    }
    if (req.method === "GET" && ["/api/generated-images", "/api/admin/generated-images"].includes(url.pathname)) {
      await handleGeneratedImage(req, res, url);
      return;
    }
    if ((req.method === "GET" || req.method === "HEAD") && ["/api/generated-images/file", "/api/admin/generated-images/file"].includes(url.pathname)) {
      await handleGeneratedImageFile(req, res, url);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/unlock") {
      await handleUnlock(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/unlock") {
      await handleFormUnlock(req, res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/tools") {
      if (!isAuthorized(req)) {
        sendLocked(req, res);
        return;
      }
      const statuses = await Promise.all(tools.map(async (tool) => ({
        id: tool.id,
        name: tool.name,
        copiedUrl: mountedToolUrl(tool),
        directCopyUrl: toolUrl(tool),
        sourceUrl: tool.sourceUrl,
        status: await checkTool(tool)
      })));
      sendJson(res, 200, { tools: statuses });
      return;
    }
    if (req.method === "GET" || req.method === "HEAD") {
      await serveStatic(req, res);
      return;
    }
    res.writeHead(405);
    res.end("Method not allowed");
  } catch (error) {
    console.error(error);
    if (!res.headersSent) {
      sendJson(res, 500, { error: "服务暂时不可用，请稍后重试。" });
    } else {
      res.end();
    }
  }
});

export { server };
if (process.env.NODE_ENV !== "test") {
  server.listen(port, host, () => {
    activity.start();
    process.stdout?.write(`GTM combined workbench running on ${host}:${port}\n`);
  });
}
