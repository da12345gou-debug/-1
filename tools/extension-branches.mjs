import path from "node:path";
import crypto from "node:crypto";

export function independentExtensionTools(root) {
  return [
    {
      id: "extend-multi",
      name: "GTM全渠道一键延展工具",
      port: Number(process.env.EXTEND_MULTI_COPY_PORT || 5218),
      mountPath: "/tools/extend-multi",
      directory: "extend-multi"
    },
    {
      id: "extend-background",
      name: "GTM全渠道一键延展工具(仅底图)",
      port: Number(process.env.EXTEND_BACKGROUND_COPY_PORT || 5219),
      mountPath: "/tools/extend-background",
      directory: "extend-background"
    }
  ].map(({ directory, ...tool }) => ({
    ...tool,
    sourceUrl: `http://127.0.0.1:${tool.port}/`,
    path: "/",
    cwd: path.join(root, "tools", directory),
    disabled: true,
    independentExtension: true
  }));
}

const runsByBranchAndUser = new Map();
let quotaDate = "";

function reserveBranchRun(req, tool, body, context) {
  if (context.isOwner(req)) return { ok: true };
  const runId = String(body.runId || "").trim();
  if (!runId || runId.length > 160) {
    return { ok: false, status: 400, error: "生成任务标识缺失，请刷新页面后重试。" };
  }
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
  if (quotaDate !== date) {
    runsByBranchAndUser.clear();
    quotaDate = date;
  }
  const userId = context.workbenchUserId(req);
  const cookieName = `gtm_${tool.id.replaceAll("-", "_")}_daily`;
  const secret = context.ownerAccessPassword || context.accessPassword || "gtm-independent-extension";
  const signature = (payload) => crypto.createHmac("sha256", secret)
    .update(`${tool.id}:${userId}:${payload}`).digest("base64url");
  let cookieRunId = "";
  const value = String(context.parseCookies(req)[cookieName] || "");
  const [payload, suppliedSignature] = value.split(".");
  if (payload && suppliedSignature) {
    const expected = Buffer.from(signature(payload));
    const supplied = Buffer.from(suppliedSignature);
    if (expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied)) {
      try {
        const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
        if (decoded.date === date) cookieRunId = String(decoded.runId || "");
      } catch { /* Ignore invalid quota cookies. */ }
    }
  }
  const key = `${tool.id}:${userId}`;
  const runs = runsByBranchAndUser.get(key) || new Set();
  if ((cookieRunId && cookieRunId !== runId) || (!runs.has(runId) && !cookieRunId && runs.size >= context.extendDailyLimit)) {
    return { ok: false, status: 429, error: "当日生成数量已达上限" };
  }
  runs.add(runId);
  runsByBranchAndUser.set(key, runs);
  const signedPayload = Buffer.from(JSON.stringify({ date, runId })).toString("base64url");
  return {
    ok: true,
    setCookie: `${cookieName}=${signedPayload}.${signature(signedPayload)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=172800`
  };
}

export async function proxyIndependentExtension(req, res, tool, pathname, context) {
  if (tool.disabled) {
    context.sendJson(res, 503, { error: "该工具暂不可用，请稍后再试。" }, req.method);
    return;
  }
  const upstreamPath = pathname.slice(tool.mountPath.length) || "/";
  if (["GET", "HEAD"].includes(req.method) && context.isBlockedToolPath(upstreamPath)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end(req.method === "HEAD" ? "" : "Not found");
    return;
  }
  if (!(await context.ensureToolStarted(tool))) {
    context.sendJson(res, 503, { error: `${tool.name} 启动中，请稍后重试。` });
    return;
  }
  const targetUrl = new URL(upstreamPath, `http://127.0.0.1:${tool.port}`);
  targetUrl.search = new URL(req.url, `http://${req.headers.host}`).search;
  const headers = new Headers(req.headers);
  for (const key of ["host", "connection", "content-length", "expect"]) headers.delete(key);
  headers.set("host", `127.0.0.1:${tool.port}`);
  let body = ["GET", "HEAD"].includes(req.method) ? undefined : await context.readRequestBuffer(req);
  let quota = { ok: true };
  if (req.method === "POST" && upstreamPath === "/api/extend-image") {
    let parsed;
    try { parsed = JSON.parse(body.toString("utf8")); } catch {
      context.sendJson(res, 400, { error: "请求内容格式不正确。" });
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      context.sendJson(res, 400, { error: "请求内容格式不正确。" });
      return;
    }
    quota = reserveBranchRun(req, tool, parsed, context);
    if (!quota.ok) {
      context.sendJson(res, quota.status, { error: quota.error });
      return;
    }
    if (String(parsed.sourceUrl || "").startsWith(`${tool.mountPath}/outputs/`)) {
      parsed.sourceUrl = parsed.sourceUrl.slice(tool.mountPath.length);
    }
    body = Buffer.from(JSON.stringify(parsed), "utf8");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), upstreamPath === "/api/extend-image" ? 300000 : 30000);
  try {
    const upstream = await fetch(targetUrl, { method: req.method, headers, body, signal: controller.signal });
    const contentType = upstream.headers.get("content-type") || "";
    const responseHeaders = context.copyProxyHeaders(upstream.headers, contentType);
    if (quota.setCookie) responseHeaders["set-cookie"] = quota.setCookie;
    const isText = /text\/html|application\/javascript|text\/css|application\/json/.test(contentType);
    const content = isText
      ? context.rewriteToolText(await upstream.text(), tool, upstreamPath)
      : Buffer.from(await upstream.arrayBuffer());
    res.writeHead(upstream.status, responseHeaders);
    res.end(req.method === "HEAD" ? "" : content);
  } finally {
    clearTimeout(timer);
  }
}
