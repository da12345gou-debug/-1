import http from "node:http";
import { readFile } from "node:fs/promises";
import { createWriteStream, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import dns from "node:dns";
import { resolveImageRequest, resolveGenerationModels } from "./image-models.mjs";
import { buildPrompt } from "./prompts.mjs";
import { createActivity } from '../activity-node.mjs';

dns.setDefaultResultOrder("ipv4first");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const preferredPublicDir = path.join(__dirname, "public");
const publicDir = existsSync(path.join(preferredPublicDir, "index.html")) ? preferredPublicDir : __dirname;
const outputDir = path.resolve(process.env.OUTPUT_DIR || path.join(__dirname, "outputs"));
const activity=createActivity({source:'workbench',secret:process.env.WORKBENCH_BUDGET_SECRET||process.env.WORKBENCH_OWNER_PASSWORD||process.env.WORKBENCH_ACCESS_PASSWORD||'isolated-test',dir:path.join(outputDir,'_activity-outbox'),enabled:process.env.COMBINED_WORKBENCH==='1'&&process.env.NODE_ENV!=='test'});
const defaultRobotPath = path.join(publicDir, "assets", "robot-reference.png");
const landscapeRobotPath = path.join(publicDir, "assets", "robot-reference-landscape.png");
const defaultProductPath = path.join(publicDir, "assets", "product-example.png");
const port = Number(process.env.PORT || 4173);
const maxBodyBytes = 36 * 1024 * 1024;
const temporaryLimitDate = "2026-07-07";
const temporaryDailyLimit = 30;
let accessPassword = "";
let baseDailyLimit = 10;
const skipAuth = process.env.COMBINED_WORKBENCH === "1";
const sessions = new Map();
const usageBySession = new Map();
const generateJobs = new Map();

await loadDotEnv();
accessPassword = String(process.env.ACCESS_PASSWORD || "").trim();
baseDailyLimit = Number(process.env.DAILY_LIMIT || 10);
if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });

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

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function normalizeGenerateError(errorMessage, status = 500) {
  const text = String(errorMessage || "").trim();
  const lower = text.toLowerCase();
  const isBusy =
    status === 429 ||
    status >= 500 ||
    lower.includes("excessive system load") ||
    lower.includes("system load") ||
    lower.includes("overloaded") ||
    lower.includes("temporarily unavailable") ||
    lower.includes("service unavailable") ||
    lower.includes("rate limit");

  if (isBusy) return "当前生图服务繁忙，请稍后重试。";
  return text || "生成失败，请稍后重试。";
}

function parseCookies(req) {
  return Object.fromEntries(
    String(req.headers.cookie || "")
      .split(";")
      .map((part) => part.trim().split("="))
      .filter(([key, value]) => key && value)
  );
}

function getSessionId(req) {
  return parseCookies(req).kv_session || "";
}

function isAuthorized(req) {
  if (skipAuth) return true;
  if (!accessPassword) return true;
  const sessionId = getSessionId(req);
  return sessionId && sessions.has(sessionId);
}

function todayKey() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function currentDailyLimit() {
  return todayKey() === temporaryLimitDate ? temporaryDailyLimit : baseDailyLimit;
}

function createJob() {
  const id = crypto.randomUUID();
  const job = {
    id,
    status: "queued",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    result: null,
    error: ""
  };
  generateJobs.set(id, job);
  setTimeout(() => generateJobs.delete(id), 60 * 60 * 1000).unref?.();
  return job;
}

function checkUsage(req) {
  const sessionId = getSessionId(req) || "anonymous";
  const key = `${todayKey()}:${sessionId}`;
  const used = usageBySession.get(key) || 0;
  if (used >= currentDailyLimit()) return false;
  usageBySession.set(key, used + 1);
  return true;
}

async function loadDotEnv() {
  const envPath = path.join(__dirname, ".env");
  if (!existsSync(envPath)) return;
  const content = await readFile(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const match = /^\s*\uFEFF?\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match || process.env[match[1]]) continue;
    process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBodyBytes) {
        reject(new Error("上传内容太大，请压缩图片后重试。"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function dataUrlToBlob(dataUrl, fallbackName) {
  const match = /^data:(.+?);base64,(.+)$/.exec(dataUrl || "");
  if (!match) throw new Error(`${fallbackName} 不是有效图片。`);
  const mime = match[1];
  const extension = mime.split("/")[1]?.replace("jpeg", "jpg") || "png";
  const bytes = Buffer.from(match[2], "base64");
  return {
    blob: new Blob([bytes], { type: mime }),
    filename: `${fallbackName}.${extension}`
  };
}

async function fileToBlob(filePath, mime, filename) {
  const bytes = await readFile(filePath);
  return {
    blob: new Blob([bytes], { type: mime }),
    filename
  };
}

function openAiFetchTimeoutMs() {
  const timeoutMs = Number(process.env.OPENAI_FETCH_TIMEOUT_MS || 240000);
  return Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 240000;
}

function makeOpenAiTimeoutError(timeoutMs) {
  const error = new Error(`图片生成服务响应超时（${Math.round(timeoutMs / 1000)} 秒），请稍后重试。`);
  error.status = 504;
  error.rawMessage = "OpenAI request timed out";
  return error;
}

async function fetchOpenAI(url, options = {}, attempts = 3) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const controller = new AbortController();
    const timeoutMs = openAiFetchTimeoutMs();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await activity.fetch(url, { ...options, signal: controller.signal });
    } catch (error) {
      lastError = error?.name === "AbortError" ? makeOpenAiTimeoutError(timeoutMs) : error;
      if (lastError.status === 504 || attempt === attempts) break;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

async function runGenerateSingle(body) {
  const { apiKey, apiBaseUrl, model, modelLabel, layout, aspectRatio, size } = resolveImageRequest(body);
  const removeRobot = body.removeRobot === true;
  const prompt = buildPrompt({ ...body.fields, layout, aspectRatio, removeRobot });
  const quality = body.quality || "medium";
  const outputFormat = body.outputFormat || "png";
  const form = new FormData();
  const product = body.productImage
    ? dataUrlToBlob(body.productImage, "product-reference")
    : await fileToBlob(defaultProductPath, "image/png", "product-reference.png");

  form.append("model", model);
  form.append("prompt", prompt);
  form.append("size", size);
  form.append("n", "1");
  if (model !== "gpt-image-2.5") {
    form.append("quality", quality);
    form.append("output_format", outputFormat);
  }
  form.append("image[]", product.blob, product.filename);
  if (!removeRobot) {
    const robotPath = layout === "landscape" && existsSync(landscapeRobotPath) ? landscapeRobotPath : defaultRobotPath;
    const robot = await fileToBlob(robotPath, "image/png", "robot-reference.png");
    form.append("image[]", robot.blob, robot.filename);
  }

  const upstream = await fetchOpenAI(`${apiBaseUrl}/images/edits`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form
  }, 1);
  let result = {};
  try {
    result = await upstream.json();
  } catch {
    result = {};
  }
  if (!upstream.ok) {
    const error = new Error(normalizeGenerateError(result?.error?.message, upstream.status));
    error.status = upstream.status;
    throw error;
  }

  const firstImage = result?.data?.[0] || {};
  const imageBase64 = firstImage.b64_json || firstImage.base64 || firstImage.image_base64;
  const imageUrl = firstImage.url || firstImage.image_url;
  if (!imageBase64 && imageUrl) {
    const imageResponse = await fetchOpenAI(imageUrl, { method: "GET" });
    if (!imageResponse.ok) {
      return {
        image: imageUrl,
        downloadUrl: imageUrl,
        usage: result.usage || null,
        model, modelLabel, requestedSize: size
      };
    }
    const contentType = imageResponse.headers.get("content-type") || `image/${outputFormat}`;
    const bytes = Buffer.from(await imageResponse.arrayBuffer());
    const id = crypto.randomUUID();
    const extension = contentType.includes("jpeg") ? "jpg" : outputFormat;
    const filename = `${id}.${extension}`;
    const filePath = path.join(outputDir, filename);
    await new Promise((resolve, reject) => {
      const stream = createWriteStream(filePath);
      stream.on("finish", resolve);
      stream.on("error", reject);
      stream.end(bytes);
    });
    const imageData = `data:${contentType};base64,${bytes.toString("base64")}`;
    return {
      image: imageData,
      downloadUrl: `/outputs/${filename}`,
      usage: result.usage || null,
      model, modelLabel, requestedSize: size
    };
  }
  if (!imageBase64) {
    throw new Error(`接口没有返回可识别的图片数据。返回字段：${Object.keys(firstImage).join(", ") || "无"}`);
  }

  const id = crypto.randomUUID();
  const filename = `${id}.${outputFormat}`;
  const filePath = path.join(outputDir, filename);
  const bytes = Buffer.from(imageBase64, "base64");
  await new Promise((resolve, reject) => {
    const stream = createWriteStream(filePath);
    stream.on("finish", resolve);
    stream.on("error", reject);
    stream.end(bytes);
  });

  return {
    image: `data:image/${outputFormat};base64,${imageBase64}`,
    downloadUrl: `/outputs/${filename}`,
    usage: result.usage || null,
    model, modelLabel, requestedSize: size
  };
}

async function runGenerate(body) {
  const models = resolveGenerationModels(body);
  for (const model of models) resolveImageRequest({ ...body, model });
  const outcomes = await Promise.allSettled(models.map(model => runGenerateSingle({ ...body, model })));
  const images = [], errors = [];
  outcomes.forEach((outcome, index) => {
    if (outcome.status === "fulfilled") images.push({ ...outcome.value, index: index + 1 });
    else errors.push({ index: index + 1, model: models[index], error: outcome.reason?.message || "生成失败" });
  });
  if (!images.length) throw new Error(errors.map(item => `第 ${item.index} 张：${item.error}`).join("；"));
  return models.length === 1 ? { ...images[0], errors, requestedCount: 1 } : { images, errors, requestedCount: models.length };
}

async function handleGenerate(req, res) {
  try {
    if (!isAuthorized(req)) return sendJson(res, 401, { error: "请先输入访问密码。" });
    const body = JSON.parse(await readBody(req));
    const models = resolveGenerationModels(body);
    for (const model of models) resolveImageRequest({ ...body, model });
    if (!body.productImage && !existsSync(defaultProductPath)) {
      return sendJson(res, 400, { error: "请上传产品白底图，或补齐内置产品参考图。" });
    }
    if (body.removeRobot !== true && !existsSync(defaultRobotPath)) {
      return sendJson(res, 500, { error: "内置机器人参考图缺失，请补齐 assets/robot-reference.png。" });
    }

    if (!checkUsage(req)) return sendJson(res, 429, { error: `今日生成次数已达上限（${currentDailyLimit()} 次）。` });

    const job = createJob();
    sendJson(res, 202, { jobId: job.id, status: job.status });

    queueMicrotask(async () => {
      job.status = "running";
      job.updatedAt = Date.now();
      try {
        job.result = await activity.context(skipAuth?body.__activity?.actor:null,{title:body.__activity?.title||'产品海报',requestId:job.id},()=>runGenerate(body));
        job.status = "completed";
      } catch (error) {
        const cause = error.cause?.code || error.cause?.message;
        const detail = cause ? `${error.message}（${cause}）` : error.message;
        job.error = normalizeGenerateError(detail, error.status || 500);
        job.status = "error";
      } finally {
        job.updatedAt = Date.now();
      }
    });
  } catch (error) {
    const cause = error.cause?.code || error.cause?.message;
    const detail = cause ? `${error.message}（${cause}）` : error.message;
    const status = error.status || 500;
    sendJson(res, status, { error: normalizeGenerateError(detail, status) });
  }
}

async function handleGenerateStatus(req, res, jobId) {
  if (!isAuthorized(req)) return sendJson(res, 401, { error: "请先输入访问密码。" });
  const job = generateJobs.get(jobId);
  if (!job) return sendJson(res, 404, { error: "未找到生成任务，请重新生成。" });
  sendJson(res, 200, {
    jobId: job.id,
    status: job.status,
    result: job.result,
    error: job.error,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  });
}

async function handleUnlock(req, res) {
  try {
    if (skipAuth) return sendJson(res, 200, { ok: true });
    if (!accessPassword) return sendJson(res, 200, { ok: true });
    const body = JSON.parse(await readBody(req));
    if (String(body.password || "") !== accessPassword) return sendJson(res, 401, { error: "访问密码不正确。" });
    const sessionId = crypto.randomUUID();
    sessions.set(sessionId, { createdAt: Date.now() });
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Set-Cookie": `kv_session=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`,
      "Cache-Control": "no-store"
    });
    res.end(JSON.stringify({ ok: true }));
  } catch (error) {
    sendJson(res, 500, { error: error.message || "解锁失败。" });
  }
}

async function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = decodeURIComponent(url.pathname);
  let filePath;
  if (pathname.startsWith("/outputs/")) {
    filePath = path.join(outputDir, pathname.replace("/outputs/", ""));
  } else {
    const safePath = pathname === "/" ? "/index.html" : pathname;
    filePath = path.join(publicDir, safePath);
  }
  if (!filePath.startsWith(publicDir) && !filePath.startsWith(outputDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  try {
    const data = await readFile(filePath);
    res.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream"
    });
    res.end(data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/api/unlock") {
    await handleUnlock(req, res);
    return;
  }
  if (req.method === "GET" && req.url === "/api/auth-status") {
    sendJson(res, 200, { locked: !skipAuth && Boolean(accessPassword), authorized: isAuthorized(req) });
    return;
  }
  if (req.method === "POST" && req.url === "/api/generate") {
    await handleGenerate(req, res);
    return;
  }
  if (req.method === "GET" && req.url.startsWith("/api/generate/")) {
    await handleGenerateStatus(req, res, decodeURIComponent(req.url.replace("/api/generate/", "")));
    return;
  }
  if (req.method === "GET") {
    await serveStatic(req, res);
    return;
  }
  res.writeHead(405);
  res.end("Method not allowed");
});

export { server, runGenerate };
if (process.env.NODE_ENV !== "test") {
  server.listen(port, process.env.HOST || "0.0.0.0", () => {
    if (process.stdout?.writable) {
      process.stdout.write(`Poster generator running at http://127.0.0.1:${port}\n`);
    }
  });
}
